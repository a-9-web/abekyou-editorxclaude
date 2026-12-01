import type { StudioScene } from './plan';
import type { WordTiming } from './word-timings';

export type VoiceEngine = 'gemini' | 'kokoro' | 'edge';
export const KOKORO_VOICES = ['af_heart', 'am_adam', 'am_michael', 'bf_emma'] as const;
export type KokoroVoice = typeof KOKORO_VOICES[number];
export const MAX_PRODUCTION_VOICE_TEXT = 3000;

export interface NarrationResponse {
  url: string;
  durationSeconds?: number;
  words?: WordTiming[];
  wordTimingStatus?: 'aligned' | 'estimated' | 'unavailable';
}

/** Read WAV PCM length from the RIFF chunks, not from a guessed speaking rate. */
export function wavDurationSeconds(buffer: Buffer): number {
  if (buffer.length < 44 || buffer.toString('ascii', 0, 4) !== 'RIFF' ||
      buffer.toString('ascii', 8, 12) !== 'WAVE') throw new Error('Invalid WAV header.');
  const declaredBytes = buffer.readUInt32LE(4) + 8;
  if (declaredBytes > buffer.length || declaredBytes < 44) throw new Error('Truncated WAV stream.');
  let byteRate = 0, dataBytes = -1;
  for (let offset = 12; offset + 8 <= declaredBytes;) {
    const kind = buffer.toString('ascii', offset, offset + 4);
    const length = buffer.readUInt32LE(offset + 4);
    const after = offset + 8 + length;
    if (after > declaredBytes) throw new Error('Malformed WAV chunk.');
    if (kind === 'fmt ' && length >= 16) {
      const codec = buffer.readUInt16LE(offset + 8);
      const channels = buffer.readUInt16LE(offset + 10);
      const sampleRate = buffer.readUInt32LE(offset + 12);
      const bits = buffer.readUInt16LE(offset + 22);
      byteRate = buffer.readUInt32LE(offset + 16);
      if (![1,3].includes(codec) || ![1,2].includes(channels) ||
          sampleRate < 8000 || sampleRate > 192000 || ![8,16,24,32].includes(bits) ||
          byteRate !== sampleRate * channels * bits / 8)
        throw new Error('Unsupported WAV PCM format.');
    }
    if (kind === 'data') dataBytes = length;
    offset = after + (length % 2);
  }
  if (!byteRate || dataBytes <= 0) throw new Error('Missing WAV PCM data.');
  const result = dataBytes / byteRate;
  if (!Number.isFinite(result) || result < 0.05 || result > 600) throw new Error('WAV audio duration is invalid.');
  return result;
}

/** Estimate timings ONLY where a provider did not return acoustic alignment.
 * Do not pretend punctuation-weighted estimates are WordBoundary evidence. */
export function estimatedWordTimings(text: string, duration: number): WordTiming[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (!words.length || !Number.isFinite(duration) || duration <= 0) return [];
  const weights = words.map(word => {
    const letters = word.replace(/[^\p{L}\p{N}]/gu, '').length;
    return Math.max(1, letters * 0.6) + (/[.!?]$/.test(word) ? 2.5 : /[,;:]$/.test(word) ? 1.1 : 0);
  });
  const sum = weights.reduce((a,b) => a+b,0);
  let ms = 0;
  return words.map((word, index) => {
    const startMs = Math.round(ms);
    ms += index === words.length - 1 ? duration * 1000 - ms : (weights[index] / sum) * duration * 1000;
    return { word, startMs, endMs: Math.max(startMs + 1, Math.round(ms)) };
  });
}

export function applyNarrationResult(scene: StudioScene, result: NarrationResponse): StudioScene {
  if (!result.url || !/^\/(?:uploads\/audio|projects\/[a-z0-9-]+\/audio)\/[a-zA-Z0-9_.-]+\.(mp3|wav)$/.test(result.url)) {
    throw new Error('Voice API returned an invalid audio URL.');
  }
  const seconds = result.durationSeconds;
  if (typeof seconds !== 'number' || !Number.isFinite(seconds) || seconds <= 0 || seconds > 300) {
    throw new Error('Voice API returned an invalid audio duration.');
  }
  // A fresh synthesis is a new full-length take, not the old trim/rate.
  // Sync clip duration to the measured waveform; floor at 1s only because
  // Studio/Remotion rejects shorter clips.
  const duration = Math.min(300, Math.max(1, seconds));
  const words = Array.isArray(result.words) && result.words.length ? result.words :
    estimatedWordTimings(scene.narration, seconds);
  return {
    ...scene,
    audioUrl: result.url,
    duration,
    audioStartTime: 0,
    narrationPlaybackRate: 1,
    wordTimings: words,
    wordTimingsAudioUrl: result.url,
    wordTimingSource: result.wordTimingStatus === 'aligned' ? 'aligned' : 'estimated',
  };
}

/** Update a single recorded scene without mutating the surrounding timeline. */
export function applySingleSceneNarration(
  scenes: StudioScene[], index: number, response: NarrationResponse,
): StudioScene[] {
  if (!Number.isInteger(index) || index < 0 || index >= scenes.length) throw new Error('Invalid narration scene.');
  return scenes.map((scene,position) => position===index ? applyNarrationResult(scene,response) : scene);
}

export function voiceRouteForEngine(engine: VoiceEngine) {
  return engine === 'gemini' ? '/api/studio/voice-gemini-production' :
    engine === 'kokoro' ? '/api/studio/voice-kokoro' : '/api/studio/voice';
}
