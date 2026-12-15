export default function handler(req, res) {
  if (req.method !== "GET" && req.method !== "POST") {
    res.setHeader("Allow", ["GET", "POST"]);
    return res.status(405).json({ error: `Method ${req.method} Not Allowed` });
  }

  return res.status(200).json({
    authenticated: true,
    mode: "local",
    user: {
      id: "local-user",
      name: "Workspace User",
    },
  });
}
