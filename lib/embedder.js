import OpenAI from "openai";
import { GoogleGenAI } from "@google/genai";

export const EMBEDDING_DIMENSION = 1536;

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
      if (!Array.isArray(item.embedding) || item.embedding.length !== EMBEDDING_DIMENSION) {
        throw new Error(
          `OpenAI returned unexpected embedding dimension: ${item.embedding?.length}`
        );
      }
      embeddings.push(item.embedding);
    }
  }

  return embeddings;
}

async function embedWithGemini(texts) {
  const ai = new GoogleGenAI({
    apiKey: process.env.GEMINI_API_KEY.trim(),
  });
  const model = process.env.GEMINI_EMBEDDING_MODEL?.trim() || "gemini-embedding-001";
  const embeddings = [];

  for (const text of texts) {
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
    embeddings.push(l2Normalize(values));
  }

  return embeddings;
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

/**
 * Embed a single string into a 1536-dimension vector.
 */
export async function embed(text) {
  const [vector] = await embedTexts([text]);
  return vector;
}
