import React, { useState } from "react";
import ChunkSourceList from "./ChunkSourceList";

function renderFormattedText(text) {
  if (!text) return null;
  const segments = text.split(/(\[Source\s+\d+\])/g);
  return segments.map((part, idx) => {
    if (/^\[Source\s+\d+\]$/.test(part)) {
      return (
        <span
          key={idx}
          className="mx-0.5 inline-flex items-center rounded bg-indigo-100 px-1.5 py-0.5 text-[11px] font-semibold text-indigo-700 align-baseline"
        >
          {part}
        </span>
      );
    }
    return <React.Fragment key={idx}>{part}</React.Fragment>;
  });
}

const ChatMessage = ({
  role,
  sender,
  content,
  message,
  sources = [],
  imagePreview = null,
  isStreaming = false,
  canRegenerate = false,
  onRegenerate,
}) => {
  const [copied, setCopied] = useState(false);

  const normalizedRole =
    role || (sender && sender.toLowerCase() === "user" ? "user" : "assistant");
  const isUser = normalizedRole === "user";
  const textContent = content ?? message ?? "";
  const isThinking = !isUser && isStreaming && !textContent;

  const handleCopy = async () => {
    if (!textContent) return;
    try {
      await navigator.clipboard.writeText(textContent);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard API unavailable
    }
  };

  if (isUser) {
    return (
      <div className="flex justify-end">
        <div className="max-w-[82%] rounded-2xl rounded-tr-sm bg-indigo-600 px-4 py-3 text-sm text-white shadow-sm">
          {imagePreview && (
            <div className="mb-2.5 overflow-hidden rounded-xl border border-indigo-400/40 bg-indigo-950/20">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={imagePreview}
                alt="Attached by user"
                className="max-h-56 w-auto object-contain"
              />
            </div>
          )}
          <div className="whitespace-pre-wrap leading-relaxed">{textContent}</div>
        </div>
      </div>
    );
  }

  return (
    <div className="flex justify-start">
      <div className="w-full max-w-[90%] rounded-2xl rounded-tl-sm border border-slate-200 bg-white px-4 py-3.5 text-sm text-slate-800 shadow-sm">
        <div className="mb-1.5 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="flex h-6 w-6 items-center justify-center rounded-full bg-indigo-100 text-[11px] font-bold text-indigo-700">
              AI
            </span>
            <span className="text-xs font-semibold text-slate-700">
              Research Assistant
            </span>
          </div>

          {!isStreaming && textContent && (
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={handleCopy}
                className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium text-slate-500 transition hover:bg-slate-100 hover:text-slate-800"
                title="Copy answer"
              >
                {copied ? "Copied!" : "Copy"}
              </button>
              {canRegenerate && typeof onRegenerate === "function" && (
                <button
                  type="button"
                  onClick={onRegenerate}
                  className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium text-slate-500 transition hover:bg-slate-100 hover:text-slate-800"
                  title="Regenerate response"
                >
                  Regenerate
                </button>
              )}
            </div>
          )}
        </div>

        {isThinking ? (
          <div className="flex items-center gap-2 py-2 text-xs text-slate-500">
            <span className="inline-flex gap-1" aria-hidden="true">
              <span className="h-1.5 w-1.5 rounded-full bg-indigo-500 animate-bounce" />
              <span className="h-1.5 w-1.5 rounded-full bg-indigo-500 animate-bounce [animation-delay:150ms]" />
              <span className="h-1.5 w-1.5 rounded-full bg-indigo-500 animate-bounce [animation-delay:300ms]" />
            </span>
            <span>Searching document chunks &amp; thinking...</span>
          </div>
        ) : (
          <div className="whitespace-pre-wrap leading-relaxed text-slate-800">
            {renderFormattedText(textContent)}
            {isStreaming && <span className="streaming-caret" aria-hidden="true" />}
          </div>
        )}

        <ChunkSourceList sources={sources} />
      </div>
    </div>
  );
};

export default ChatMessage;
