import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/router";
import PdfUploader from "./PdfUploader";
import DocumentCard from "./DocumentCard";
import ChatMessage from "./ChatMessage";

const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const ALLOWED_IMAGE_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/gif",
  "image/webp",
]);

function parseSseFrames(buffer, onEvent) {
  const frames = buffer.split(/\r?\n\r?\n/);
  const remainder = frames.pop() || "";

  for (const frame of frames) {
    if (!frame.trim()) continue;
    let eventName = "message";
    const dataLines = [];

    for (const line of frame.split(/\r?\n/)) {
      if (line.startsWith("event:")) {
        eventName = line.slice(6).trim();
      } else if (line.startsWith("data:")) {
        dataLines.push(line.slice(5).trim());
      }
    }

    if (dataLines.length > 0) {
      try {
        onEvent(eventName, JSON.parse(dataLines.join("\n")));
      } catch {
        // Ignore partial or malformed JSON chunk
      }
    }
  }

  return remainder;
}

const STARTER_PROMPTS = [
  "Summarize the key findings and conclusions across the uploaded PDFs.",
  "What specific figures, dates, or metrics are mentioned in the documents?",
  "List any risks, limitations, or recommendations noted in the text.",
];

const WorkspaceLayout = ({ initialDocId = null }) => {
  const router = useRouter();
  const [documents, setDocuments] = useState([]);
  const [docsLoading, setDocsLoading] = useState(true);
  const [docsError, setDocsError] = useState("");
  const [selectedDocId, setSelectedDocId] = useState(initialDocId);

  const [conversationId, setConversationId] = useState(null);
  const [messages, setMessages] = useState([]);
  const [historyLoading, setHistoryLoading] = useState(false);

  const [inputText, setInputText] = useState("");
  const [attachedImage, setAttachedImage] = useState(null);
  const [isStreaming, setIsStreaming] = useState(false);
  const [chatError, setChatError] = useState("");
  const [sidebarOpen, setSidebarOpen] = useState(true);

  const abortControllerRef = useRef(null);
  const formRef = useRef(null);
  const imageInputRef = useRef(null);
  const messagesEndRef = useRef(null);

  useEffect(() => {
    setSelectedDocId(initialDocId || null);
  }, [initialDocId]);

  const fetchDocuments = useCallback(async () => {
    setDocsLoading(true);
    setDocsError("");
    try {
      const res = await fetch("/api/documents");
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.error || "Failed to load documents.");
      }
      setDocuments(Array.isArray(data.documents) ? data.documents : []);
    } catch (err) {
      setDocsError(
        err?.message || "Database unavailable. Run prisma db push after setting DATABASE_URL."
      );
    } finally {
      setDocsLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchDocuments();
  }, [fetchDocuments]);

  const loadConversationForScope = useCallback(async (docId) => {
    setHistoryLoading(true);
    setChatError("");
    try {
      const query = docId ? `?documentId=${encodeURIComponent(docId)}` : "";
      const res = await fetch(`/api/conversations${query}`);
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.error || "Failed to load conversation.");
      }
      setConversationId(data.conversation?.id || null);
      setMessages(
        Array.isArray(data.messages)
          ? data.messages.map((m) => ({
              id: m.id,
              role: m.role,
              content: m.content,
              sources: Array.isArray(m.sources) ? m.sources : [],
              isStreaming: false,
            }))
          : []
      );
    } catch {
      setConversationId(null);
      setMessages([]);
    } finally {
      setHistoryLoading(false);
    }
  }, []);

  useEffect(() => {
    loadConversationForScope(selectedDocId);
  }, [selectedDocId, loadConversationForScope]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  const activeDocument = useMemo(
    () => documents.find((d) => d.id === selectedDocId) || null,
    [documents, selectedDocId]
  );

  const handleSelectScope = (docId) => {
    if (isStreaming) return;
    const nextId = docId || null;
    setSelectedDocId(nextId);
    if (nextId) {
      router.push(`/chat/${nextId}`, undefined, { shallow: true });
    } else if (router.pathname !== "/") {
      router.push("/", undefined, { shallow: true });
    }
  };

  const handleUploaded = (doc) => {
    if (!doc) return;
    setDocuments((prev) => [doc, ...prev.filter((d) => d.id !== doc.id)]);
    setSelectedDocId(doc.id);
    router.push(`/chat/${doc.id}`, undefined, { shallow: true });
  };

  const handleDeleteDocument = async (docId) => {
    const res = await fetch(`/api/documents/${encodeURIComponent(docId)}`, {
      method: "DELETE",
    });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      setDocsError(data?.error || "Failed to delete document.");
      return;
    }
    setDocuments((prev) => prev.filter((d) => d.id !== docId));
    if (selectedDocId === docId) {
      handleSelectScope(null);
    }
  };

  const handleNewChat = () => {
    if (isStreaming) return;
    setConversationId(null);
    setMessages([]);
    setChatError("");
  };

  const readImageFile = (file) => {
    if (!file) return;
    if (!ALLOWED_IMAGE_TYPES.has(file.type)) {
      setChatError("Unsupported image format. Please use JPEG, PNG, GIF, or WebP.");
      return;
    }
    if (file.size > MAX_IMAGE_BYTES) {
      setChatError("Attached image exceeds 5MB limit.");
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result || "");
      const commaIdx = dataUrl.indexOf(",");
      const base64 = commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : dataUrl;
      setAttachedImage({
        name: file.name || "image",
        mediaType: file.type,
        base64,
        previewUrl: dataUrl,
      });
      setChatError("");
    };
    reader.readAsDataURL(file);
  };

  const handlePaste = (e) => {
    const items = e.clipboardData?.items;
    if (!items) return;
    for (const item of items) {
      if (item.type.startsWith("image/")) {
        const file = item.getAsFile();
        if (file) {
          readImageFile(file);
          break;
        }
      }
    }
  };

  const runChatStream = async ({
    question,
    imagePayload = null,
    regenerate = false,
    assistantTempId,
  }) => {
    const controller = new AbortController();
    abortControllerRef.current = controller;
    setIsStreaming(true);
    setChatError("");

    try {
      const response = await fetch("/api/chat", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          message: question,
          documentId: selectedDocId,
          conversationId,
          image: imagePayload
            ? {
                base64: imagePayload.base64,
                mediaType: imagePayload.mediaType,
              }
            : null,
          regenerate,
        }),
        signal: controller.signal,
      });

      const contentType = response.headers.get("content-type") || "";
      if (!response.ok || !contentType.includes("text/event-stream")) {
        const errBody = await response.json().catch(() => ({}));
        throw new Error(errBody?.error || "Chat request failed.");
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let sseBuffer = "";

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        sseBuffer += decoder.decode(value, { stream: true });

        sseBuffer = parseSseFrames(sseBuffer, (eventName, payload) => {
          if (eventName === "sources") {
            if (payload?.conversationId) {
              setConversationId(payload.conversationId);
            }
            setMessages((prev) =>
              prev.map((msg) =>
                msg.id === assistantTempId
                  ? { ...msg, sources: payload?.sources || [] }
                  : msg
              )
            );
          } else if (eventName === "token") {
            const delta = payload?.text || "";
            if (!delta) return;
            setMessages((prev) =>
              prev.map((msg) =>
                msg.id === assistantTempId
                  ? { ...msg, content: `${msg.content}${delta}` }
                  : msg
              )
            );
          } else if (eventName === "done") {
            if (payload?.conversationId) {
              setConversationId(payload.conversationId);
            }
            setMessages((prev) =>
              prev.map((msg) =>
                msg.id === assistantTempId
                  ? {
                      ...msg,
                      id: payload?.messageId || msg.id,
                      isStreaming: false,
                    }
                  : msg
              )
            );
          } else if (eventName === "error") {
            throw new Error(payload?.error || "Streaming error occurred.");
          }
        });
      }
    } catch (err) {
      if (err?.name !== "AbortError") {
        setChatError(err?.message || "Failed to stream answer.");
        setMessages((prev) =>
          prev.map((msg) =>
            msg.id === assistantTempId && !msg.content
              ? {
                  ...msg,
                  content: `Error: ${err?.message || "Unable to generate response."}`,
                  isStreaming: false,
                }
              : msg.id === assistantTempId
              ? { ...msg, isStreaming: false }
              : msg
          )
        );
      }
    } finally {
      setMessages((prev) =>
        prev.map((msg) =>
          msg.id === assistantTempId ? { ...msg, isStreaming: false } : msg
        )
      );
      abortControllerRef.current = null;
      setIsStreaming(false);
    }
  };

  const handleSubmit = async (e) => {
    if (e) e.preventDefault();
    if (isStreaming) return;

    const trimmed = inputText.trim();
    if (!trimmed) return;

    const imageToSend = attachedImage;
    const userMsgId = `user-${Date.now()}`;
    const assistantTempId = `assistant-${Date.now() + 1}`;

    setInputText("");
    setAttachedImage(null);
    setMessages((prev) => [
      ...prev,
      {
        id: userMsgId,
        role: "user",
        content: trimmed,
        imagePreview: imageToSend?.previewUrl || null,
        imagePayload: imageToSend || null,
        sources: [],
      },
      {
        id: assistantTempId,
        role: "assistant",
        content: "",
        sources: [],
        isStreaming: true,
      },
    ]);

    await runChatStream({
      question: trimmed,
      imagePayload: imageToSend,
      regenerate: false,
      assistantTempId,
    });
  };

  const handleStopGenerating = () => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
    }
  };

  const handleRegenerate = async () => {
    if (isStreaming || messages.length < 2) return;
    const lastUserMsg = [...messages].reverse().find((m) => m.role === "user");
    if (!lastUserMsg) return;

    const assistantTempId = `assistant-regen-${Date.now()}`;
    setMessages((prev) => {
      const next = [...prev];
      if (next.length > 0 && next[next.length - 1].role === "assistant") {
        next.pop();
      }
      next.push({
        id: assistantTempId,
        role: "assistant",
        content: "",
        sources: [],
        isStreaming: true,
      });
      return next;
    });

    await runChatStream({
      question: lastUserMsg.content,
      imagePayload: lastUserMsg.imagePayload || null,
      regenerate: true,
      assistantTempId,
    });
  };

  const handleKeyDown = (event) => {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      if (
        event.isComposing ||
        event.nativeEvent?.isComposing ||
        event.keyCode === 229
      ) {
        return;
      }
      formRef.current?.requestSubmit();
    }
  };

  return (
    <div className="flex h-screen w-full overflow-hidden bg-slate-50 text-slate-900">
      {/* Document Sidebar */}
      <aside
        className={`${
          sidebarOpen ? "w-80 border-r" : "w-0"
        } shrink-0 overflow-hidden border-slate-200 bg-slate-100/70 transition-[width] duration-200 flex flex-col`}
      >
        <div className="flex h-14 shrink-0 items-center justify-between border-b border-slate-200 bg-white px-4">
          <Link href="/" className="flex items-center gap-2 font-bold text-slate-900">
            <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-indigo-600 text-xs font-bold text-white">
              R
            </span>
            <span className="text-sm tracking-tight">DocuChat RAG</span>
          </Link>
          <Link
            href="/documents"
            className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
          >
            Library
          </Link>
        </div>

        <div className="custom-scrollbar flex-1 overflow-y-auto p-3.5 space-y-4">
          <PdfUploader compact onUploaded={handleUploaded} />

          <div className="space-y-2">
            <div className="flex items-center justify-between px-1">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                Knowledge Scope
              </span>
              <span className="text-[11px] text-slate-400">
                {documents.length} PDF{documents.length === 1 ? "" : "s"}
              </span>
            </div>

            <button
              type="button"
              onClick={() => handleSelectScope(null)}
              className={`w-full rounded-xl border px-3 py-2 text-left text-xs font-semibold transition ${
                !selectedDocId
                  ? "border-indigo-500 bg-indigo-600 text-white shadow-sm"
                  : "border-slate-200 bg-white text-slate-700 hover:border-slate-300"
              }`}
            >
              All Uploaded Documents
            </button>

            {docsError && (
              <p className="rounded-lg border border-amber-200 bg-amber-50 p-2.5 text-[11px] text-amber-800">
                {docsError}
              </p>
            )}

            {docsLoading ? (
              <div className="space-y-2 pt-1">
                <div className="h-14 animate-pulse rounded-xl bg-slate-200/70" />
                <div className="h-14 animate-pulse rounded-xl bg-slate-200/70" />
              </div>
            ) : documents.length === 0 ? (
              <p className="rounded-xl border border-dashed border-slate-300 bg-white/60 p-3 text-center text-xs text-slate-500">
                Upload a PDF above to index its chunks into pgvector.
              </p>
            ) : (
              <div className="space-y-2">
                {documents.map((doc) => (
                  <DocumentCard
                    key={doc.id}
                    document={doc}
                    isSelected={selectedDocId === doc.id}
                    onSelect={handleSelectScope}
                    onDelete={handleDeleteDocument}
                  />
                ))}
              </div>
            )}
          </div>
        </div>
      </aside>

      {/* Main Chat Window */}
      <main className="flex min-w-0 flex-1 flex-col bg-slate-50">
        <header className="flex h-14 shrink-0 items-center justify-between border-b border-slate-200 bg-white px-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setSidebarOpen((v) => !v)}
              className="rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-100"
              aria-label={sidebarOpen ? "Collapse sidebar" : "Expand sidebar"}
              title={sidebarOpen ? "Collapse sidebar" : "Expand sidebar"}
            >
              <svg
                className="h-4 w-4"
                fill="none"
                viewBox="0 0 24 24"
                strokeWidth={1.75}
                stroke="currentColor"
                aria-hidden="true"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  d="M3.75 6.75h16.5M3.75 12h16.5m-16.5 5.25h16.5"
                />
              </svg>
            </button>

            <div className="min-w-0">
              <h1 className="truncate text-sm font-semibold text-slate-900">
                {activeDocument
                  ? activeDocument.fileName
                  : selectedDocId
                  ? `Document ${selectedDocId}`
                  : "All Documents"}
              </h1>
              <p className="text-[11px] text-slate-500">
                {activeDocument
                  ? `${activeDocument.pageCount} pages · ${activeDocument.chunkCount} indexed chunks · Top-5 cosine RAG`
                  : "Searching across all uploaded PDFs · Top-5 cosine RAG"}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleNewChat}
              disabled={isStreaming}
              className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 disabled:opacity-50"
            >
              New Chat
            </button>
          </div>
        </header>

        {/* Messages Feed */}
        <div className="custom-scrollbar flex-1 overflow-y-auto px-4 py-6 sm:px-6">
          <div className="mx-auto max-w-3xl space-y-4">
            {historyLoading ? (
              <div className="py-12 text-center text-xs text-slate-500">
                Loading conversation history...
              </div>
            ) : messages.length === 0 ? (
              <div className="rounded-2xl border border-slate-200 bg-white p-6 text-center shadow-sm">
                <div className="mx-auto mb-3 flex h-11 w-11 items-center justify-center rounded-2xl bg-indigo-50 text-indigo-600">
                  <svg
                    className="h-6 w-6"
                    fill="none"
                    viewBox="0 0 24 24"
                    strokeWidth={1.75}
                    stroke="currentColor"
                    aria-hidden="true"
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      d="M7.5 8.25h9m-9 3H12m-9.75 1.51c0 1.6 1.123 2.994 2.707 3.227 1.129.166 2.27.293 3.423.379.35.026.67.21.865.501L12 21l2.755-4.133a1.14 1.14 0 01.865-.501 48.172 48.172 0 003.423-.379c1.584-.233 2.707-1.626 2.707-3.228V6.741c0-1.602-1.123-2.995-2.707-3.228A48.394 48.394 0 0012 3c-2.392 0-4.744.175-7.043.513C3.373 3.746 2.25 5.14 2.25 6.741v6.018z"
                    />
                  </svg>
                </div>
                <h2 className="text-base font-semibold text-slate-900">
                  Ask grounded questions about your PDFs
                </h2>
                <p className="mt-1 text-xs text-slate-500 max-w-md mx-auto">
                  Answers are strictly grounded in the Top-5 most similar chunks from pgvector,
                  with inline [Source N] citations and optional image attachments.
                </p>

                <div className="mt-5 grid gap-2 sm:grid-cols-3 text-left">
                  {STARTER_PROMPTS.map((prompt, idx) => (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => setInputText(prompt)}
                      className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 text-xs text-slate-700 transition hover:border-indigo-300 hover:bg-indigo-50/50"
                    >
                      {prompt}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              messages.map((msg, idx) => (
                <ChatMessage
                  key={msg.id || idx}
                  role={msg.role}
                  content={msg.content}
                  sources={msg.sources}
                  imagePreview={msg.imagePreview}
                  isStreaming={msg.isStreaming}
                  canRegenerate={
                    msg.role === "assistant" && idx === messages.length - 1
                  }
                  onRegenerate={handleRegenerate}
                />
              ))
            )}
            <div ref={messagesEndRef} />
          </div>
        </div>

        {/* Composer */}
        <div className="shrink-0 border-t border-slate-200 bg-white px-4 py-3 sm:px-6">
          <div className="mx-auto max-w-3xl space-y-2">
            {chatError && (
              <div
                role="status"
                aria-live="polite"
                className="flex items-center justify-between rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700"
              >
                <span>{chatError}</span>
                <button
                  type="button"
                  onClick={() => setChatError("")}
                  className="ml-3 font-semibold hover:underline"
                >
                  Dismiss
                </button>
              </div>
            )}

            {attachedImage && (
              <div className="flex items-center gap-3 rounded-xl border border-slate-200 bg-slate-50 p-2">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={attachedImage.previewUrl}
                  alt="Attachment preview"
                  className="h-12 w-12 rounded-lg object-cover border border-slate-200"
                />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-xs font-medium text-slate-800">
                    {attachedImage.name}
                  </p>
                  <p className="text-[11px] text-slate-500">
                    {attachedImage.mediaType} · Ready to send
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setAttachedImage(null)}
                  className="rounded-lg px-2 py-1 text-xs font-medium text-slate-500 hover:bg-slate-200 hover:text-slate-800"
                >
                  Remove
                </button>
              </div>
            )}

            <form
              ref={formRef}
              onSubmit={handleSubmit}
              className="flex items-end gap-2 rounded-2xl border border-slate-300 bg-white p-2 shadow-sm focus-within:border-indigo-500 focus-within:ring-2 focus-within:ring-indigo-500/20"
            >
              <input
                ref={imageInputRef}
                type="file"
                accept="image/jpeg,image/png,image/gif,image/webp"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) readImageFile(file);
                  e.target.value = "";
                }}
                className="sr-only"
                aria-label="Attach image"
              />

              <button
                type="button"
                disabled={isStreaming}
                onClick={() => imageInputRef.current?.click()}
                className="shrink-0 rounded-xl p-2 text-slate-500 transition hover:bg-slate-100 hover:text-indigo-600 disabled:opacity-40"
                title="Attach image (or paste into chat)"
                aria-label="Attach image"
              >
                <svg
                  className="h-5 w-5"
                  fill="none"
                  viewBox="0 0 24 24"
                  strokeWidth={1.75}
                  stroke="currentColor"
                  aria-hidden="true"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    d="M2.25 15.75l5.159-5.159a2.25 2.25 0 013.182 0l5.159 5.159m-1.5-1.5l1.409-1.409a2.25 2.25 0 013.182 0l2.909 2.909m-18 3.75h16.5a1.5 1.5 0 001.5-1.5V6a1.5 1.5 0 00-1.5-1.5H3.75A1.5 1.5 0 002.25 6v12a1.5 1.5 0 001.5 1.5zm10.5-11.25h.008v.008h-.008V8.25zm.375 0a.375.375 0 11-.75 0 .375.375 0 01.75 0z"
                  />
                </svg>
              </button>

              <label htmlFor="chat-input" className="sr-only">
                Ask a question about your uploaded documents
              </label>
              <textarea
                id="chat-input"
                value={inputText}
                onChange={(e) => setInputText(e.target.value)}
                onKeyDown={handleKeyDown}
                onPaste={handlePaste}
                placeholder="Ask a question about your documents (Shift+Enter for new line)..."
                rows={1}
                className="chat-textarea flex-1 resize-none border-0 bg-transparent px-1 py-1.5 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none"
              />

              {isStreaming ? (
                <button
                  type="button"
                  onClick={handleStopGenerating}
                  className="shrink-0 rounded-xl bg-rose-600 px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-rose-700"
                >
                  Stop Generating
                </button>
              ) : (
                <button
                  type="submit"
                  disabled={!inputText.trim()}
                  className="shrink-0 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white transition hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  Send
                </button>
              )}
            </form>
          </div>
        </div>
      </main>
    </div>
  );
};

export default WorkspaceLayout;
