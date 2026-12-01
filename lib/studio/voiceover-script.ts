/**
 * Parses a voiceover script into ordered speech, direction, and pause events.
 *
 * Square-bracket blocks are Abekyo directives and are removed from the transcript.
 * Gemini-native angle-bracket vocal tags stay inline in speech text so the model can
 * generate momentary vocal events. Scripted pauses are assembled separately.
 */
export type VoiceoverDirectiveKind = 'sfx' | 'music' | 'silence' | 'voice' | 'style' | 'unknown';

/** Gemini 3.8 TTS inline vocal and pause tags supported by the current prompting guide. */
export const GEMINI_INLINE_VOCAL_TAGS = [
  'argh', 'breath', 'heavy breath', 'exhales', 'cackle', 'cheer', 'chuckle',
  'chuckles', 'cough', 'cry', 'gasp', 'giggle', 'groan', 'growl', 'grunt',
  'grr', 'hiss', 'laugh', 'laughter', 'moan', 'pant', 'pff', 'phew', 'scream',
  'shout', 'shriek', 'sigh', 'sighs', 'sneeze', 'snicker', 'snort', 'sob',
  'throat-clearing', 'tsk', 'whimper', 'whispers', 'whispering', 'yawn',
  'short pause', 'long pause',
] as const;

const GEMINI_INLINE_VOCAL_TAG_REGEX =
  /<(?:argh|breath|heavy breath|exhales|cackle|cheer|chuckle|chuckles|cough|cry|gasp|giggle|groan|growl|grunt|grr|hiss|laugh|laughter|moan|pant|pff|phew|scream|shout|shriek|sigh|sighs|sneeze|snicker|snort|sob|throat-clearing|tsk|whimper|whispers|whispering|yawn|short pause|long pause)>/gi;

interface SourceRange {
  sourceStart: number;
  sourceEnd: number;
  sourceLine: number;
}

export interface VoiceoverSpeechSegment extends SourceRange {
  kind: 'speech';
  text: string;
  delivery: 'default' | 'soft';
  /** Active saved character named by [VOICE: ...], inherited until the next voice marker. */
  speakerName?: string;
  /** Active delivery override from [STYLE: ...], inherited until replaced or the next character. */
  styleDirection?: string;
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

function createSourceLineLookup(source: string): (offset: number) => number {
  let cursor = 0;
  let line = 1;
  return (offset: number) => {
    while (cursor < offset) {
      if (source.charCodeAt(cursor) === 10) line++;
      cursor++;
    }
    return line;
  };
}

function parseDurationMs(value: string): number | undefined {
  const match = /(?:^|\s)(\d+(?:\.\d+)?)\s*(ms|milliseconds?|s|secs?|seconds?)\b/i.exec(value);
  if (!match) return undefined;
  const amount = Number(match[1]);
  if (!Number.isFinite(amount) || amount <= 0) return undefined;
  const milliseconds = match[2].toLowerCase().startsWith('m') ? amount : amount * 1000;
  return milliseconds <= 120_000 ? Math.round(milliseconds) : undefined;
}

function parseDirective(
  raw: string,
  sourceStart: number,
  sourceEnd: number,
  lineAt: (offset: number) => number,
): VoiceoverDirectiveSegment {
  const trimmed = raw.trim();
  const match = /^([a-z][a-z0-9_-]*)\s*:\s*([\s\S]*)$/i.exec(trimmed);
  const label = match?.[1]?.toLowerCase();
  // VOICE selects a saved character; STYLE controls only that character's delivery.
  const value = match ? match[2].trim() : trimmed;
  const known: VoiceoverDirectiveKind[] = ['sfx', 'music', 'silence', 'voice', 'style'];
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
    sourceLine: lineAt(sourceStart),
    ...(durationMs === undefined ? {} : { durationMs }),
  };
}

/**
 * Supported inline syntax:
 * - [SFX: ...], [MUSIC: ...], [SILENCE: ...], [VOICE: saved character name], [STYLE: delivery] (never spoken)
 * - Gemini inline vocal tags such as <gasp>, <sigh>, <pant>, <throat-clearing> (kept in transcript)
 * - --- (1.2 seconds of silence)
 * - ... (0.6 seconds of breath/hesitation)
 * - *italic* or _italic_ (softer delivery)
 */
export function parseVoiceoverScript(source: string): ParsedVoiceoverScript {
  if (typeof source !== 'string') throw new TypeError('Voiceover script must be a string.');
  const segments: VoiceoverScriptSegment[] = [];
  const lineAt = createSourceLineLookup(source);
  const tokenPattern = /\[([^\]\r\n]*)\]|---|\.\.\.|(?<!\*)\*([^*\r\n]+)\*(?!\*)|(?<![A-Za-z0-9])_([^_\r\n]+)_(?![A-Za-z0-9])/g;
  let cursor = 0;
  let activeSpeakerName = '';
  let activeStyleDirection = '';

  const addSpeech = (text: string, start: number, end: number, delivery: 'default' | 'soft') => {
    // Keep physical source lines separate so the parsed timeline can show the
    // effective delivery direction for each line.
    for (const lineMatch of text.matchAll(/[^\r\n]+/g)) {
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
        ...(activeSpeakerName ? { speakerName: activeSpeakerName } : {}),
        ...(activeStyleDirection ? { styleDirection: activeStyleDirection } : {}),
        sourceStart,
        sourceEnd: Math.min(end, sourceEnd),
        sourceLine: lineAt(sourceStart),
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
      const directive = parseDirective(match[1] ?? '', index, end, lineAt);
      segments.push(directive);
      if (directive.directive === 'voice') {
        activeSpeakerName = directive.value.trim();
        // Character-specific delivery overrides must not leak into the next speaker.
        activeStyleDirection = '';
      } else if (directive.directive === 'style') {
        activeStyleDirection = directive.value.trim();
      }
    } else if (token === '---') {
      segments.push({
        kind: 'pause',
        pauseType: 'silence',
        durationMs: 1200,
        sourceStart: index,
        sourceEnd: end,
        sourceLine: lineAt(index),
      });
    } else if (token === '...') {
      segments.push({
        kind: 'pause',
        pauseType: 'breath',
        durationMs: 600,
        sourceStart: index,
        sourceEnd: end,
        sourceLine: lineAt(index),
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
  // Inline vocal tags are sent to Gemini but are not lexical narration words.
  const wordCount = spokenSegments.reduce(
    (total, segment) => total + segment.text
      .replace(GEMINI_INLINE_VOCAL_TAG_REGEX, ' ')
      .split(/\s+/)
      .filter(Boolean).length,
    0,
  );

  return { segments, spokenText, wordCount };
}

/** Return distinct explicit [VOICE: ...] character names in first-use order. */
export function getVoiceoverSpeakerNames(parsed: ParsedVoiceoverScript): string[] {
  const names = new Map<string, string>();
  for (const segment of parsed.segments) {
    if (segment.kind !== 'speech' || !segment.speakerName?.trim()) continue;
    const name = segment.speakerName.trim();
    const normalized = name.toLowerCase();
    if (!names.has(normalized)) names.set(normalized, name);
  }
  return Array.from(names.values());
}

/** Character profile matching is case-insensitive and ignores surrounding spaces. */
export function findMissingVoiceProfiles(
  parsed: ParsedVoiceoverScript,
  savedProfileNames: string[],
): string[] {
  const saved = new Set(savedProfileNames.map(name => name.trim().toLowerCase()).filter(Boolean));
  return getVoiceoverSpeakerNames(parsed).filter(name => !saved.has(name.trim().toLowerCase()));
}
