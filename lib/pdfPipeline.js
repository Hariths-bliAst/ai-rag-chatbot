import { createDocumentWithChunks } from "./db.js";
import { chunkPages, cleanText } from "./chunker.js";
import { embedTexts, getEmbeddingProvider } from "./embedder.js";

export const MAX_PDF_BYTES = 10 * 1024 * 1024; // 10 MB

export const INGESTION_STAGES = [
  { stage: 1, key: "validate", label: "Validating PDF file" },
  { stage: 2, key: "extract", label: "Extracting text & page boundaries" },
  { stage: 3, key: "clean", label: "Cleaning & normalizing text" },
  { stage: 4, key: "chunk", label: "Chunking into 500-token segments" },
  { stage: 5, key: "embed", label: "Generating 1536-dim embeddings" },
  { stage: 6, key: "store", label: "Storing document & vectors in PostgreSQL" },
  { stage: 7, key: "complete", label: "Ready for retrieval" },
];

class PipelineError extends Error {
  constructor(message, statusCode = 400) {
    super(message);
    this.name = "PipelineError";
    this.statusCode = statusCode;
  }
}

export function validatePdfBuffer(buffer, fileName = "document.pdf") {
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
    throw new PipelineError("Uploaded file is empty.", 400);
  }

  if (buffer.length > MAX_PDF_BYTES) {
    throw new PipelineError(
      `PDF exceeds the 10MB maximum limit (${(buffer.length / (1024 * 1024)).toFixed(2)}MB).`,
      413
    );
  }

  const header = buffer.subarray(0, 5).toString("ascii");
  if (header !== "%PDF-") {
    throw new PipelineError(
      `Invalid PDF header for "${fileName}". Expected a valid %PDF- file.`,
      400
    );
  }
}

export async function extractPagesFromPdf(buffer) {
  // Require internal implementation directly to bypass pdf-parse@1.1.1's index.js test runner bug
  const pdfParse = require("pdf-parse/lib/pdf-parse.js");
  const pages = [];

  const options = {
    pagerender: async (pageData) => {
      const textContent = await pageData.getTextContent({
        normalizeWhitespace: false,
        disableCombineTextItems: false,
      });

      let lastY = null;
      let pageText = "";
      for (const item of textContent.items) {
        const y = item.transform?.[5];
        if (lastY === null || Math.abs(lastY - y) < 2) {
          pageText += item.str;
        } else {
          pageText += `\n${item.str}`;
        }
        lastY = y;
      }

      const pageNumber = pageData.pageNumber || pages.length + 1;
      pages.push({ pageNumber, text: pageText });
      return pageText;
    },
  };

  let parsed;
  try {
    parsed = await pdfParse(buffer, options);
  } catch (err) {
    throw new PipelineError(
      `Failed to parse PDF document: ${err?.message || "Corrupted or encrypted PDF"}`,
      422
    );
  }

  pages.sort((a, b) => a.pageNumber - b.pageNumber);
  const combined = pages.map((p) => p.text.trim()).join("");
  if (!combined) {
    throw new PipelineError(
      "This PDF contains no selectable text (it may be a scanned image PDF).",
      422
    );
  }

  return {
    pageCount: parsed?.numpages || pages.length || 1,
    pages,
  };
}

/**
 * Execute the 7-stage PDF ingestion pipeline:
 * 1. Validate -> 2. Extract -> 3. Clean -> 4. Chunk -> 5. Embed -> 6. Store -> 7. Complete
 */
export async function ingestPdfBuffer({ buffer, fileName, onStage }) {
  const safeFileName = (fileName || "document.pdf").trim() || "document.pdf";
  const stageHistory = [];

  const emitStage = async (stageDef, status, detail = "") => {
    const entry = {
      ...stageDef,
      status,
      detail,
    };
    stageHistory.push(entry);
    if (typeof onStage === "function") {
      await onStage(entry);
    }
  };

  // Stage 1: Validate PDF header & size
  await emitStage(INGESTION_STAGES[0], "running", `Checking ${safeFileName}`);
  validatePdfBuffer(buffer, safeFileName);
  await emitStage(
    INGESTION_STAGES[0],
    "done",
    `Valid PDF (${(buffer.length / 1024).toFixed(1)} KB)`
  );

  // Stage 2: Extract text & page boundaries
  await emitStage(INGESTION_STAGES[1], "running", "Parsing PDF pages");
  const { pageCount, pages } = await extractPagesFromPdf(buffer);
  await emitStage(
    INGESTION_STAGES[1],
    "done",
    `Extracted ${pageCount} page${pageCount === 1 ? "" : "s"}`
  );

  // Stage 3: Clean text per page
  await emitStage(INGESTION_STAGES[2], "running", "Normalizing whitespace and UTF-8");
  const cleanedPages = pages
    .map((p) => ({
      pageNumber: p.pageNumber,
      text: cleanText(p.text),
    }))
    .filter((p) => p.text.length > 0);

  if (cleanedPages.length === 0) {
    throw new PipelineError(
      "No readable text remained after cleaning PDF pages.",
      422
    );
  }
  await emitStage(
    INGESTION_STAGES[2],
    "done",
    `Cleaned ${cleanedPages.length} non-empty page${cleanedPages.length === 1 ? "" : "s"}`
  );

  // Stage 4: Chunk into 500-token windows with 50-token overlap
  await emitStage(INGESTION_STAGES[3], "running", "Splitting into 500-token chunks");
  const rawChunks = chunkPages(cleanedPages, { chunkSize: 500, overlap: 50 });
  if (rawChunks.length === 0) {
    throw new PipelineError("Unable to create text chunks from PDF.", 422);
  }
  await emitStage(
    INGESTION_STAGES[3],
    "done",
    `Created ${rawChunks.length} chunk${rawChunks.length === 1 ? "" : "s"} (500 tok / 50 overlap)`
  );

  // Stage 5: Embed chunks into 1536-dim vectors
  const provider = getEmbeddingProvider();
  await emitStage(
    INGESTION_STAGES[4],
    "running",
    `Embedding ${rawChunks.length} chunks via ${provider || "configured provider"}`
  );
  const embeddings = await embedTexts(rawChunks.map((c) => c.content));
  const chunksWithEmbeddings = rawChunks.map((chunk, idx) => ({
    ...chunk,
    embedding: embeddings[idx],
  }));
  await emitStage(
    INGESTION_STAGES[4],
    "done",
    `Embedded ${chunksWithEmbeddings.length} vectors (1536-dim)`
  );

  // Stage 6: Store Document and DocumentChunks in PostgreSQL
  await emitStage(INGESTION_STAGES[5], "running", "Saving to PostgreSQL + pgvector");
  const document = await createDocumentWithChunks({
    fileName: safeFileName,
    pageCount,
    chunks: chunksWithEmbeddings,
  });
  await emitStage(
    INGESTION_STAGES[5],
    "done",
    `Saved document ${document.id}`
  );

  // Stage 7: Complete
  await emitStage(
    INGESTION_STAGES[6],
    "done",
    `${document.fileName} is ready for chat`
  );

  return {
    document,
    stages: stageHistory,
    embeddingProvider: provider,
  };
}
