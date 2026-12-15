/**
 * Clean extracted PDF text so it is safe for PostgreSQL UTF-8 storage and chunking.
 */
export function cleanText(text) {
  if (!text || typeof text !== "string") return "";
  return text
    .replace(/\u0000/g, "")
    .replace(/\r\n/g, "\n")
    .replace(/\r/g, "\n")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .replace(/[ \t]{2,}/g, " ")
    .trim();
}

/**
 * Estimate token count using subword-aware heuristics (~4 chars/token for long words,
 * 1 token per short word/punctuation piece).
 */
export function estimateTokenCount(text) {
  const cleaned = cleanText(text);
  if (!cleaned) return 0;
  const parts = cleaned.match(/\S+/g) || [];
  let count = 0;
  for (const part of parts) {
    count += Math.max(1, Math.ceil(part.length / 4));
  }
  return count;
}

function tokenizePageText(text, pageNumber) {
  const cleaned = cleanText(text);
  if (!cleaned) return [];
  const matches = cleaned.match(/\S+\s*/g) || [];
  return matches.map((segment) => {
    const trimmed = segment.trim();
    const cost = Math.max(1, Math.ceil(trimmed.length / 4));
    return {
      text: segment,
      cost,
      pageNumber,
    };
  });
}

/**
 * Split page-delimited text into ~500-token chunks with 50-token overlap while
 * tracking the starting page number of each chunk.
 */
export function chunkPages(pages, { chunkSize = 500, overlap = 50 } = {}) {
  if (!Array.isArray(pages) || pages.length === 0) {
    return [];
  }

  const safeChunkSize = Math.max(50, Number(chunkSize) || 500);
  const safeOverlap = Math.min(
    Math.max(0, Number(overlap) || 0),
    safeChunkSize - 10
  );

  const tokens = [];
  for (const page of pages) {
    const pageTokens = tokenizePageText(page.text || "", page.pageNumber || 1);
    if (pageTokens.length > 0) {
      tokens.push(...pageTokens);
      // Ensure clean separation at page boundaries
      const last = tokens[tokens.length - 1];
      if (!last.text.endsWith("\n")) {
        last.text = `${last.text.trimEnd()}\n\n`;
      }
    }
  }

  if (tokens.length === 0) {
    return [];
  }

  const chunks = [];
  let startIdx = 0;
  let chunkIndex = 0;

  while (startIdx < tokens.length) {
    let endIdx = startIdx;
    let tokenSum = 0;

    while (endIdx < tokens.length) {
      const nextCost = tokens[endIdx].cost;
      if (endIdx > startIdx && tokenSum + nextCost > safeChunkSize) {
        break;
      }
      tokenSum += nextCost;
      endIdx += 1;
    }

    const slice = tokens.slice(startIdx, endIdx);
    const content = slice
      .map((t) => t.text)
      .join("")
      .trim();

    if (content) {
      chunks.push({
        chunkIndex,
        pageNumber: slice[0].pageNumber,
        content,
        tokenCount: tokenSum,
      });
      chunkIndex += 1;
    }

    if (endIdx >= tokens.length) {
      break;
    }

    // Rewind by `safeOverlap` tokens from endIdx, guaranteeing forward progress
    let overlapSum = 0;
    let nextStart = endIdx;
    while (nextStart > startIdx + 1 && overlapSum < safeOverlap) {
      nextStart -= 1;
      overlapSum += tokens[nextStart].cost;
    }

    if (nextStart <= startIdx) {
      nextStart = endIdx;
    }
    startIdx = nextStart;
  }

  return chunks;
}

/**
 * Convenience wrapper for raw text chunking (backward compatible with starter signature).
 */
export function chunkText(text, chunkSize = 500, overlap = 50) {
  return chunkPages([{ pageNumber: 1, text }], { chunkSize, overlap });
}
