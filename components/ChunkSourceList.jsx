import React, { useRef, useState } from "react";

const ChunkSourceList = ({ sources = [] }) => {
  const containerRef = useRef(null);
  const [allExpanded, setAllExpanded] = useState(false);

  if (!Array.isArray(sources) || sources.length === 0) {
    return null;
  }

  const handleToggleAll = () => {
    const next = !allExpanded;
    if (containerRef.current) {
      const detailsList = containerRef.current.querySelectorAll("details");
      detailsList.forEach((el) => {
        el.open = next;
      });
    }
    setAllExpanded(next);
  };

  const syncToggleState = () => {
    if (!containerRef.current) return;
    const detailsList = Array.from(containerRef.current.querySelectorAll("details"));
    if (detailsList.length > 0) {
      setAllExpanded(detailsList.every((el) => el.open));
    }
  };

  return (
    <section
      ref={containerRef}
      aria-label="Retrieved source citations"
      className="mt-3 pt-3 border-t border-slate-200/80 space-y-2"
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
          Sources ({sources.length})
        </span>
        {sources.length > 1 && (
          <button
            type="button"
            aria-expanded={allExpanded}
            onClick={handleToggleAll}
            className="text-[11px] font-medium text-indigo-600 hover:text-indigo-800"
          >
            {allExpanded ? "Collapse all" : "Expand all"}
          </button>
        )}
      </div>

      <div className="space-y-1.5">
        {sources.map((src, idx) => {
          if (typeof src === "string") {
            return (
              <div
                key={idx}
                className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-700"
              >
                {src}
              </div>
            );
          }

          const sourceNum = src.sourceNumber ?? idx + 1;
          const similarityPct =
            src.similarity != null ? `${(Number(src.similarity) * 100).toFixed(1)}%` : null;

          return (
            <details
              key={src.chunkId || `${sourceNum}-${idx}`}
              onToggle={syncToggleState}
              className="citation-details rounded-xl border border-slate-200 bg-slate-50/80 text-xs transition hover:border-slate-300"
            >
              <summary className="px-3 py-2 font-medium text-slate-700 select-none">
                <span className="inline-flex items-center rounded bg-indigo-100 px-1.5 py-0.5 text-[10px] font-bold text-indigo-700 shrink-0">
                  Source {sourceNum}
                </span>
                <span className="truncate font-semibold text-slate-800">
                  {src.fileName || "Document"}
                </span>
                <span className="text-[11px] text-slate-500 shrink-0">
                  p.{src.pageNumber ?? 1} · Chunk #{src.chunkIndex ?? idx}
                </span>
                {similarityPct && (
                  <span className="ml-auto rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-semibold text-emerald-800 shrink-0">
                    {similarityPct} match
                  </span>
                )}
              </summary>
              <div className="border-t border-slate-200/80 bg-white px-3 py-2.5 text-[12px] leading-relaxed text-slate-700 whitespace-pre-wrap rounded-b-xl">
                {src.snippet}
              </div>
            </details>
          );
        })}
      </div>
    </section>
  );
};

export default ChunkSourceList;
