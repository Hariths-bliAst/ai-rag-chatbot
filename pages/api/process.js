import { createDocumentWithChunks } from "../../lib/db";
import { chunkPages, cleanText } from "../../lib/chunker";
import { embedTexts, getEmbeddingProvider } from "../../lib/embedder";
import { ingestPdfBuffer } from "../../lib/pdfPipeline";

export const config = {
  api: {
    bodyParser: {
      sizeLimit: "15mb",
    },
  },
};

export default async function handler(req, res) {
  if (req.method !== "POST") {
    res.setHeader("Allow", ["POST"]);
    return res.status(405).json({ error: `Method ${req.method} Not Allowed` });
  }

  try {
    const { fileName, fileBase64, text, pageCount = 1 } = req.body || {};

    if (fileBase64) {
      const cleanBase64 = String(fileBase64).replace(
        /^data:application\/pdf;base64,/i,
        ""
      );
      const buffer = Buffer.from(cleanBase64, "base64");
      const result = await ingestPdfBuffer({
        buffer,
        fileName: fileName || "document.pdf",
      });
      return res.status(201).json(result);
    }

    if (typeof text === "string" && text.trim()) {
      const cleaned = cleanText(text);
      if (!cleaned) {
        return res.status(422).json({ error: "Provided text is empty after cleaning." });
      }
      const chunks = chunkPages([{ pageNumber: 1, text: cleaned }], {
        chunkSize: 500,
        overlap: 50,
      });
      const embeddings = await embedTexts(chunks.map((c) => c.content));
      const chunksWithEmbeddings = chunks.map((c, idx) => ({
        ...c,
        embedding: embeddings[idx],
      }));
      const document = await createDocumentWithChunks({
        fileName: (fileName || "document.txt").trim(),
        pageCount: Math.max(1, Number(pageCount) || 1),
        chunks: chunksWithEmbeddings,
      });
      return res.status(201).json({
        document,
        embeddingProvider: getEmbeddingProvider(),
      });
    }

    return res.status(400).json({
      error: "Provide either 'fileBase64' (PDF) or 'text' in the request body.",
    });
  } catch (err) {
    const statusCode = err?.statusCode || 500;
    return res.status(statusCode).json({
      error: err?.message || "Failed to process document.",
    });
  }
}
