-- Enable pgvector extension for 1536-dimension vector similarity search
CREATE EXTENSION IF NOT EXISTS vector;

-- Optional HNSW cosine index for faster similarity queries at scale (run after `npx prisma db push`):
-- CREATE INDEX IF NOT EXISTS document_chunk_embedding_hnsw_idx
--   ON "DocumentChunk" USING hnsw (embedding vector_cosine_ops);
