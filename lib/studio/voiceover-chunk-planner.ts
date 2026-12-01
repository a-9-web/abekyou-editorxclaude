import type { GeminiPrebuiltVoice, GeminiVoiceModel } from './gemini-voice-constants';
import { GEMINI_TTS_MAX_PROMPT_CHARACTERS, GEMINI_TTS_SAFE_ESTIMATED_TOKEN_LIMIT } from './voiceover-single-request';
import { splitGeminiTtsText } from './gemini-voice-chunking';
import type { ParsedVoiceoverScript } from './voiceover-script';

export interface VoiceoverCharacterProfile {
  id?: string;
  name: string;
  model: GeminiVoiceModel;
  voice: GeminiPrebuiltVoice;
  style: string;
}

export interface VoiceoverDialogueTurn {
  speaker: string;
  speakerKey: string;
  voice: GeminiPrebuiltVoice;
  model: GeminiVoiceModel;
  text: string;
  style: string;
  sourceLine: number;
}

export interface VoiceoverPlannedSpeaker {
  speaker: string;
  voice: GeminiPrebuiltVoice;
}

export interface VoiceoverPlannedChunk {
  index: number;
  startTurn: number;
  endTurn: number;
  model: GeminiVoiceModel;
  speakers: VoiceoverPlannedSpeaker[];
  turns: VoiceoverDialogueTurn[];
  estimatedTokens: number;
  promptCharacters: number;
}

export interface VoiceoverChunkPlan {
  chunks: VoiceoverPlannedChunk[];
  turnCount: number;
  totalEstimatedTokens: number;
  maxChunkEstimatedTokens: number;
  totalPromptCharacters: number;
}

export class VoiceoverChunkPlanningError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = 'VoiceoverChunkPlanningError';
    this.code = code;
  }
}

const MAX_DIALOGUE_TURN_CHARACTERS = 3_000;

function styleFor(profileStyle: string, direction: string, soft: boolean): string {
  return [
    profileStyle.trim(),
    direction.trim() ? 'Performance direction: ' + direction.trim() : '',
    'Preserve the selected character voice identity, accent, pitch range, and vocal timbre. Change only the requested performance delivery.',
    soft ? 'Use a softer, more intimate register without changing the character voice.' : '',
  ].filter(Boolean).join(' ');
}

function pauseTag(durationMs: number, pauseType: 'silence' | 'breath'): string {
  if (pauseType === 'breath' || durationMs <= 800) return '<short pause>';
  const count = Math.max(1, Math.min(6, Math.round(durationMs / 1_200)));
  return Array.from({ length: count }, () => '<long pause>').join(' ');
}

