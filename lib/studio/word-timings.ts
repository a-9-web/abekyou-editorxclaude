/**
 * Timestamps emitted by Edge TTS are relative to the generated audio file,
 * never global project time. The CLI writes SRT using WordBoundary events.
 */
export interface WordTiming {
  word: string;
  startMs: number;
  endMs: number;
}

function parseClock(clock: string): number | null {
  // Edge subtitles use SRT HH:MM:SS,mmm. Accept WebVTT punctuation too.
  const match = /^(\d{2,}):([0-5]\d):([0-5]\d)[,.](\d{3})$/.exec(clock.trim());
  if (!match) return null;
  const h = Number(match[1]), m = Number(match[2]), s = Number(match[3]), ms = Number(match[4]);
  const total = ((h * 60 + m) * 60 + s) * 1000 + ms;
  return Number.isSafeInteger(total) && total <= 3_600_000 ? total : null;
}

/**
 * Parse one-cue-per-word SRT emitted by edge_tts --words-in-cue 1.
 * Fail CLOSED for partial/malformed timelines so we can use estimated captions
 * rather than pretending incorrect timestamps are exact.
 */
export function parseEdgeWordSubtitles(text: string): WordTiming[] {
  const blocks = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').trim().split(/\n\s*\n/);
  if (!text.trim() || text.length > 250_000 || blocks.length > 5000) return [];
  const words: WordTiming[] = [];
  for (let index = 0; index < blocks.length; index++) {
    const lines = blocks[index].trim().split('\n').map(line => line.trim()).filter(Boolean);
    if (index === 0 && lines[0] === 'WEBVTT') { if (lines.length === 1) continue; lines.shift(); }
    if (lines.length >= 3 && /^\d+$/.test(lines[0])) lines.shift();
    if (lines.length !== 2) return [];
    const times = /^(\d{2,}:\d{2}:\d{2}[,.]\d{3})\s+-->\s+(\d{2,}:\d{2}:\d{2}[,.]\d{3})(?:\s+.*)?$/.exec(lines[0]);
    if (!times) return [];
    const startMs = parseClock(times[1]), endMs = parseClock(times[2]);
    if (startMs === null || endMs === null || endMs <= startMs ||
        (words.length && startMs < words[words.length - 1].endMs - 50)) return [];
    const word = lines[1].trim();
    // Grouped cues are not word-accurate. Reject instead of fabricating word times.
    if (!word || /\s/.test(word) || word.length > 180 || /[<>]/.test(word)) return [];
    words.push({ word, startMs, endMs });
  }
  return words;
}

/** Guard against stale/corrupt metadata. Text mismatch (e.g. spoken digit
 * expansion) deliberately falls back instead of highlighting wrong words. */
export function validateWordTimings(
  raw: unknown,
  narration: string,
  sceneDurationSeconds: number,
): raw is WordTiming[] {
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > 5000 ||
      !Number.isFinite(sceneDurationSeconds) || sceneDurationSeconds <= 0) return false;
  const expected = narration.trim().split(/\s+/).filter(Boolean);
  if (raw.length !== expected.length) return false;
  const simplify = (value: string) => value.normalize('NFKC').replace(/[^\p{L}\p{N}]/gu, '').toLowerCase();
  let previousEnd = 0;
  const maxMs = sceneDurationSeconds * 1000 + 150;
  for (let i = 0; i < raw.length; i++) {
    const item: unknown = raw[i];
    if (!item || typeof item !== 'object' || Array.isArray(item)) return false;
    const record = item as Record<string, unknown>;
    if (typeof record.word !== 'string' || !record.word ||
        simplify(record.word) !== simplify(expected[i]) ||
        typeof record.startMs !== 'number' || !Number.isFinite(record.startMs) ||
        typeof record.endMs !== 'number' || !Number.isFinite(record.endMs) ||
        record.startMs < 0 || record.endMs <= record.startMs ||
        record.endMs > maxMs || (i > 0 && record.startMs < previousEnd - 50)) return false;
    previousEnd = record.endMs;
  }
  return true;
}

/** Extract the active word using the exact video frame clock. */
export function activeWordAtFrame(
  words: ReadonlyArray<WordTiming>,
  frame: number,
  fps: number,
  offsetSeconds = 0,
): number {
  if (!Number.isFinite(frame) || !Number.isFinite(fps) || fps <= 0) return -1;
  const ms = frame / fps * 1000 - offsetSeconds * 1000;
  return words.findIndex(word => ms >= word.startMs && ms < word.endMs);
}
