import { ingestPdfBuffer, MAX_PDF_BYTES } from "../../lib/pdfPipeline";

export const config = {
  api: {
    bodyParser: false,
  },
};

const MAX_REQUEST_BYTES = MAX_PDF_BYTES + 2 * 1024 * 1024; // 10MB PDF + multipart/base64 overhead

function readRawBody(req, maxBytes) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let totalBytes = 0;
    let settled = false;

    req.on("data", (chunk) => {
      if (settled) return;
      totalBytes += chunk.length;
      if (totalBytes > maxBytes) {
        settled = true;
        const err = new Error("Uploaded payload exceeds 10MB PDF size limit.");
        err.statusCode = 413;
        reject(err);
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });

    req.on("end", () => {
      if (settled) return;
      settled = true;
      resolve(Buffer.concat(chunks));
    });

    req.on("error", (err) => {
      if (settled) return;
      settled = true;
      reject(err);
    });
  });
}

async function extractUploadPayload(req, rawBuffer) {
  const contentType = String(req.headers["content-type"] || "").toLowerCase();

  if (contentType.includes("multipart/form-data")) {
    const formData = await new Response(rawBuffer, {
      headers: { "content-type": req.headers["content-type"] },
    }).formData();

    const file = formData.get("file");
    if (!file || typeof file === "string") {
      const err = new Error("Missing PDF file in multipart form field 'file'.");
      err.statusCode = 400;
      throw err;
    }

    const arrayBuffer = await file.arrayBuffer();
    return {
      fileName: file.name || "document.pdf",
      buffer: Buffer.from(arrayBuffer),
    };
  }

  if (contentType.includes("application/json")) {
    let parsed;
    try {
      parsed = JSON.parse(rawBuffer.toString("utf8"));
    } catch {
      const err = new Error("Invalid JSON body.");
      err.statusCode = 400;
      throw err;
    }

    if (!parsed?.fileBase64) {
      const err = new Error("Missing 'fileBase64' in JSON request body.");
      err.statusCode = 400;
      throw err;
    }

    const cleanBase64 = String(parsed.fileBase64).replace(
      /^data:application\/pdf;base64,/i,
      ""
    );
    return {
      fileName: parsed.fileName || "document.pdf",
      buffer: Buffer.from(cleanBase64, "base64"),
    };
  }

  // Raw application/pdf upload
  const fileNameHeader = req.headers["x-file-name"];
  return {
    fileName: fileNameHeader ? decodeURIComponent(String(fileNameHeader)) : "document.pdf",
    buffer: rawBuffer,
  };
}

function sendSse(res, event, data) {
  if (res.writableEnded) return;
  res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
}

export default async function handler(req, res) {
  if (req.method !== "POST") {
    res.setHeader("Allow", ["POST"]);
    return res.status(405).json({ error: `Method ${req.method} Not Allowed` });
  }

  const wantsStream =
    req.query.stream === "true" ||
    String(req.headers.accept || "").includes("text/event-stream");

  try {
    const rawBuffer = await readRawBody(req, MAX_REQUEST_BYTES);
    const { fileName, buffer } = await extractUploadPayload(req, rawBuffer);

    if (wantsStream) {
      res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
      res.setHeader("Cache-Control", "no-cache, no-transform");
      res.setHeader("Connection", "keep-alive");
      res.setHeader("X-Accel-Buffering", "no");
      if (typeof res.flushHeaders === "function") {
        res.flushHeaders();
      }

      try {
        const result = await ingestPdfBuffer({
          buffer,
          fileName,
          onStage: async (stageEvent) => {
            sendSse(res, "stage", stageEvent);
          },
        });
        sendSse(res, "complete", result);
      } catch (err) {
        sendSse(res, "error", {
          error: err?.message || "Failed to ingest PDF.",
          statusCode: err?.statusCode || 500,
        });
      } finally {
        if (!res.writableEnded) {
          res.end();
        }
      }
      return;
    }

    const result = await ingestPdfBuffer({ buffer, fileName });
    return res.status(201).json(result);
  } catch (err) {
    const statusCode = err?.statusCode || 500;
    const message = err?.message || "Failed to upload PDF.";
    if (wantsStream && res.headersSent) {
      sendSse(res, "error", { error: message, statusCode });
      if (!res.writableEnded) res.end();
      return;
    }
    return res.status(statusCode).json({ error: message });
  }
}
