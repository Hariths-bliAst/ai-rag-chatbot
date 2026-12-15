import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import PdfUploader from "../components/PdfUploader";
import DocumentCard from "../components/DocumentCard";

const DocumentsPage = () => {
  const [documents, setDocuments] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [searchQuery, setSearchQuery] = useState("");

  const fetchDocuments = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const res = await fetch("/api/documents");
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.error || "Failed to load documents.");
      }
      setDocuments(Array.isArray(data.documents) ? data.documents : []);
    } catch (err) {
      setError(
        err?.message || "Database unavailable. Configure DATABASE_URL and run prisma db push."
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchDocuments();
  }, [fetchDocuments]);

  const handleUploaded = (doc) => {
    if (!doc) return;
    setDocuments((prev) => [doc, ...prev.filter((d) => d.id !== doc.id)]);
  };

  const handleDelete = async (docId) => {
    const res = await fetch(`/api/documents/${encodeURIComponent(docId)}`, {
      method: "DELETE",
    });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      setError(data?.error || "Failed to delete document.");
      return;
    }
    setDocuments((prev) => prev.filter((d) => d.id !== docId));
  };

  const filteredDocuments = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return documents;
    return documents.filter((d) => d.fileName.toLowerCase().includes(q));
  }, [documents, searchQuery]);

  const totals = useMemo(() => {
    return documents.reduce(
      (acc, d) => ({
        pages: acc.pages + (d.pageCount || 0),
        chunks: acc.chunks + (d.chunkCount || 0),
      }),
      { pages: 0, chunks: 0 }
    );
  }, [documents]);

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between px-4 sm:px-6">
          <div className="flex items-center gap-3">
            <Link href="/" className="flex items-center gap-2 font-bold text-slate-900">
              <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-indigo-600 text-xs font-bold text-white">
                R
              </span>
              <span className="text-sm tracking-tight">DocuChat RAG</span>
            </Link>
            <span className="text-slate-300">/</span>
            <h1 className="text-sm font-semibold text-slate-700">Document Library</h1>
          </div>

          <Link
            href="/"
            className="rounded-lg bg-indigo-600 px-3.5 py-1.5 text-xs font-semibold text-white transition hover:bg-indigo-700"
          >
            Open Chat Workspace
          </Link>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-4 py-8 sm:px-6 space-y-8">
        <section className="grid gap-6 lg:grid-cols-3">
          <div className="lg:col-span-2 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
            <h2 className="text-base font-semibold text-slate-900">
              Ingest New PDF Document
            </h2>
            <p className="mt-1 mb-4 text-xs text-slate-500">
              7-stage pipeline: Validate (&le;10MB) &rarr; Extract pages &rarr; Clean text &rarr;
              500-token chunks (50 overlap) &rarr; 1536-dim embeddings &rarr; PostgreSQL + pgvector.
            </p>
            <PdfUploader onUploaded={handleUploaded} />
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm flex flex-col justify-between">
            <div>
              <h2 className="text-base font-semibold text-slate-900">Library Summary</h2>
              <p className="mt-1 text-xs text-slate-500">
                Indexed documents available for Top-5 cosine retrieval.
              </p>
            </div>
            <dl className="mt-6 grid grid-cols-3 gap-3 text-center">
              <div className="rounded-xl bg-slate-50 p-3">
                <dt className="text-[11px] font-medium text-slate-500">PDFs</dt>
                <dd className="mt-1 text-lg font-bold text-slate-900">{documents.length}</dd>
              </div>
              <div className="rounded-xl bg-slate-50 p-3">
                <dt className="text-[11px] font-medium text-slate-500">Pages</dt>
                <dd className="mt-1 text-lg font-bold text-slate-900">{totals.pages}</dd>
              </div>
              <div className="rounded-xl bg-indigo-50 p-3">
                <dt className="text-[11px] font-medium text-indigo-700">Chunks</dt>
                <dd className="mt-1 text-lg font-bold text-indigo-700">{totals.chunks}</dd>
              </div>
            </dl>
          </div>
        </section>

        <section className="space-y-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <h2 className="text-base font-semibold text-slate-900">
              Uploaded Documents ({filteredDocuments.length})
            </h2>
            <div className="w-full sm:w-72">
              <label htmlFor="doc-search" className="sr-only">
                Filter documents by filename
              </label>
              <input
                id="doc-search"
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search filenames..."
                className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
              />
            </div>
          </div>

          {error && (
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-800">
              {error}
            </div>
          )}

          {loading ? (
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {[1, 2, 3].map((i) => (
                <div
                  key={i}
                  className="h-44 animate-pulse rounded-2xl border border-slate-200 bg-white"
                />
              ))}
            </div>
          ) : filteredDocuments.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center text-sm text-slate-500">
              {documents.length === 0
                ? "No PDFs uploaded yet. Use the uploader above to ingest your first document."
                : "No documents match your search filter."}
            </div>
          ) : (
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {filteredDocuments.map((doc) => (
                <DocumentCard
                  key={doc.id}
                  document={doc}
                  variant="library"
                  onDelete={handleDelete}
                />
              ))}
            </div>
          )}
        </section>
      </main>
    </div>
  );
};

export default DocumentsPage;
