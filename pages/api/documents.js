import { getDocuments } from "../../lib/db";

export default async function handler(req, res) {
  if (req.method !== "GET") {
    res.setHeader("Allow", ["GET"]);
    return res.status(405).json({ error: `Method ${req.method} Not Allowed` });
  }

  try {
    const documents = await getDocuments();
    return res.status(200).json({ documents });
  } catch (err) {
    return res.status(500).json({
      error: err?.message || "Failed to fetch documents.",
    });
  }
}
