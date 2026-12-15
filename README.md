# ai-rag-chatbot

Multimodal Retrieval-Augmented Generation (RAG) chatbot built with Next.js (Pages Router), Prisma, PostgreSQL (`pgvector`), and streaming SSE responses.

## Features

- **7-Stage PDF Ingestion**: Validates PDFs (max 10 MB), extracts text with page boundaries (`pdf-parse`), cleans UTF-8 text, chunks into 500-token windows with 50-token overlap, embeds into 1536-dimension vectors, and stores chunks in Neon PostgreSQL (`pgvector`).
- **Top-5 Cosine Retrieval & Memory**: Parameterized pgvector cosine similarity search (`1 - (embedding <=> $1::vector)`) scoped to all documents or a single document, plus 10-message database conversation memory.
- **Multimodal SSE Streaming**: Supports optional image attachments, thinking indicator, typewriter streaming, `AbortController` stop button, copy/regenerate actions, and expandable `[Source N]` citation cards.

## Environment Variables

Copy `.env.example` to `.env` and configure:

- `DATABASE_URL` — Neon PostgreSQL connection string with `pgvector`
- `OPENAI_API_KEY` — OpenAI key for `text-embedding-3-small` (1536-dim)
- `ANTHROPIC_API_KEY` — Anthropic key for Claude streaming answers
- `GEMINI_API_KEY` — Optional Gemini key fallback for 1536-dim embeddings (`gemini-embedding-001`) and streaming (`gemini-3.5-flash-lite`)

## Local & Vercel Setup

```bash
npm install
npx prisma db push
npm run dev
```

For Vercel deployment, import the GitHub repository in Vercel and add the same environment variables in **Project Settings → Environment Variables** (`npm run build` runs `prisma generate && next build`).
