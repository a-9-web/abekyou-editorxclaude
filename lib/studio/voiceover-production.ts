import type { ParsedVoiceoverScript, VoiceoverScriptSegment } from './voiceover-script';
import { MAX_PRODUCTION_VOICE_TEXT } from './production-voice';

export type VoiceoverProductionStep =
  | { kind: 'speech'; text: string; style: string }
  | { kind: 'pause'; durationMs: number };

export type VoiceoverAudioPart =
  | { kind: 'audio'; wav: Buffer }
  | { kind: 'pause'; durationMs: number };

interface PcmWav {
  format: number;
  channels: number;
  sampleRate: number;
  bitsPerSample: number;
  blockAlign: number;
  byteRate: number;
  data: Buffer;
}

function splitSpeech(text: string, maxLength: number): string[] {
  const chunks: string[] = [];
  let remaining = text.trim();
  while (remaining.length > maxLength) {
    let cut = remaining.lastIndexOf(' ', maxLength);
    if (cut < 1) cut = maxLength;
    const chunk = remaining.slice(0, cut).trim();
    if (!chunk) throw new Error('Could not split a narration section into valid Gemini requests.');
    chunks.push(chunk);
    remaining = remaining.slice(cut).trim();
  }
  if (remaining) chunks.push(remaining);
  return chunks;
}

function styleFor(baseStyle: string, direction: string, soft: boolean): string {
  const parts = [
    baseStyle.trim(),
    direction.trim(),
    soft ? 'Use a softer, closer, more introspective delivery for this passage while preserving the character voice.' : '',
  ].filter(Boolean);
  const style = parts.join(' ');
  if (style.length > 400) {
    throw new Error('The combined character and section voice directions exceed Gemini’s 400-character limit. Shorten the permanent voice direction or the [VOICE: ...] instruction.');
  }
  return style;
}

/**
 * Converts parsed script markers into sequential Gemini requests and exact
 * pause events. [VOICE: ...] applies to following speech until the next
 * [VOICE: ...] marker; an empty [VOICE:] resets to the character default.
 */
export function buildVoiceoverProductionPlan(
  parsed: ParsedVoiceoverScript,
  baseStyle: string,
): VoiceoverProductionStep[] {
  const steps: VoiceoverProductionStep[] = [];
  let activeDirection = '';
  let pendingText = '';
  let pendingStyle = '';

  const flushSpeech = () => {
    if (pendingText) steps.push({ kind: 'speech', text: pendingText, style: pendingStyle });
    pendingText = '';
    pendingStyle = '';
  };

  const addPause = (durationMs: number) => {
    if (!Number.isFinite(durationMs) || durationMs <= 0) return;
    flushSpeech();
    const previous = steps[steps.length - 1];
    if (previous?.kind === 'pause') previous.durationMs += durationMs;
    else steps.push({ kind: 'pause', durationMs });
  };

  const addSpeech = (segment: Extract<VoiceoverScriptSegment, { kind: 'speech' }>) => {
    const style = styleFor(baseStyle, activeDirection, segment.delivery === 'soft');
    for (const chunk of splitSpeech(segment.text, MAX_PRODUCTION_VOICE_TEXT)) {
      if (pendingText && pendingStyle === style &&
          pendingText.length + 1 + chunk.length <= MAX_PRODUCTION_VOICE_TEXT) {
        pendingText += ' ' + chunk;
      } else {
        flushSpeech();
        pendingText = chunk;
        pendingStyle = style;
      }
    }
  };

  for (const segment of parsed.segments) {
    if (segment.kind === 'speech') {
      addSpeech(segment);
      continue;
    }
    if (segment.kind === 'pause') {
      addPause(segment.durationMs);
      continue;
    }
    if (segment.directive === 'voice') {
      flushSpeech();
      activeDirection = segment.value.trim();
      continue;
    }
    if (segment.directive === 'silence' && segment.durationMs) {
      addPause(segment.durationMs);
    }
    // SFX, music and unknown bracket notes are intentionally not synthesized.
  }

  flushSpeech();
  return steps;
}

