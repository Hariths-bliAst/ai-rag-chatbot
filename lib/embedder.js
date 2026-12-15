import crypto from "crypto";
import OpenAI from "openai";
import { GoogleGenAI } from "@google/genai";

export const EMBEDDING_DIMENSION = 1536;
export const GEMINI_BATCH_SIZE = 25;
export const EMBEDDING_CONCURRENCY = 5;
export const EMBEDDING_CACHE_MAX_SIZE = 256;
export const EMBEDDING_CACHE_TTL_MS = 30 * 60 * 1000;

const globalForCache = globalThis;
const queryEmbeddingCache =
  globalForCache.__queryEmbeddingCache || new Map();
const cacheStats = globalForCache.__queryEmbeddingCacheStats || {
  hits: 0,
  misses: 0,
};

if (process.env.NODE_ENV !== "production") {
  globalForCache.__queryEmbeddingCache = queryEmbeddingCache;
  globalForCache.__queryEmbeddingCacheStats = cacheStats;
}

export function getEmbeddingProvider() {
  if (process.env.OPENAI_API_KEY && process.env.OPENAI_API_KEY.trim()) {
    return "openai";
  }
  if (process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY.trim()) {
    return "gemini";
  }
  return null;
}

function l2Normalize(vector) {
  let sumSq = 0;
  for (const val of vector) {
    sumSq += val * val;
  }
  const norm = Math.sqrt(sumSq);
  if (!norm || !Number.isFinite(norm)) return vector;
  return vector.map((val) => val / norm);
}

async function runWithConcurrency(items, concurrency, worker) {
  const results = new Array(items.length);
  let nextIndex = 0;
  const workerCount = Math.max(1, Math.min(concurrency, items.length));

  const runners = Array.from({ length: workerCount }, async () => {
    while (nextIndex < items.length) {
      const current = nextIndex;
      nextIndex += 1;
      results[current] = await worker(items[current], current);
    }
  });

  await Promise.all(runners);
  return results;
}

async function embedWithOpenAI(texts) {
  const client = new OpenAI({
    apiKey: process.env.OPENAI_API_KEY.trim(),
  });

  const embeddings = [];
  const batchSize = 64;

  for (let i = 0; i < texts.length; i += batchSize) {
    const batch = texts.slice(i, i + batchSize);
    const response = await client.embeddings.create({
      model: "text-embedding-3-small",
      input: batch,
      dimensions: EMBEDDING_DIMENSION,
    });

    const sorted = [...response.data].sort((a, b) => a.index - b.index);
    for (const item of sorted) {
      if (
        !Array.isArray(item.embedding) ||
        item.embedding.length !== EMBEDDING_DIMENSION
      ) {
        throw new Error(
          `OpenAI returned unexpected embedding dimension: ${item.embedding?.length}`
        );
      }
      embeddings.push(item.embedding);
    }
  }

  return embeddings;
}

async function embedGeminiSingle(ai, model, text) {
  const response = await ai.models.embedContent({
    model,
    contents: text,
    config: {
      outputDimensionality: EMBEDDING_DIMENSION,
    },
  });

  const values =
    response?.embeddings?.[0]?.values || response?.embedding?.values;
  if (!Array.isArray(values) || values.length !== EMBEDDING_DIMENSION) {
    throw new Error(
      `Gemini returned unexpected embedding dimension: ${values?.length}`
    );
  }
  return l2Normalize(values);
}

async function embedWithGemini(texts) {
  const ai = new GoogleGenAI({
    apiKey: process.env.GEMINI_API_KEY.trim(),
  });
  const model =
    process.env.GEMINI_EMBEDDING_MODEL?.trim() || "gemini-embedding-001";

  const batches = [];
  for (let i = 0; i < texts.length; i += GEMINI_BATCH_SIZE) {
    batches.push(texts.slice(i, i + GEMINI_BATCH_SIZE));
  }

  const batchResults = await runWithConcurrency(
    batches,
    EMBEDDING_CONCURRENCY,
    async (batch) => {
      try {
        const response = await ai.models.embedContent({
          model,
          contents: batch,
          config: {
            outputDimensionality: EMBEDDING_DIMENSION,
          },
        });

        const returned = response?.embeddings;
        if (
          Array.isArray(returned) &&
          returned.length === batch.length &&
          returned.every(
            (item) =>
              Array.isArray(item?.values) &&
              item.values.length === EMBEDDING_DIMENSION
          )
        ) {
          return returned.map((item) => l2Normalize(item.values));
        }
      } catch {
        // Fall through to bounded-concurrency per-item calls for this batch
      }

      return runWithConcurrency(batch, EMBEDDING_CONCURRENCY, (text) =>
        embedGeminiSingle(ai, model, text)
      );
    }
  );

  return batchResults.flat();
}

/**
 * Generate 1536-dimension embeddings for an array of strings.
 */
export async function embedTexts(texts) {
  if (!Array.isArray(texts) || texts.length === 0) {
    return [];
  }

  const provider = getEmbeddingProvider();
  if (!provider) {
    throw new Error(
      "Missing embedding API key. Set OPENAI_API_KEY (or GEMINI_API_KEY fallback) in .env."
    );
  }

  const sanitized = texts.map((t) => String(t || "").trim() || " ");

  if (provider === "openai") {
    return embedWithOpenAI(sanitized);
  }
  return embedWithGemini(sanitized);
}

function buildCacheKey(provider, text) {
  const normalized = String(text || "").trim().replace(/\s+/g, " ");
  return crypto
    .createHash("sha256")
    .update(`${provider}:${normalized}`)
    .digest("hex");
}

/**
 * Embed a single user query with an in-memory LRU + TTL cache keyed by SHA-256 hash.
 */
export async function embedQuery(text) {
  const provider = getEmbeddingProvider();
  if (!provider) {
    throw new Error(
      "Missing embedding API key. Set OPENAI_API_KEY (or GEMINI_API_KEY fallback) in .env."
    );
  }

  const key = buildCacheKey(provider, text);
  const now = Date.now();
  const cached = queryEmbeddingCache.get(key);

  if (cached && now - cached.createdAt < EMBEDDING_CACHE_TTL_MS) {
    // Refresh LRU order
    queryEmbeddingCache.delete(key);
    queryEmbeddingCache.set(key, cached);
    cacheStats.hits += 1;
    return cached.vector;
  }

  if (cached) {
    queryEmbeddingCache.delete(key);
  }

  cacheStats.misses += 1;
  const [vector] = await embedTexts([text]);

  if (queryEmbeddingCache.size >= EMBEDDING_CACHE_MAX_SIZE) {
    const oldestKey = queryEmbeddingCache.keys().next().value;
    if (oldestKey) {
      queryEmbeddingCache.delete(oldestKey);
    }
  }
  queryEmbeddingCache.set(key, { vector, createdAt: now });
  return vector;
}

export function clearEmbeddingCache() {
  queryEmbeddingCache.clear();
  cacheStats.hits = 0;
  cacheStats.misses = 0;
}

export function getEmbeddingCacheStats() {
  return {
    size: queryEmbeddingCache.size,
    hits: cacheStats.hits,
    misses: cacheStats.misses,
  };
}

/**
 * Embed a single string into a 1536-dimension vector (cached for repeated queries).
 */
export async function embed(text) {
  return embedQuery(text);
}