function buildDialogueTurns(
  parsed: ParsedVoiceoverScript,
  profiles: VoiceoverCharacterProfile[],
  selectedProfileName: string,
): VoiceoverDialogueTurn[] {
  const profileMap = new Map<string, VoiceoverCharacterProfile>();
  for (const profile of profiles) {
    const key = profile.name.trim().toLocaleLowerCase();
    if (!key) throw new VoiceoverChunkPlanningError('INVALID_PROFILE', 'A saved character profile has an empty name.');
    if (profileMap.has(key)) {
      throw new VoiceoverChunkPlanningError('DUPLICATE_PROFILE', 'Saved character names must be unique, ignoring letter case: "' + profile.name + '".');
    }
    profileMap.set(key, profile);
  }

  const selected = profileMap.get(selectedProfileName.trim().toLocaleLowerCase());
  if (!selected) {
    throw new VoiceoverChunkPlanningError(
      'MISSING_DEFAULT_PROFILE',
      'Select a saved character profile before generating. Unmarked narration uses the selected character.',
    );
  }

  const turns: VoiceoverDialogueTurn[] = [];
  let pendingPause = '';
  let pendingTurn: VoiceoverDialogueTurn | null = null;

  const flushTurn = () => {
    if (!pendingTurn) return;
    // Group first, then split only when the actual dialogue turn reaches the
    // provider's per-turn safety budget. Physical source lines are not turns.
    for (const text of splitGeminiTtsText(pendingTurn.text.trim(), MAX_DIALOGUE_TURN_CHARACTERS)) {
      turns.push({ ...pendingTurn, text });
    }
    pendingTurn = null;
  };

  const appendPause = (durationMs: number, pauseType: 'silence' | 'breath') => {
    if (!Number.isFinite(durationMs) || durationMs <= 0) return;
    const tag = pauseTag(durationMs, pauseType);
    // A pause belongs in the current utterance when one is being assembled.
    // Otherwise attach it to the preceding utterance; only leading pauses wait
    // for the first speaker to begin.
    const target = pendingTurn ?? turns[turns.length - 1];
    if (target) target.text = [target.text, tag].filter(Boolean).join(' ');
    else pendingPause = [pendingPause, tag].filter(Boolean).join(' ');
  };

  for (const segment of parsed.segments) {
    if (segment.kind === 'pause') {
      appendPause(segment.durationMs, segment.pauseType);
      continue;
    }
    if (segment.kind === 'directive') {
      if (segment.directive === 'silence' && segment.durationMs) {
        appendPause(segment.durationMs, 'silence');
      }
      continue;
    }

    const speakerName = segment.speakerName?.trim() || selected.name;
    const profile = profileMap.get(speakerName.toLocaleLowerCase());
    if (!profile) {
      throw new VoiceoverChunkPlanningError(
        'MISSING_VOICE_PROFILE',
        'Save a character voice profile named "' + speakerName + '" or correct its [VOICE: ...] marker.',
      );
    }

    const speakerKey = profile.name.trim().toLocaleLowerCase();
    const style = styleFor(profile.style, segment.styleDirection ?? '', segment.delivery === 'soft');
    const segmentText = [pendingPause, segment.text.trim()].filter(Boolean).join(' ');
    pendingPause = '';

    const sameDialogueTurn = pendingTurn !== null &&
      pendingTurn.speakerKey === speakerKey &&
      pendingTurn.voice === profile.voice &&
      pendingTurn.model === profile.model &&
      pendingTurn.style === style;

    if (sameDialogueTurn && pendingTurn) {
      // Newlines and blank paragraphs are formatting, not a reason to reset
      // the model's performance for an uninterrupted character monologue.
      pendingTurn.text = [pendingTurn.text, segmentText].filter(Boolean).join(' ');
      continue;
    }

    flushTurn();
    pendingTurn = {
      speaker: profile.name,
      speakerKey,
      voice: profile.voice,
      model: profile.model,
      text: segmentText,
      style,
      sourceLine: segment.sourceLine,
    };
  }

  flushTurn();
  if (pendingPause && turns.length) {
    const last = turns[turns.length - 1];
    last.text = [last.text, pendingPause].filter(Boolean).join(' ');
  }
  return turns;
}

interface TurnMetrics {
  characters: number;
  ascii: number;
  nonAscii: number;
}

function metricsFor(turn: VoiceoverDialogueTurn): TurnMetrics {
  // Two spaces per turn conservatively cover the text/style separator and
  // the separator added when Gemini turns are joined into one request.
  const text = turn.text + ' ' + turn.style + ' ' + turn.speaker + ' ';
  let ascii = 0;
  let nonAscii = 0;
  for (const character of Array.from(text)) {
    if (character.codePointAt(0)! <= 0x7f) ascii++;
    else nonAscii++;
  }
  return {
    characters: Array.from(turn.text).length + Array.from(turn.style).length + Array.from(turn.speaker).length,
    ascii,
    nonAscii,
  };
}

function estimateTokens(ascii: number, nonAscii: number): number {
  return Math.ceil(ascii / 3 + nonAscii * 1.5);
}

interface RangeMinimum {
  cost: number;
  index: number;
}

/** Segment tree for the lowest remaining request count; ties prefer the longest first chunk. */
class MinimumTree {
  private readonly size: number;
  private readonly costs: number[];
  private readonly indexes: number[];

