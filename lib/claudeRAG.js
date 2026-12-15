import Anthropic from "@anthropic-ai/sdk";
import { GoogleGenAI } from "@google/genai";

export const SYSTEM_PROMPT = `Role:
You are a precise, helpful document research assistant in a Retrieval-Augmented Generation (RAG) workspace.

Task:
Answer the user's question using ONLY the retrieved document excerpts inside <context>...</context> tags (and any image attached by the user when relevant). Synthesize clear, accurate answers grounded directly in those sources.

Constraints:
1. Answer strictly from the provided <context> (and attached user image, if provided). Do not use outside knowledge or speculate beyond what the sources support.
2. If the answer is not present in the provided <context> (or if no relevant context was retrieved), explicitly state that the uploaded documents do not contain enough information to answer the question rather than guessing.
3. Never fabricate facts, statistics, quotes, or citations.
4. Cite every factual claim inline using the exact bracketed format [Source 1], [Source 2], etc., matching the source numbers in <context>.

Format:
- Provide a concise, well-structured answer in Markdown.
- Place inline citations like [Source 1] or [Source 1][Source 3] immediately after the statements they support.
- Use bullet points or short paragraphs when summarizing multiple findings.`;

export function getChatProvider() {
  if (process.env.ANTHROPIC_API_KEY && process.env.ANTHROPIC_API_KEY.trim()) {
    return "anthropic";
  }
  if (process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY.trim()) {
    return "gemini";
  }
  return null;
}

export function buildContextPrompt(question, sources = []) {
  const contextBody =
    sources.length > 0
      ? sources
          .map((src) => {
            const pct = (Number(src.similarity || 0) * 100).toFixed(1);
            return `[Source ${src.sourceNumber}] (Document: ${src.fileName}, Page ${src.pageNumber}, Chunk #${src.chunkIndex}, Similarity: ${pct}%)\n${src.snippet}`;
          })
          .join("\n\n---\n\n")
      : "No matching document excerpts were found in the uploaded library.";

  return `<context>\n${contextBody}\n</context>\n\nQuestion: ${question}`;
}

function normalizeHistory(history = []) {
  if (!Array.isArray(history) || history.length === 0) return [];
  const cleaned = [];
  for (const msg of history) {
    const role = msg?.role === "assistant" ? "assistant" : "user";
    const text = String(msg?.content || "").trim();
    if (!text) continue;
    // Merge consecutive same-role messages to satisfy strict alternating turn requirements
    if (cleaned.length > 0 && cleaned[cleaned.length - 1].role === role) {
      cleaned[cleaned.length - 1].content += `\n\n${text}`;
    } else {
      cleaned.push({ role, content: text });
    }
  }
  // Anthropic requires conversation history to start with a user turn
  while (cleaned.length > 0 && cleaned[0].role !== "user") {
    cleaned.shift();
  }
  return cleaned;
}

async function streamWithAnthropic({
  question,
  sources,
  history,
  image,
  signal,
  onToken,
}) {
  const client = new Anthropic({
    apiKey: process.env.ANTHROPIC_API_KEY.trim(),
  });
  const model = process.env.ANTHROPIC_MODEL?.trim() || "claude-sonnet-4-20250514";

  const priorMessages = normalizeHistory(history).map((m) => ({
    role: m.role,
    content: m.content,
  }));

  // Ensure alternating turn before adding current user message
  if (
    priorMessages.length > 0 &&
    priorMessages[priorMessages.length - 1].role === "user"
  ) {
    priorMessages.pop();
  }

  const userContent = [];
  if (image?.base64 && image?.mediaType) {
    userContent.push({
      type: "image",
      source: {
        type: "base64",
        media_type: image.mediaType,
        data: image.base64,
      },
    });
  }
  userContent.push({
    type: "text",
    text: buildContextPrompt(question, sources),
  });

  const messages = [...priorMessages, { role: "user", content: userContent }];

  const stream = client.messages.stream({
    model,
    max_tokens: 2048,
    system: SYSTEM_PROMPT,
    messages,
  });

  const onAbort = () => {
    try {
      stream.abort();
    } catch {
      // Ignore abort errors on already-closed stream
    }
  };

  if (signal) {
    if (signal.aborted) {
      onAbort();
      return { text: "", aborted: true, provider: "anthropic" };
    }
    signal.addEventListener("abort", onAbort, { once: true });
  }

  let fullText = "";
  try {
    for await (const event of stream) {
      if (signal?.aborted) break;
      if (
        event.type === "content_block_delta" &&
        event.delta?.type === "text_delta" &&
        event.delta.text
      ) {
        fullText += event.delta.text;
        await onToken(event.delta.text);
      }
    }
  } catch (err) {
    if (signal?.aborted || err?.name === "AbortError") {
      return { text: fullText, aborted: true, provider: "anthropic" };
    }
    throw err;
  } finally {
    if (signal) {
      signal.removeEventListener("abort", onAbort);
    }
  }

  return { text: fullText, aborted: Boolean(signal?.aborted), provider: "anthropic" };
}

