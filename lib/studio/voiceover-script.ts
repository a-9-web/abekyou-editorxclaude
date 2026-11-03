/**
 * Parses a voiceover script into ordered speech, direction, and pause events.
 *
 * Anything inside square brackets is treated as a non-spoken direction.
 * Pauses are timeline events; they are not sent to Gemini as spoken text.
 */
export const MAX_VOICEOVER_SCRIPT_LENGTH = 50_000;

export type VoiceoverDirectiveKind = 'sfx' | 'music' | 'silence' | 'voice' | 'unknown';

interface SourceRange {
  sourceStart: number;
  sourceEnd: number;
  sourceLine: number;
}

export interface VoiceoverSpeechSegment extends SourceRange {
  kind: 'speech';
  text: string;
  delivery: 'default' | 'soft';
  /** Active [VOICE: ...] direction inherited from the script, when present. */
  voiceDirection?: string;
}

export interface VoiceoverPauseSegment extends SourceRange {
  kind: 'pause';
  pauseType: 'silence' | 'breath';
  durationMs: number;
}

export interface VoiceoverDirectiveSegment extends SourceRange {
  kind: 'directive';
  directive: VoiceoverDirectiveKind;
  value: string;
  raw: string;
  durationMs?: number;
}

export type VoiceoverScriptSegment =
  | VoiceoverSpeechSegment
  | VoiceoverPauseSegment
  | VoiceoverDirectiveSegment;

export interface ParsedVoiceoverScript {
  segments: VoiceoverScriptSegment[];
  spokenText: string;
  wordCount: number;
}

function sourceLineAt(source: string, offset: number): number {
  let line = 1;
  for (let i = 0; i < offset; i++) {
    if (source.charCodeAt(i) === 10) line++;
  }
  return line;
}

function parseDurationMs(value: string): number | undefined {
  const match = /(?:^|\s)(\d+(?:\.\d+)?)\s*(ms|milliseconds?|s|secs?|seconds?)\b/i.exec(value);
  if (!match) return undefined;
  const amount = Number(match[1]);
  if (!Number.isFinite(amount) || amount <= 0) return undefined;
  const milliseconds = match[2].toLowerCase().startsWith('m') ? amount : amount * 1000;
  return milliseconds <= 120_000 ? Math.round(milliseconds) : undefined;
}

function parseDirective(raw: string, source: string, sourceStart: number, sourceEnd: number): VoiceoverDirectiveSegment {
  const trimmed = raw.trim();
  const match = /^([a-z][a-z0-9_-]*)\s*:\s*([\s\S]*)$/i.exec(trimmed);
  const label = match?.[1]?.toLowerCase();
  const value = match ? match[2].trim() : trimmed;
  const known: VoiceoverDirectiveKind[] = ['sfx', 'music', 'silence', 'voice'];
  const directive: VoiceoverDirectiveKind = label && known.includes(label as VoiceoverDirectiveKind)
    ? label as VoiceoverDirectiveKind
    : 'unknown';
  const durationMs = directive === 'silence' ? parseDurationMs(value) : undefined;
  return {
    kind: 'directive',
    directive,
    value,
    raw,
    sourceStart,
    sourceEnd,
    sourceLine: sourceLineAt(source, sourceStart),
    ...(durationMs === undefined ? {} : { durationMs }),
  };
}

/**
 * Supported inline syntax:
 * - [SFX: ...], [MUSIC: ...], [SILENCE: ...], [VOICE: ...] (never spoken)
 * - --- (1.2 seconds of silence)
 * - ... (0.6 seconds of breath/hesitation)
 * - *italic* or _italic_ (softer delivery)
 */
export function parseVoiceoverScript(source: string): ParsedVoiceoverScript {
  if (typeof source !== 'string') throw new TypeError('Voiceover script must be a string.');
  if (source.length > MAX_VOICEOVER_SCRIPT_LENGTH) {
    throw new Error('Voiceover script is too long (50,000 characters max).');
  }

  const segments: VoiceoverScriptSegment[] = [];
  const tokenPattern = /\[([^\]\r\n]*)\]|---|\.\.\.|(?<!\*)\*([^*\r\n]+)\*(?!\*)|(?<![A-Za-z0-9])_([^_\r\n]+)_(?![A-Za-z0-9])/g;
  let cursor = 0;
  let activeVoiceDirection = '';

  const addSpeech = (text: string, start: number, end: number, delivery: 'default' | 'soft') => {
    // Keep physical source lines separate so the parsed timeline can show the
    // effective delivery direction for each line.
    for (const lineMatch of text.matchAll(/[^\\r\\n]+/g)) {
      const line = lineMatch[0];
      const leading = line.length - line.trimStart().length;
      const clean = line.trim();
      if (!clean) continue;
      const sourceStart = start + (lineMatch.index ?? 0) + leading;
      const sourceEnd = sourceStart + clean.length;
      segments.push({
        kind: 'speech',
        text: clean,
        delivery,
        ...(activeVoiceDirection ? { voiceDirection: activeVoiceDirection } : {}),
        sourceStart,
        sourceEnd: Math.min(end, sourceEnd),
        sourceLine: sourceLineAt(source, sourceStart),
      });
    }
  };

  for (const match of source.matchAll(tokenPattern)) {
    const index = match.index ?? 0;
    if (index < cursor) continue;
    addSpeech(source.slice(cursor, index), cursor, index, 'default');

    const token = match[0];
    const end = index + token.length;
    if (token.startsWith('[')) {
      const directive = parseDirective(match[1] ?? '', source, index, end);
      segments.push(directive);
      if (directive.directive === 'voice') activeVoiceDirection = directive.value.trim();
    } else if (token === '---') {
      segments.push({
        kind: 'pause',
        pauseType: 'silence',
        durationMs: 1200,
        sourceStart: index,
        sourceEnd: end,
        sourceLine: sourceLineAt(source, index),
      });
    } else if (token === '...') {
      segments.push({
        kind: 'pause',
        pauseType: 'breath',
        durationMs: 600,
        sourceStart: index,
        sourceEnd: end,
        sourceLine: sourceLineAt(source, index),
      });
    } else {
      const italicText = match[2] ?? match[3] ?? '';
      const markerLength = 1;
      addSpeech(italicText, index + markerLength, end - markerLength, 'soft');
    }
    cursor = end;
  }

  addSpeech(source.slice(cursor), cursor, source.length, 'default');

  const spokenSegments = segments.filter(
    (segment): segment is VoiceoverSpeechSegment => segment.kind === 'speech',
  );
  const spokenText = spokenSegments.map(segment => segment.text).join(' ').replace(/\s+/g, ' ').trim();
  const wordCount = spokenSegments.reduce(
    (total, segment) => total + segment.text.split(/\s+/).filter(Boolean).length,
    0,
  );

  return { segments, spokenText, wordCount };
}
