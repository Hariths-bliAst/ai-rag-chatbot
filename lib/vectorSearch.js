import { prisma, formatVector } from "./db.js";

export const DEFAULT_MIN_SIMILARITY = Math.max(
  0,
  Math.min(1, Number(process.env.RAG_MIN_SIMILARITY) || 0.65)
);

/**
 * Run a parameterized cosine similarity search (`1 - (embedding <=> $1::vector)`)
 * across DocumentChunk rows, filtering out low-relevance chunks below `minSimilarity`
 * and optionally scoping to a single documentId.
 */
export async function searchSimilarChunks({
  queryEmbedding,
  documentId = null,
  topK = 5,
  minSimilarity = DEFAULT_MIN_SIMILARITY,
}) {
  const vectorLiteral = formatVector(queryEmbedding);
  const limit = Math.max(1, Math.min(20, Number(topK) || 5));
  const threshold = Math.max(
    0,
    Math.min(1, Number.isFinite(Number(minSimilarity)) ? Number(minSimilarity) : DEFAULT_MIN_SIMILARITY)
  );
  const scopedDocId =
    documentId && documentId !== "all" ? String(documentId).trim() : null;

  let rows;
  if (scopedDocId) {
    rows = await prisma.$queryRawUnsafe(
      `
      SELECT
        dc."id",
        dc."documentId",
        dc."chunkIndex",
        dc."pageNumber",
        dc."content",
        dc."tokenCount",
        d."fileName",
        1 - (dc."embedding" <=> $1::vector) AS similarity
      FROM "DocumentChunk" dc
      INNER JOIN "Document" d ON d."id" = dc."documentId"
      WHERE dc."documentId" = $2
        AND (1 - (dc."embedding" <=> $1::vector)) >= $3
      ORDER BY dc."embedding" <=> $1::vector ASC
      LIMIT $4
      `,
      vectorLiteral,
      scopedDocId,
      threshold,
      limit
    );
  } else {
    rows = await prisma.$queryRawUnsafe(
      `
      SELECT
        dc."id",
        dc."documentId",
        dc."chunkIndex",
        dc."pageNumber",
        dc."content",
        dc."tokenCount",
        d."fileName",
        1 - (dc."embedding" <=> $1::vector) AS similarity
      FROM "DocumentChunk" dc
      INNER JOIN "Document" d ON d."id" = dc."documentId"
      WHERE (1 - (dc."embedding" <=> $1::vector)) >= $2
      ORDER BY dc."embedding" <=> $1::vector ASC
      LIMIT $3
      `,
      vectorLiteral,
      threshold,
      limit
    );
  }

  return rows.map((row, index) => ({
    sourceNumber: index + 1,
    chunkId: row.id,
    documentId: row.documentId,
    fileName: row.fileName,
    pageNumber: Number(row.pageNumber),
    chunkIndex: Number(row.chunkIndex),
    tokenCount: Number(row.tokenCount),
    similarity: Math.max(0, Math.min(1, Number(row.similarity) || 0)),
    snippet: row.content,
  }));
}

export const vectorSimilaritySearch = searchSimilarChunks;

/**
 * Starter-compatible alias.
 */
export async function search(
  queryEmbedding,
  documentId = null,
  topK = 5,
  minSimilarity = DEFAULT_MIN_SIMILARITY
) {
  return searchSimilarChunks({ queryEmbedding, documentId, topK, minSimilarity });
}