async function streamWithGemini({
  question,
  sources,
  history,
  image,
  signal,
  onToken,
}) {
  const ai = new GoogleGenAI({
    apiKey: process.env.GEMINI_API_KEY.trim(),
  });
  const model = process.env.GEMINI_MODEL?.trim() || "gemini-3.5-flash-lite";

  const priorMessages = normalizeHistory(history);
  if (
    priorMessages.length > 0 &&
    priorMessages[priorMessages.length - 1].role === "user"
  ) {
    priorMessages.pop();
  }

  const contents = priorMessages.map((m) => ({
    role: m.role === "assistant" ? "model" : "user",
    parts: [{ text: m.content }],
  }));

  const currentParts = [];
  if (image?.base64 && image?.mediaType) {
    currentParts.push({
      inlineData: {
        mimeType: image.mediaType,
        data: image.base64,
      },
    });
  }
  currentParts.push({ text: buildContextPrompt(question, sources) });
  contents.push({ role: "user", parts: currentParts });

  const responseStream = await ai.models.generateContentStream({
    model,
    contents,
    config: {
      systemInstruction: SYSTEM_PROMPT,
    },
  });

  let fullText = "";
  try {
    for await (const chunk of responseStream) {
      if (signal?.aborted) {
        return { text: fullText, aborted: true, provider: "gemini" };
      }
      const delta = chunk?.text;
      if (delta) {
        fullText += delta;
        await onToken(delta);
      }
    }
  } catch (err) {
    if (signal?.aborted || err?.name === "AbortError") {
      return { text: fullText, aborted: true, provider: "gemini" };
    }
    throw err;
  }

  return { text: fullText, aborted: Boolean(signal?.aborted), provider: "gemini" };
}

/**
 * Stream a RAG response using Anthropic Claude (primary) or Gemini (fallback).
 */
export async function streamRAGAnswer({
  question,
  sources = [],
  history = [],
  image = null,
  signal,
  onToken,
}) {
  const provider = getChatProvider();
  if (!provider) {
    throw new Error(
      "Missing LLM API key. Set ANTHROPIC_API_KEY (or GEMINI_API_KEY fallback) in .env."
    );
  }

  const emitToken = typeof onToken === "function" ? onToken : async () => {};

  if (provider === "anthropic") {
    return streamWithAnthropic({
      question,
      sources,
      history,
      image,
      signal,
      onToken: emitToken,
    });
  }

  return streamWithGemini({
    question,
    sources,
    history,
    image,
    signal,
    onToken: emitToken,
  });
}

/**
 * Non-streaming compatibility helper preserving starter export name.
 */
export async function getAnswer(query, context) {
  const sources = Array.isArray(context)
    ? context
    : [
        {
          sourceNumber: 1,
          fileName: "Document",
          pageNumber: 1,
          chunkIndex: 0,
          similarity: 1,
          snippet: String(context || ""),
        },
      ];
  const result = await streamRAGAnswer({ question: query, sources });
  return result.text;
}
