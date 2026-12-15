import prisma from "../../lib/db";

export default async function handler(req, res) {
  if (req.method === "GET") {
    try {
      const { conversationId, documentId } = req.query;
      let conversation = null;

      if (conversationId && typeof conversationId === "string") {
        conversation = await prisma.conversation.findUnique({
          where: { id: conversationId },
          include: {
            messages: {
              orderBy: { createdAt: "asc" },
            },
          },
        });
      } else {
        const scopedDocId =
          documentId && documentId !== "all" ? String(documentId) : null;
        conversation = await prisma.conversation.findFirst({
          where: { documentId: scopedDocId },
          orderBy: { updatedAt: "desc" },
          include: {
            messages: {
              orderBy: { createdAt: "asc" },
            },
          },
        });
      }

      return res.status(200).json({
        conversation: conversation
          ? {
              id: conversation.id,
              title: conversation.title,
              documentId: conversation.documentId,
              updatedAt: conversation.updatedAt,
            }
          : null,
        messages: conversation?.messages || [],
      });
    } catch (err) {
      return res.status(500).json({
        error: err?.message || "Failed to load conversation.",
      });
    }
  }

  if (req.method === "DELETE") {
    try {
      const { conversationId } = req.query;
      if (!conversationId || typeof conversationId !== "string") {
        return res.status(400).json({ error: "conversationId is required." });
      }
      await prisma.conversation.delete({
        where: { id: conversationId },
      });
      return res.status(200).json({ deleted: true, conversationId });
    } catch (err) {
      return res.status(500).json({
        error: err?.message || "Failed to delete conversation.",
      });
    }
  }

  res.setHeader("Allow", ["GET", "DELETE"]);
  return res.status(405).json({ error: `Method ${req.method} Not Allowed` });
}
