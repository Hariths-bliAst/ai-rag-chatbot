import prisma from "../../lib/db";
import { embedQuery } from "../../lib/embedder";
import {
  DEFAULT_MIN_SIMILARITY,
  searchSimilarChunks,
} from "../../lib/vectorSearch";
import { streamRAGAnswer } from "../../lib/claudeRAG";

export const config = {
  api: {
    bodyParser: {
      sizeLimit: "10mb",
    },
  },
};

const ALLOWED_IMAGE_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/gif",
  "image/webp",
]);

function normalizeImagePayload(image) {
  if (!image || typeof image !== "object") return null;
  let { base64, mediaType } = image;
  if (!base64 || typeof base64 !== "string") return null;

  const dataUrlMatch = base64.match(/^data:([^;]+);base64,(.+)$/);
  if (dataUrlMatch) {
    mediaType = mediaType || dataUrlMatch[1];
    base64 = dataUrlMatch[2];
  }

  const normalizedType = String(mediaType || "image/png").toLowerCase();
  if (!ALLOWED_IMAGE_TYPES.has(normalizedType)) {
    const err = new Error(
      `Unsupported image type "${normalizedType}". Use JPEG, PNG, GIF, or WebP.`
    );
    err.statusCode = 400;
    throw err;
  }

  return {
    base64: base64.trim(),
    mediaType: normalizedType,
  };
}

function sendSse(res, event, data) {
  if (res.writableEnded) return;
  res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
}

export default async function handler(req, res) {
  if (req.method !== "POST") {
    res.setHeader("Allow", ["POST"]);
    return res.status(405).json({ error: `Method ${req.method} Not Allowed` });
  }

  const {
    message,
    documentId = null,
    conversationId = null,
    image = null,
    regenerate = false,
    minSimilarity = DEFAULT_MIN_SIMILARITY,
  } = req.body || {};

  const trimmedMessage = typeof message === "string" ? message.trim() : "";
  if (!trimmedMessage) {
    return res.status(400).json({ error: "Message text is required." });
  }

  let normalizedImage = null;
  try {
    normalizedImage = normalizeImagePayload(image);
  } catch (err) {
    return res.status(err.statusCode || 400).json({ error: err.message });
  }

  const scopedDocId =
    documentId && documentId !== "all" ? String(documentId).trim() : null;

  let conversation;
  let historyForModel = [];

  try {
    if (conversationId) {
      conversation = await prisma.conversation.findUnique({
        where: { id: String(conversationId) },
      });
    }

    if (!conversation) {
      conversation = await prisma.conversation.create({
        data: {
          title: trimmedMessage.slice(0, 80),
          documentId: scopedDocId,
        },
      });
    } else if (scopedDocId !== conversation.documentId) {
      conversation = await prisma.conversation.update({
        where: { id: conversation.id },
        data: { documentId: scopedDocId },
      });
    }

    // Fetch last 10 messages from database for conversation memory
    const recentDesc = await prisma.message.findMany({
      where: { conversationId: conversation.id },
      orderBy: { createdAt: "desc" },
      take: 10,
    });
    const recentAsc = recentDesc.reverse();

    if (regenerate && recentAsc.length > 0) {
      const lastMsg = recentAsc[recentAsc.length - 1];
      if (lastMsg.role === "assistant") {
        await prisma.message.delete({ where: { id: lastMsg.id } });
        recentAsc.pop();
      }
      // Exclude trailing matching user message from history because it is passed as current turn
      if (
        recentAsc.length > 0 &&
        recentAsc[recentAsc.length - 1].role === "user"
      ) {
        recentAsc.pop();
      }
      historyForModel = recentAsc;
    } else {
      historyForModel = recentAsc;
      await prisma.message.create({
        data: {
          conversationId: conversation.id,
          role: "user",
          content: trimmedMessage,
        },
      });
    }
  } catch (err) {
    return res.status(500).json({
      error: err?.message || "Failed to load or save conversation history.",
    });
  }

  // Embed question (cached) and retrieve Top-5 chunks above similarity threshold BEFORE switching to SSE
  let sources = [];
  try {
    const queryEmbedding = await embedQuery(trimmedMessage);
    sources = await searchSimilarChunks({
      queryEmbedding,
      documentId: scopedDocId,
      topK: 5,
      minSimilarity,
    });
  } catch (err) {
    return res.status(500).json({
      error: err?.message || "Failed to retrieve document context.",
    });
  }

  // Switch to Server-Sent Events
  res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
  res.setHeader("Cache-Control", "no-cache, no-transform");
  res.setHeader("Connection", "keep-alive");
  res.setHeader("X-Accel-Buffering", "no");
  if (typeof res.flushHeaders === "function") {
    res.flushHeaders();
  }

  const abortController = new AbortController();

  // Guard against Node 16+ emitting req 'close' immediately after POST body consumption
  const handleReqClose = () => {
    if (!res.writableEnded && (req.destroyed || req.socket?.destroyed)) {
      abortController.abort();
    }
  };
  const handleResClose = () => {
    if (!res.writableEnded) {
      abortController.abort();
    }
  };

  req.on("close", handleReqClose);
  res.on("close", handleResClose);

  try {
    sendSse(res, "sources", {
      conversationId: conversation.id,
      sources,
    });

    const result = await streamRAGAnswer({
      question: trimmedMessage,
      sources,
      history: historyForModel,
      image: normalizedImage,
      signal: abortController.signal,
      onToken: (text) => {
        if (!abortController.signal.aborted && !res.writableEnded) {
          sendSse(res, "token", { text });
        }
      },
    });

    let savedAssistant = null;
    if (result.text && result.text.trim()) {
      savedAssistant = await prisma.message.create({
        data: {
          conversationId: conversation.id,
          role: "assistant",
          content: result.text,
          sources,
        },
      });
      await prisma.conversation.update({
        where: { id: conversation.id },
        data: { updatedAt: new Date() },
      });
    }

    if (!res.writableEnded) {
      sendSse(res, "done", {
        conversationId: conversation.id,
        messageId: savedAssistant?.id || null,
        aborted: result.aborted,
        provider: result.provider,
      });
    }
  } catch (err) {
    if (!abortController.signal.aborted && !res.writableEnded) {
      sendSse(res, "error", {
        error: err?.message || "Streaming response failed.",
      });
    }
  } finally {
    req.off("close", handleReqClose);
    res.off("close", handleResClose);
    if (!res.writableEnded) {
      res.end();
    }
  }
}