  constructor(length: number) {
    let size = 1;
    while (size < length) size *= 2;
    this.size = size;
    this.costs = new Array(size * 2).fill(Number.POSITIVE_INFINITY);
    this.indexes = new Array(size * 2).fill(-1);
  }

  set(index: number, cost: number): void {
    let node = index + this.size;
    this.costs[node] = cost;
    this.indexes[node] = index;
    while (node > 1) {
      node = Math.floor(node / 2);
      const left = node * 2;
      const right = left + 1;
      const best = this.better(
        { cost: this.costs[left], index: this.indexes[left] },
        { cost: this.costs[right], index: this.indexes[right] },
      );
      this.costs[node] = best.cost;
      this.indexes[node] = best.index;
    }
  }

  query(start: number, endInclusive: number): RangeMinimum {
    let left = start + this.size;
    let right = endInclusive + this.size;
    let best: RangeMinimum = { cost: Number.POSITIVE_INFINITY, index: -1 };
    while (left <= right) {
      if (left % 2 === 1) {
        best = this.better(best, { cost: this.costs[left], index: this.indexes[left] });
        left++;
      }
      if (right % 2 === 0) {
        best = this.better(best, { cost: this.costs[right], index: this.indexes[right] });
        right--;
      }
      left = Math.floor(left / 2);
      right = Math.floor(right / 2);
    }
    return best;
  }

  private better(a: RangeMinimum, b: RangeMinimum): RangeMinimum {
    if (a.cost !== b.cost) return a.cost < b.cost ? a : b;
    return a.index >= b.index ? a : b;
  }
}

/**
 * Finds the globally minimum number of consecutive Gemini requests.
 *
 * Every candidate interval is valid before it is considered by the optimizer:
 * at most two distinct profiles, one TTS model, <=24,000 prompt characters,
 * and <=7,000 conservatively estimated input tokens. A sliding window finds
 * all valid interval ends; dynamic programming + range minimum chooses the
 * fewest-request partition. Ties prefer a longer earlier chunk.
 */
