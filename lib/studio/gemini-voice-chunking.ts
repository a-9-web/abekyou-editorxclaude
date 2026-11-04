/**
 * Chunking remains available for Studio's per-scene requests. The standalone
 * Voiceover page uses the single-request preflight instead of this helper.
 */
export const GEMINI_TTS_REQUEST_CHUNK_CHARS = 6_000;

function findSafeChunkCut(text: string, maxChars: number): number {
  let insideTag = false;
  let lastSafeWhitespace = -1;
  const limit = Math.min(maxChars, text.length - 1);
  for (let index = 0; index <= limit; index++) {
    const char = text[index];
    if (char === '<') insideTag = true;
    else if (char === '>') insideTag = false;
    else if (!insideTag && /\s/.test(char)) lastSafeWhitespace = index;
  }
  if (lastSafeWhitespace > 0) return lastSafeWhitespace;
  if (insideTag) {
    const tagEnd = text.indexOf('>', maxChars + 1);
    if (tagEnd >= 0) {
      const followingWhitespace = /\s/.exec(text.slice(tagEnd + 1));
      return followingWhitespace ? tagEnd + 1 + followingWhitespace.index : tagEnd + 1;
    }
  }
  return maxChars;
}

export function splitGeminiTtsText(
  text: string,
  maxChars = GEMINI_TTS_REQUEST_CHUNK_CHARS,
): string[] {
  if (!Number.isInteger(maxChars) || maxChars < 1) {
    throw new Error('Gemini TTS chunk size must be a positive integer.');
  }
  const chunks: string[] = [];
  let remaining = text.trim();
  while (remaining.length > maxChars) {
    const cut = findSafeChunkCut(remaining, maxChars);
    const chunk = remaining.slice(0, cut).trim();
    if (!chunk) throw new Error('Could not split narration into Gemini TTS requests.');
    chunks.push(chunk);
    remaining = remaining.slice(cut).trim();
  }
  if (remaining) chunks.push(remaining);
  return chunks;
}