function parsePcmWav(wav: Buffer): PcmWav {
  if (wav.length < 44 || wav.toString('ascii', 0, 4) !== 'RIFF' ||
      wav.toString('ascii', 8, 12) !== 'WAVE') {
    throw new Error('Gemini returned an invalid WAV file.');
  }
  const declaredEnd = wav.readUInt32LE(4) + 8;
  if (declaredEnd > wav.length || declaredEnd < 44) {
    throw new Error('Gemini returned a truncated WAV file.');
  }

  let format = 0;
  let channels = 0;
  let sampleRate = 0;
  let byteRate = 0;
  let blockAlign = 0;
  let bitsPerSample = 0;
  let data: Buffer | null = null;

  for (let offset = 12; offset + 8 <= declaredEnd;) {
    const kind = wav.toString('ascii', offset, offset + 4);
    const length = wav.readUInt32LE(offset + 4);
    const start = offset + 8;
    const end = start + length;
    if (end > declaredEnd) throw new Error('Gemini returned a malformed WAV chunk.');

    if (kind === 'fmt ' && length >= 16) {
      format = wav.readUInt16LE(start);
      channels = wav.readUInt16LE(start + 2);
      sampleRate = wav.readUInt32LE(start + 4);
      byteRate = wav.readUInt32LE(start + 8);
      blockAlign = wav.readUInt16LE(start + 12);
      bitsPerSample = wav.readUInt16LE(start + 14);
    } else if (kind === 'data' && data === null) {
      data = wav.subarray(start, end);
    }
    offset = end + (length % 2);
  }

  const supportedBits = [8, 16, 24, 32].includes(bitsPerSample);
  const supportedFormat = format === 1 || (format === 3 && bitsPerSample === 32);
  if (!supportedFormat || !supportedBits || ![1, 2].includes(channels) ||
      sampleRate < 8000 || sampleRate > 192000 ||
      blockAlign !== channels * bitsPerSample / 8 ||
      byteRate !== sampleRate * blockAlign || !data?.length ||
      data.length % blockAlign !== 0) {
    throw new Error('Gemini returned an unsupported WAV format. Expected mono/stereo PCM audio.');
  }

  return { format, channels, sampleRate, bitsPerSample, blockAlign, byteRate, data };
}

/** Joins generated PCM WAV segments and inserts exact digital silence between them. */
export function assembleVoiceoverWav(parts: VoiceoverAudioPart[]): {
  wav: Buffer;
  durationSeconds: number;
} {
  const decoded = parts.map(part => part.kind === 'audio'
    ? { kind: 'audio' as const, pcm: parsePcmWav(part.wav) }
    : { kind: 'pause' as const, durationMs: part.durationMs });

  const firstAudio = decoded.find(part => part.kind === 'audio');
  if (!firstAudio || firstAudio.kind !== 'audio') {
    throw new Error('The script does not contain any generated speech audio.');
  }
  const reference = firstAudio.pcm;
  let dataLength = 0;

  for (const part of decoded) {
    if (part.kind === 'audio') {
      const current = part.pcm;
      if (current.format !== reference.format || current.channels !== reference.channels ||
          current.sampleRate !== reference.sampleRate || current.bitsPerSample !== reference.bitsPerSample) {
        throw new Error('Gemini returned WAV segments with mismatched audio formats.');
      }
      dataLength += current.data.length;
    } else {
      if (!Number.isFinite(part.durationMs) || part.durationMs < 0 || part.durationMs > 120_000) {
        throw new Error('A voiceover pause duration is invalid.');
      }
      dataLength += Math.round(part.durationMs * reference.sampleRate / 1000) * reference.blockAlign;
    }
    if (dataLength > 150_000_000 || dataLength > 0xffffffff - 36) {
      throw new Error('The generated voiceover is too large to assemble safely.');
    }
  }

  const wav = Buffer.alloc(44 + dataLength);
  wav.write('RIFF', 0, 'ascii');
  wav.writeUInt32LE(wav.length - 8, 4);
  wav.write('WAVE', 8, 'ascii');
  wav.write('fmt ', 12, 'ascii');
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(reference.format, 20);
  wav.writeUInt16LE(reference.channels, 22);
  wav.writeUInt32LE(reference.sampleRate, 24);
  wav.writeUInt32LE(reference.byteRate, 28);
  wav.writeUInt16LE(reference.blockAlign, 32);
  wav.writeUInt16LE(reference.bitsPerSample, 34);
  wav.write('data', 36, 'ascii');
  wav.writeUInt32LE(dataLength, 40);

  let outputOffset = 44;
  for (const part of decoded) {
    if (part.kind === 'audio') {
      part.pcm.data.copy(wav, outputOffset);
      outputOffset += part.pcm.data.length;
    } else {
      const frames = Math.round(part.durationMs * reference.sampleRate / 1000);
      const silenceBytes = frames * reference.blockAlign;
      wav.fill(reference.format === 1 && reference.bitsPerSample === 8 ? 128 : 0,
        outputOffset, outputOffset + silenceBytes);
      outputOffset += silenceBytes;
    }
  }

  return { wav, durationSeconds: dataLength / reference.byteRate };
}
