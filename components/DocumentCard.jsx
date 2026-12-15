import React, { useState } from "react";
import Link from "next/link";

const DocumentCard = ({
  document,
  title,
  description,
  isSelected = false,
  onSelect,
  onDelete,
  variant = "sidebar",
}) => {
  const [confirming, setConfirming] = useState(false);
  const [deleting, setDeleting] = useState(false);

  // Backward-compatible fallback if rendered with starter props (title, description)
  const docId = document?.id;
  const displayName = document?.fileName || title || "Untitled Document";
  const pageCount = document?.pageCount;
  const chunkCount = document?.chunkCount;
  const createdAt = document?.createdAt
    ? new Date(document.createdAt).toLocaleDateString(undefined, {
        month: "short",
        day: "numeric",
      })
    : null;

  const handleDelete = async (e) => {
    e.stopPropagation();
    if (!confirming) {
      setConfirming(true);
      return;
    }
    if (!onDelete || !docId) return;
    setDeleting(true);
    try {
      await onDelete(docId);
    } finally {
      setDeleting(false);
      setConfirming(false);
    }
  };

  if (variant === "library") {
    return (
      <div className="group flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-5 shadow-sm transition hover:border-indigo-300 hover:shadow-md">
        <div className="space-y-3">
          <div className="flex items-start justify-between gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600">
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
                  d="M19.5 14.25v-2.625a3.375 3.375 0 00-3.375-3.375h-1.5A1.125 1.125 0 0113.5 7.125v-1.5a3.375 3.375 0 00-3.375-3.375H8.25m2.25 0H5.625c-.621 0-1.125.504-1.125 1.125v17.25c0 .621.504 1.125 1.125 1.125h12.75c.621 0 1.125-.504 1.125-1.125V11.25a9 9 0 00-9-9z"
                />
              </svg>
            </div>
            {createdAt && (
              <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-medium text-slate-600">
                {createdAt}
              </span>
            )}
          </div>

          <div>
            <h3
              className="text-sm font-semibold text-slate-900 line-clamp-2"
              title={displayName}
            >
              {displayName}
            </h3>
            {description && (
              <p className="mt-1 text-xs text-slate-500">{description}</p>
            )}
          </div>

          {(pageCount != null || chunkCount != null) && (
            <div className="flex items-center gap-2 text-xs text-slate-600">
              <span className="rounded-md bg-slate-100 px-2 py-0.5 font-medium">
                {pageCount} {pageCount === 1 ? "page" : "pages"}
              </span>
              <span className="rounded-md bg-indigo-50 px-2 py-0.5 font-medium text-indigo-700">
                {chunkCount} {chunkCount === 1 ? "chunk" : "chunks"}
              </span>
            </div>
          )}
        </div>

        <div className="mt-5 flex items-center justify-between gap-2 border-t border-slate-100 pt-3">
          {docId ? (
            <Link
              href={`/chat/${docId}`}
              className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-indigo-700"
            >
              Chat with PDF
            </Link>
          ) : (
            <span />
          )}

          {onDelete && docId && (
            <div className="flex items-center gap-1.5">
              {confirming && (
                <button
                  type="button"
                  onClick={() => setConfirming(false)}
                  className="rounded-lg px-2 py-1 text-xs font-medium text-slate-500 hover:bg-slate-100"
                >
                  Cancel
                </button>
              )}
              <button
                type="button"
                disabled={deleting}
                onClick={handleDelete}
                className={`rounded-lg px-2.5 py-1 text-xs font-medium transition ${
                  confirming
                    ? "bg-rose-600 text-white hover:bg-rose-700"
                    : "text-slate-500 hover:bg-rose-50 hover:text-rose-600"
                }`}
              >
                {deleting ? "Deleting..." : confirming ? "Confirm" : "Delete"}
              </button>
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <div
      className={`group rounded-xl border p-2.5 transition ${
        isSelected
          ? "border-indigo-500 bg-indigo-50/70 ring-1 ring-indigo-500/30"
          : "border-slate-200 bg-white hover:border-slate-300"
      }`}
    >
      <div className="flex items-start justify-between gap-2">
        <button
          type="button"
          onClick={() => onSelect && onSelect(docId)}
          className="min-w-0 flex-1 text-left"
        >
          <p
            className={`truncate text-xs font-semibold ${
              isSelected ? "text-indigo-900" : "text-slate-800"
            }`}
            title={displayName}
          >
            {displayName}
          </p>
          <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500">
            {pageCount != null && <span>{pageCount}p</span>}
            {chunkCount != null && (
              <>
                <span aria-hidden="true">·</span>
                <span>{chunkCount} chunks</span>
              </>
            )}
            {createdAt && (
              <>
                <span aria-hidden="true">·</span>
                <span>{createdAt}</span>
              </>
            )}
          </div>
        </button>

        {onDelete && docId && (
          <div className="flex shrink-0 items-center gap-1">
            {confirming ? (
              <>
                <button
                  type="button"
                  disabled={deleting}
                  onClick={handleDelete}
                  className="rounded px-1.5 py-0.5 text-[10px] font-semibold bg-rose-600 text-white hover:bg-rose-700"
                  title="Confirm delete"
                >
                  {deleting ? "..." : "Yes"}
                </button>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setConfirming(false);
                  }}
                  className="rounded px-1.5 py-0.5 text-[10px] font-medium text-slate-500 hover:bg-slate-200"
                >
                  No
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={handleDelete}
                className="rounded p-1 text-slate-400 opacity-75 transition hover:bg-rose-50 hover:text-rose-600 group-hover:opacity-100"
                aria-label={`Delete ${displayName}`}
                title="Delete document"
              >
                <svg
                  className="h-3.5 w-3.5"
                  fill="none"
                  viewBox="0 0 24 24"
                  strokeWidth={1.75}
                  stroke="currentColor"
                  aria-hidden="true"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    d="M14.74 9l-.346 9m-4.788 0L9.26 9m9.968-3.21c.342.052.682.107 1.022.166m-1.022-.165L18.16 19.673a2.25 2.25 0 01-2.244 2.077H8.084a2.25 2.25 0 01-2.244-2.077L4.772 5.79m14.456 0a48.108 48.108 0 00-3.478-.397m-12 .562c.34-.059.68-.114 1.022-.165m0 0a48.11 48.11 0 013.478-.397m7.5 0v-.916c0-1.18-.91-2.164-2.09-2.201a51.964 51.964 0 00-3.32 0c-1.18.037-2.09 1.022-2.09 2.201v.916m7.5 0a48.667 48.667 0 00-7.5 0"
                  />
                </svg>
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
};

export default DocumentCard;
