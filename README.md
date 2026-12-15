# ai-rag-chatbot

Multimodal Retrieval-Augmented Generation (RAG) chatbot built with Next.js (Pages Router), Prisma, PostgreSQL (`pgvector`), and streaming SSE responses.

## Features

- **7-Stage PDF Ingestion**: Validates PDFs (max 10 MB), extracts text with page boundaries (`pdf-parse`), cleans UTF-8 text, chunks into 500-token windows with 50-token overlap (filtering fragments `< 50` tokens), embeds into 1536-dimension vectors (batched/concurrent), and stores chunks in Neon PostgreSQL (`pgvector`).
- **Top-5 Cosine Retrieval & Thresholding**: Parameterized pgvector cosine similarity search (`1 - (embedding <=> $1::vector)`) with a minimum similarity threshold (`0.65` default), scoped to all documents or a single document, plus 10-message database conversation memory.
- **Token Budgeting & Query Cache**: Enforces context window (`3000` tokens) and history (`2000` tokens) budgets and caches repeated query embeddings in memory via SHA-256 hash.
- **Multimodal SSE Streaming**: Supports optional image attachments, thinking indicator, typewriter streaming, `AbortController` stop button, copy/regenerate actions, and expandable `[Source N]` citation cards.

## Architecture & Core Modules

| Feature | Implementation Files |
| --- | --- |
| PDF Upload & 7-Stage Pipeline | `pages/api/upload.js`, `pages/api/process.js`, `lib/pdfPipeline.js`, `components/PdfUploader.jsx` |
| Chunking & Min Token Filter | `lib/chunker.js` |
| Batched Embeddings & Query Cache | `lib/embedder.js` |
| Vector Similarity Search (`pgvector`) | `lib/vectorSearch.js`, `prisma/schema.prisma`, `sql/enable-pgvector.sql` |
| Streaming Chat (SSE) & Token Budget | `pages/api/chat.js`, `lib/claudeRAG.js`, `components/WorkspaceLayout.jsx` |
| Source Citations & Document Library | `components/ChunkSourceList.jsx`, `components/ChatMessage.jsx`, `components/DocumentCard.jsx` |

## Environment Variables

Copy `.env.example` to `.env` and configure:

- `DATABASE_URL` — Neon PostgreSQL connection string with `pgvector`
- `OPENAI_API_KEY` — OpenAI key for `text-embedding-3-small` (1536-dim)
- `ANTHROPIC_API_KEY` — Anthropic key for Claude streaming answers
- `GEMINI_API_KEY` — Optional Gemini key fallback for batched 1536-dim embeddings (`gemini-embedding-001`) and streaming (`gemini-3.5-flash-lite`)
- `RAG_MIN_SIMILARITY` — Optional cosine similarity threshold override (default `0.65`)

## Local & Vercel Setup

```bash
npm install
npx prisma db push
npm run dev
```

For Vercel deployment, import the GitHub repository in Vercel and add the same environment variables in **Project Settings → Environment Variables** (`npm run build` runs `prisma generate && next build`).