export function planVoiceoverChunks(
  parsed: ParsedVoiceoverScript,
  profiles: VoiceoverCharacterProfile[],
  selectedProfileName: string,
): VoiceoverChunkPlan {
  const turns = buildDialogueTurns(parsed, profiles, selectedProfileName);
  if (!turns.length) {
    throw new VoiceoverChunkPlanningError('NO_SPEECH', 'Add some spoken narration before generating a voiceover.');
  }

  const count = turns.length;
  const metrics = turns.map(metricsFor);
  const maxEnd = new Array<number>(count);
  const speakerCounts = new Map<string, number>();
  const modelCounts = new Map<GeminiVoiceModel, number>();
  let right = 0;
  let windowCharacters = 0;
  let windowAscii = 0;
  let windowNonAscii = 0;

  const adjustCount = <T,>(map: Map<T, number>, key: T, delta: number) => {
    const next = (map.get(key) ?? 0) + delta;
    if (next <= 0) map.delete(key);
    else map.set(key, next);
  };

  // Valid candidates are built only while the two-speaker, one-model, and
  // per-request size constraints all hold. Invalid intervals are never emitted.
  for (let left = 0; left < count; left++) {
    while (right < count) {
      const turn = turns[right];
      const metric = metrics[right];
      const nextSpeakerCount = speakerCounts.size + (speakerCounts.has(turn.speakerKey) ? 0 : 1);
      const nextModelCount = modelCounts.size + (modelCounts.has(turn.model) ? 0 : 1);
      const nextCharacters = windowCharacters + metric.characters;
      const nextAscii = windowAscii + metric.ascii;
      const nextNonAscii = windowNonAscii + metric.nonAscii;
      if (nextSpeakerCount > 2 || nextModelCount > 1 ||
          nextCharacters > GEMINI_TTS_MAX_PROMPT_CHARACTERS ||
          estimateTokens(nextAscii, nextNonAscii) > GEMINI_TTS_SAFE_ESTIMATED_TOKEN_LIMIT) {
        break;
      }
      adjustCount(speakerCounts, turn.speakerKey, 1);
      adjustCount(modelCounts, turn.model, 1);
      windowCharacters = nextCharacters;
      windowAscii = nextAscii;
      windowNonAscii = nextNonAscii;
      right++;
    }

    if (right === left) {
      throw new VoiceoverChunkPlanningError(
        'UNSPLITTABLE_DIALOGUE_TURN',
        'A dialogue line and its saved voice style exceed Abekyo’s per-request safety budget. Shorten that line or its character style.',
      );
    }
    maxEnd[left] = right;

    const removed = turns[left];
    const removedMetrics = metrics[left];
    adjustCount(speakerCounts, removed.speakerKey, -1);
    adjustCount(modelCounts, removed.model, -1);
    windowCharacters -= removedMetrics.characters;
    windowAscii -= removedMetrics.ascii;
    windowNonAscii -= removedMetrics.nonAscii;
  }

  const nextIndexes = new Array<number>(count).fill(-1);
  const minimumTree = new MinimumTree(count + 1);
  minimumTree.set(count, 0);

  for (let index = count - 1; index >= 0; index--) {
    const best = minimumTree.query(index + 1, maxEnd[index]);
    if (!Number.isFinite(best.cost) || best.index <= index) {
      throw new VoiceoverChunkPlanningError('NO_VALID_PARTITION', 'Abekyo could not partition this script into valid Gemini requests.');
    }
    nextIndexes[index] = best.index;
    minimumTree.set(index, best.cost + 1);
  }

  const prefixCharacters = new Array<number>(count + 1).fill(0);
  const prefixAscii = new Array<number>(count + 1).fill(0);
  const prefixNonAscii = new Array<number>(count + 1).fill(0);
  for (let index = 0; index < count; index++) {
    prefixCharacters[index + 1] = prefixCharacters[index] + metrics[index].characters;
    prefixAscii[index + 1] = prefixAscii[index] + metrics[index].ascii;
    prefixNonAscii[index + 1] = prefixNonAscii[index] + metrics[index].nonAscii;
  }

  const chunks: VoiceoverPlannedChunk[] = [];
  let start = 0;
  while (start < count) {
    const end = nextIndexes[start];
    const chunkTurns = turns.slice(start, end);
    const speakerMap = new Map<string, VoiceoverPlannedSpeaker>();
    for (const turn of chunkTurns) {
      if (!speakerMap.has(turn.speakerKey)) {
        speakerMap.set(turn.speakerKey, { speaker: turn.speaker, voice: turn.voice });
      }
    }
    const speakers = Array.from(speakerMap.values());
    if (speakers.length < 1 || speakers.length > 2 ||
        chunkTurns.some(turn => turn.model !== chunkTurns[0].model)) {
      throw new VoiceoverChunkPlanningError('INVALID_PLAN', 'The optimized chunk plan violated the Gemini speaker or model limit.');
    }
    chunks.push({
      index: chunks.length + 1,
      startTurn: start,
      endTurn: end,
      model: chunkTurns[0].model,
      speakers,
      turns: chunkTurns,
      estimatedTokens: estimateTokens(
        prefixAscii[end] - prefixAscii[start],
        prefixNonAscii[end] - prefixNonAscii[start],
      ),
      promptCharacters: prefixCharacters[end] - prefixCharacters[start],
    });
    start = end;
  }

  return {
    chunks,
    turnCount: count,
    totalEstimatedTokens: chunks.reduce((sum, chunk) => sum + chunk.estimatedTokens, 0),
    maxChunkEstimatedTokens: Math.max(...chunks.map(chunk => chunk.estimatedTokens)),
    totalPromptCharacters: chunks.reduce((sum, chunk) => sum + chunk.promptCharacters, 0),
  };
}
