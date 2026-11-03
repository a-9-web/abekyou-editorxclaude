import {
  GEMINI_VOICE_MODELS,
  type GeminiVoiceModel,
} from './gemini-voice-constants';

export {
  GEMINI_VOICE_MODELS,
  GEMINI_PREBUILT_VOICES,
  type GeminiVoiceModel,
  type GeminiPrebuiltVoice,
} from './gemini-voice-constants';

/**
 * Internal batching target, not a product input limit. Gemini 3.8 TTS has a
 * 32k-token context window; since this app does not token-count transcripts,
 * it uses a conservative character target and splits longer narration at
 * word boundaries instead of rejecting the user's full script.
 */
export const GEMINI_TTS_REQUEST_CHUNK_CHARS = 6_000;

/**
 * Find a whitespace boundary without cutting through an angle-bracket inline tag.
 * A tag may make a chunk slightly exceed maxChars when the tag itself crosses the
 * target boundary; preserving the complete control token is safer than splitting it.
 */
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
      return followingWhitespace
        ? tagEnd + 1 + followingWhitespace.index
        : tagEnd + 1;
    }
  }

  return maxChars;
}

/** Split long transcripts before they reach the model's input-token ceiling. */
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

export function speechRequest(model: GeminiVoiceModel, text: string, style: string, voice: string) {
  return {
    model,
    input: [{
      type: 'user_input',
      content: [{
        type: 'text', text,
        annotations: [{ type: 'speech_metadata', style }],
      }],
    }],
    response_format: { type: 'audio' },
    generation_config: { speech_config: [{ voice }] },
  };
}

/** Gemini Interactions REST audio lives in steps[].content[].data. */
export function extractGeminiWav(body: unknown): Buffer | null {
  if (!body || typeof body !== 'object' || !('steps' in body) ||
      !Array.isArray(body.steps)) return null;
  for (const step of [...body.steps].reverse()) {
    if (!step || typeof step !== 'object' || step.type !== 'model_output' ||
        !Array.isArray(step.content)) continue;
    for (const chunk of [...step.content].reverse()) {
      if (!chunk || typeof chunk !== 'object' || chunk.type !== 'audio' ||
          typeof chunk.data !== 'string' || chunk.data.length > 28_000_000 ||
          !/^[a-zA-Z0-9+/=]+$/.test(chunk.data)) continue;
      const bytes = Buffer.from(chunk.data, 'base64');
      if (bytes.length >= 44 && bytes.length <= 20_000_000 &&
          bytes.subarray(0,4).toString('ascii') === 'RIFF' &&
          bytes.subarray(8,12).toString('ascii') === 'WAVE') return bytes;
    }
  }
  return null;
}
