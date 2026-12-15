import { deleteDocument, getDocumentById } from "../../../lib/db";

export default async function handler(req, res) {
  const { id } = req.query;
  if (!id || typeof id !== "string") {
    return res.status(400).json({ error: "Document ID is required." });
  }

  if (req.method === "GET") {
    try {
      const document = await getDocumentById(id);
      if (!document) {
        return res.status(404).json({ error: "Document not found." });
      }
      return res.status(200).json({ document });
    } catch (err) {
      return res.status(500).json({
        error: err?.message || "Failed to fetch document.",
      });
    }
  }

  if (req.method === "DELETE") {
    try {
      const existing = await getDocumentById(id);
      if (!existing) {
        return res.status(404).json({ error: "Document not found." });
      }
      await deleteDocument(id);
      return res.status(200).json({ deleted: true, id });
    } catch (err) {
      return res.status(500).json({
        error: err?.message || "Failed to delete document.",
      });
    }
  }

  res.setHeader("Allow", ["GET", "DELETE"]);
  return res.status(405).json({ error: `Method ${req.method} Not Allowed` });
}
