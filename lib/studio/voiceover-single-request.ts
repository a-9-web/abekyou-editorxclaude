import type {
  ParsedVoiceoverScript,
  VoiceoverScriptSegment,
} from './voiceover-script';

export interface GeminiTtsPart {
  text: string;
  style?: string;
}

/**
 * Conservative Abekyo-only preflight threshold. This is not a published
 * Gemini 3.8 TTS token limit and is deliberately labelled as an estimate.
 */
export const GEMINI_TTS_SAFE_ESTIMATED_TOKEN_LIMIT = 7_000;
export const GEMINI_TTS_MAX_PROMPT_CHARACTERS = 24_000;

function styleFor(baseStyle: string, direction: string, soft: boolean): string {
  return [
    baseStyle.trim(),
    direction.trim(),
    soft ? 'Softer and more intimate delivery; preserve the same character voice.' : '',
  ].filter(Boolean).join(' ');
}

function pauseTag(durationMs: number, pauseType: 'silence' | 'breath'): string {
  if (pauseType === 'breath' || durationMs <= 800) return '<short pause>';
  const count = Math.max(1, Math.min(6, Math.round(durationMs / 1_200)));
  return Array.from({ length: count }, () => '<long pause>').join(' ');
}

/**
 * Converts one complete script to multiple ordered transcript parts for ONE
 * Interactions request. Each part can carry its own sustained delivery style;
 * pause markers become Gemini inline tags and do not create extra API requests.
 */
export function buildGeminiSingleRequestParts(
  parsed: ParsedVoiceoverScript,
  baseStyle: string,
): GeminiTtsPart[] {
  const parts: GeminiTtsPart[] = [];
  let pendingText = '';
  let pendingStyle = '';
  let leadingPause = '';

  const flush = () => {
    const text = pendingText.trim();
    if (text) parts.push({ text, ...(pendingStyle ? { style: pendingStyle } : {}) });
    pendingText = '';
    pendingStyle = '';
  };

  const appendPause = (durationMs: number, pauseType: 'silence' | 'breath') => {
    const tag = pauseTag(durationMs, pauseType);
    if (pendingText) pendingText += ' ' + tag;
    else leadingPause = [leadingPause, tag].filter(Boolean).join(' ');
  };

  const appendSpeech = (segment: Extract<VoiceoverScriptSegment, { kind: 'speech' }>) => {
    const style = styleFor(baseStyle, segment.styleDirection ?? '', segment.delivery === 'soft');
    if (pendingText && pendingStyle !== style) flush();
    if (!pendingText) {
      pendingStyle = style;
      pendingText = leadingPause;
      leadingPause = '';
    }
    pendingText = [pendingText, segment.text.trim()].filter(Boolean).join(' ');
  };

  for (const segment of parsed.segments) {
    if (segment.kind === 'speech') {
      appendSpeech(segment);
      continue;
    }
    if (segment.kind === 'pause') {
      appendPause(segment.durationMs, segment.pauseType);
      continue;
    }
    if (segment.directive === 'silence' && segment.durationMs) {
      appendPause(segment.durationMs, 'silence');
    }
    // [VOICE:] and [STYLE:] are already captured in each speech segment's
    // voiceDirection. SFX, music and unknown bracket notes are not spoken.
  }

  flush();
  return parts;
}

/**
 * Conservative estimate for preflight only. ASCII text is estimated at one
 * token per three characters; non-ASCII code points use a higher 1.5-token
 * factor. The server never calls Google just to count tokens.
 */
export function estimateGeminiTtsTokens(parts: GeminiTtsPart[]): number {
  const text = parts.map(part => [part.text, part.style ?? ''].join(' ')).join(' ');
  let ascii = 0;
  let nonAscii = 0;
  for (const character of Array.from(text)) {
    if (character.codePointAt(0)! <= 0x7f) ascii++;
    else nonAscii++;
  }
  return Math.ceil(ascii / 3 + nonAscii * 1.5);
}

export interface GeminiTtsPreflight {
  parts: GeminiTtsPart[];
  estimatedTokens: number;
  promptCharacters: number;
  wordCount: number;
  requestCount: 1;
  withinSafeLimit: boolean;
  reason?: string;
}

export function preflightGeminiVoiceover(
  parsed: ParsedVoiceoverScript,
  baseStyle: string,
): GeminiTtsPreflight {
  const parts = buildGeminiSingleRequestParts(parsed, baseStyle);
  const promptCharacters = parts.reduce(
    (total, part) => total + Array.from(part.text).length + Array.from(part.style ?? '').length,
    0,
  );
  const estimatedTokens = estimateGeminiTtsTokens(parts);
  const withinSafeLimit =
    parts.length > 0 &&
    promptCharacters <= GEMINI_TTS_MAX_PROMPT_CHARACTERS &&
    estimatedTokens <= GEMINI_TTS_SAFE_ESTIMATED_TOKEN_LIMIT;
  const reason = parts.length === 0
    ? 'Add spoken narration before generating.'
    : promptCharacters > GEMINI_TTS_MAX_PROMPT_CHARACTERS
      ? 'This script is too large for Abekyo’s single-request safety limit.'
      : estimatedTokens > GEMINI_TTS_SAFE_ESTIMATED_TOKEN_LIMIT
        ? 'The estimated input is above Abekyo’s conservative one-request safety budget. Shorten the script to keep it in one request.'
        : undefined;
  return {
    parts,
    estimatedTokens,
    promptCharacters,
    wordCount: parsed.wordCount,
    requestCount: 1,
    withinSafeLimit,
    ...(reason ? { reason } : {}),
  };
}
