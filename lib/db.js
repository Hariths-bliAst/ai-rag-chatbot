import crypto from "crypto";
import { PrismaClient } from "@prisma/client";

const globalForPrisma = globalThis;

export const prisma =
  globalForPrisma.__prisma ||
  new PrismaClient({
    log: process.env.NODE_ENV === "development" ? ["error", "warn"] : ["error"],
  });

if (process.env.NODE_ENV !== "production") {
  globalForPrisma.__prisma = prisma;
}

export function generateId() {
  return crypto.randomUUID().replace(/-/g, "");
}

export function formatVector(embedding) {
  if (!Array.isArray(embedding) || embedding.length !== 1536) {
    throw new Error(
      `Invalid embedding vector: expected length 1536, received ${
        Array.isArray(embedding) ? embedding.length : typeof embedding
      }`
    );
  }
  const values = embedding.map((val) => {
    const num = Number(val);
    if (!Number.isFinite(num)) {
      throw new Error("Invalid embedding vector: contains non-finite value");
    }
    return num;
  });
  return `[${values.join(",")}]`;
}

export async function createDocumentWithChunks({ fileName, pageCount, chunks }) {
  return prisma.$transaction(async (tx) => {
    const doc = await tx.document.create({
      data: {
        fileName,
        pageCount,
        chunkCount: chunks.length,
      },
    });

    for (const chunk of chunks) {
      const id = generateId();
      const vectorLiteral = formatVector(chunk.embedding);
      await tx.$executeRaw`
        INSERT INTO "DocumentChunk" (
          "id",
          "documentId",
          "chunkIndex",
          "pageNumber",
          "content",
          "tokenCount",
          "embedding",
          "createdAt"
        )
        VALUES (
          ${id},
          ${doc.id},
          ${chunk.chunkIndex},
          ${chunk.pageNumber},
          ${chunk.content},
          ${chunk.tokenCount},
          ${vectorLiteral}::vector,
          NOW()
        )
      `;
    }

    return doc;
  });
}

export async function getDocuments() {
  return prisma.document.findMany({
    orderBy: { createdAt: "desc" },
  });
}

export async function getDocumentById(id) {
  if (!id) return null;
  return prisma.document.findUnique({
    where: { id },
  });
}

export async function deleteDocument(id) {
  return prisma.document.delete({
    where: { id },
  });
}

export default prisma;
