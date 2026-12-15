import React, { useRef, useState } from "react";

const BASE_STAGES = [
  { stage: 1, key: "validate", label: "Validate PDF" },
  { stage: 2, key: "extract", label: "Extract Pages" },
  { stage: 3, key: "clean", label: "Clean Text" },
  { stage: 4, key: "chunk", label: "Chunk (500 tok)" },
  { stage: 5, key: "embed", label: "Embed (1536d)" },
  { stage: 6, key: "store", label: "Store Vectors" },
  { stage: 7, key: "complete", label: "Ready" },
];

const MAX_BYTES = 10 * 1024 * 1024;

function parseSseBuffer(buffer, onEvent) {
  const parts = buffer.split(/\r?\n\r?\n/);
  const remainder = parts.pop() || "";

  for (const part of parts) {
    if (!part.trim()) continue;
    let eventName = "message";
    const dataLines = [];

    for (const line of part.split(/\r?\n/)) {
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
        // Ignore malformed partial JSON frame
      }
    }
  }

  return remainder;
}

const PdfUploader = ({ onUpload, onUploaded, compact = false }) => {
  const fileInputRef = useRef(null);
  const [isDragging, setIsDragging] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [activeFileName, setActiveFileName] = useState("");
  const [stages, setStages] = useState([]);
  const [statusMessage, setStatusMessage] = useState("");
  const [errorMessage, setErrorMessage] = useState("");

  const completedCount = stages.filter((s) => s.status === "done").length;

  const processFile = async (file) => {
    if (!file) return;

    setErrorMessage("");
    setStatusMessage("");

    if (
      file.type &&
      file.type !== "application/pdf" &&
      !file.name.toLowerCase().endsWith(".pdf")
    ) {
      setErrorMessage("Please select a valid .pdf file.");
      return;
    }

    if (file.size > MAX_BYTES) {
      setErrorMessage("File exceeds the 10MB maximum PDF limit.");
      return;
    }

    // Preserve starter callback compatibility if caller supplied custom onUpload
    if (typeof onUpload === "function" && typeof onUploaded !== "function") {
      onUpload(file);
      return;
    }

    setIsUploading(true);
    setActiveFileName(file.name);
    setStages(BASE_STAGES.map((s) => ({ ...s, status: "pending", detail: "" })));

    try {
      const formData = new FormData();
      formData.append("file", file);

      const response = await fetch("/api/upload?stream=true", {
        method: "POST",
        headers: {
          Accept: "text/event-stream",
        },
        body: formData,
      });

      const contentType = response.headers.get("content-type") || "";

      if (!contentType.includes("text/event-stream")) {
        const data = await response.json();
        if (!response.ok) {
          throw new Error(data?.error || "PDF upload failed.");
        }
        setStages(BASE_STAGES.map((s) => ({ ...s, status: "done", detail: "" })));
        setStatusMessage(`Uploaded "${data.document?.fileName || file.name}"`);
        if (typeof onUploaded === "function") onUploaded(data.document);
        if (typeof onUpload === "function") onUpload(file, data.document);
        return;
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let sseBuffer = "";
      let uploadedDoc = null;
      let streamError = null;

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        sseBuffer += decoder.decode(value, { stream: true });
        sseBuffer = parseSseBuffer(sseBuffer, (eventName, payload) => {
          if (eventName === "stage") {
            setStages((prev) =>
              prev.map((item) =>
                item.stage === payload.stage
                  ? {
                      ...item,
                      status: payload.status,
                      detail: payload.detail || item.detail,
                    }
                  : item
              )
            );
          } else if (eventName === "complete") {
            uploadedDoc = payload?.document || null;
          } else if (eventName === "error") {
            streamError = payload?.error || "Ingestion failed.";
          }
        });
      }

      if (streamError) {
        throw new Error(streamError);
      }

      if (uploadedDoc) {
        setStatusMessage(
          `Ready: ${uploadedDoc.fileName} (${uploadedDoc.pageCount}p, ${uploadedDoc.chunkCount} chunks)`
        );
        if (typeof onUploaded === "function") onUploaded(uploadedDoc);
        if (typeof onUpload === "function") onUpload(file, uploadedDoc);
      }
    } catch (err) {
      setErrorMessage(err?.message || "Failed to upload PDF.");
      setStages((prev) =>
        prev.map((item) =>
          item.status === "running" ? { ...item, status: "error" } : item
        )
      );
    } finally {
      setIsUploading(false);
      if (fileInputRef.current) {
        fileInputRef.current.value = "";
      }
    }
  };

  const handleFileChange = (e) => {
    const file = e.target.files?.[0];
    if (file) processFile(file);
  };

  const handleDrop = (e) => {
    e.preventDefault();
    setIsDragging(false);
    if (isUploading) return;
    const file = e.dataTransfer?.files?.[0];
    if (file) processFile(file);
  };

  return (
    <div className="space-y-2.5">
      <div
        onDragOver={(e) => {
          e.preventDefault();
          if (!isUploading) setIsDragging(true);
        }}
        onDragLeave={() => setIsDragging(false)}
        onDrop={handleDrop}
        className={`relative rounded-xl border-2 border-dashed transition-colors ${
          compact ? "p-3" : "p-5"
        } ${
          isDragging
            ? "border-indigo-500 bg-indigo-50/70"
            : "border-slate-300 bg-white hover:border-indigo-400"
        } ${isUploading ? "opacity-75 cursor-wait" : "cursor-pointer"}`}
        onClick={() => !isUploading && fileInputRef.current?.click()}
      >
        <input
          ref={fileInputRef}
          type="file"
          accept="application/pdf,.pdf"
          onChange={handleFileChange}
          disabled={isUploading}
          className="sr-only"
          aria-label="Upload PDF document"
        />

        <div className="flex items-center gap-3">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-indigo-50 text-indigo-600">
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
                d="M12 16.5V9.75m0 0l3 3m-3-3l-3 3M6.75 19.5a4.5 4.5 0 01-1.41-8.775 5.25 5.25 0 0110.233-2.33 3 3 0 013.758 3.848A3.752 3.752 0 0118 19.5H6.75z"
              />
            </svg>
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-xs font-semibold text-slate-800 truncate">
              {isUploading ? `Ingesting ${activeFileName}...` : "Upload PDF (max 10MB)"}
            </p>
            <p className="text-[11px] text-slate-500">
              {isUploading
                ? `Stage ${Math.min(completedCount + 1, 7)} of 7`
                : "Drag & drop or click to select"}
            </p>
          </div>
        </div>
      </div>

      {stages.length > 0 && (
        <div className="rounded-xl border border-slate-200 bg-white p-3 space-y-2 shadow-sm">
          <div className="flex items-center justify-between text-[11px] font-medium text-slate-600">
            <span className="truncate">{activeFileName}</span>
            <span>{completedCount}/7</span>
          </div>

          <progress
            className="stage-progress"
            max={BASE_STAGES.length}
            value={isUploading && completedCount === 0 ? undefined : completedCount}
            aria-label="PDF ingestion progress"
          />

          <ul className="space-y-1 pt-0.5">
            {stages.map((s) => (
              <li
                key={s.stage}
                className="flex items-center justify-between gap-2 text-[11px]"
              >
                <span className="flex items-center gap-1.5 min-w-0">
                  {s.status === "done" ? (
                    <span className="inline-block h-2 w-2 shrink-0 rounded-full bg-emerald-500" />
                  ) : s.status === "running" ? (
                    <span className="inline-block h-2 w-2 shrink-0 rounded-full bg-indigo-600 animate-pulse" />
                  ) : s.status === "error" ? (
                    <span className="inline-block h-2 w-2 shrink-0 rounded-full bg-rose-500" />
                  ) : (
                    <span className="inline-block h-2 w-2 shrink-0 rounded-full bg-slate-300" />
                  )}
                  <span
                    className={`truncate ${
                      s.status === "done"
                        ? "text-slate-700 font-medium"
                        : s.status === "running"
                        ? "text-indigo-700 font-semibold"
                        : s.status === "error"
                        ? "text-rose-700 font-medium"
                        : "text-slate-400"
                    }`}
                  >
                    {s.stage}. {s.label}
                  </span>
                </span>
                {s.detail && (
                  <span className="text-[10px] text-slate-400 truncate max-w-[115px]">
                    {s.detail}
                  </span>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}

      {statusMessage && (
        <p
          role="status"
          aria-live="polite"
          className="rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 text-[11px] font-medium text-emerald-800"
        >
          {statusMessage}
        </p>
      )}

      {errorMessage && (
        <p
          role="status"
          aria-live="polite"
          className="rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-[11px] font-medium text-rose-700"
        >
          {errorMessage}
        </p>
      )}
    </div>
  );
};

export default PdfUploader;
