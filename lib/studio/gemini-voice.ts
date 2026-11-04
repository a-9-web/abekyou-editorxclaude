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
export { splitGeminiTtsText, GEMINI_TTS_REQUEST_CHUNK_CHARS } from './gemini-voice-chunking';
import { splitGeminiTtsText, GEMINI_TTS_REQUEST_CHUNK_CHARS } from './gemini-voice-chunking';
import type { GeminiTtsPart } from './voiceover-single-request';
export type { GeminiTtsPart } from './voiceover-single-request';

export function speechRequest(
  model: GeminiVoiceModel,
  text: string,
  style: string,
  voice: string,
) {
  return speechRequestFromParts(model, [{ text, style }], voice);
}

/**
 * Gemini 3.8 TTS Interactions request. Multiple ordered text blocks with
 * speech_metadata annotations are separate delivery turns inside ONE call.
 */
export function speechRequestFromParts(
  model: GeminiVoiceModel,
  parts: GeminiTtsPart[],
  voice: string,
) {
  if (!GEMINI_VOICE_MODELS.includes(model)) throw new Error('Unsupported Gemini TTS model.');
  if (!parts.length) throw new Error('Gemini TTS requires at least one transcript part.');
  return {
    model,
    input: [{
      type: 'user_input',
      content: parts.map(part => ({
        type: 'text',
        text: part.text,
        ...(part.style ? { annotations: [{ type: 'speech_metadata', style: part.style }] } : {}),
      })),
    }],
    response_format: { type: 'audio' },
    generation_config: { speech_config: [{ voice }] },
  };
}

/**
 * Interactions REST can return one or more audio blocks in model_output steps.
 * Keep their original order so multi-turn narration is not truncated to the last
 * block exposed by the SDK's convenience output_audio property.
 */
export function extractGeminiWavs(body: unknown): Buffer[] {
  if (!body || typeof body !== 'object' || !('steps' in body) ||
      !Array.isArray(body.steps)) return [];
  const result: Buffer[] = [];
  let totalBytes = 0;
  for (const step of body.steps) {
    if (!step || typeof step !== 'object' || step.type !== 'model_output' ||
        !Array.isArray(step.content)) continue;
    for (const chunk of step.content) {
      if (!chunk || typeof chunk !== 'object' || chunk.type !== 'audio' ||
          typeof chunk.data !== 'string' || chunk.data.length > 56_000_000 ||
          !/^[a-zA-Z0-9+/=]+$/.test(chunk.data)) continue;
      const bytes = Buffer.from(chunk.data, 'base64');
      if (bytes.length < 44 || bytes.length > 40_000_000 ||
          bytes.subarray(0, 4).toString('ascii') !== 'RIFF' ||
          bytes.subarray(8, 12).toString('ascii') !== 'WAVE') continue;
      totalBytes += bytes.length;
      if (totalBytes > 80_000_000) return [];
      result.push(bytes);
    }
  }
  return result;
}

/** Compatibility helper for single-block auditions and older callers. */
export function extractGeminiWav(body: unknown): Buffer | null {
  const blocks = extractGeminiWavs(body);
  return blocks.length ? blocks[blocks.length - 1] : null;
}
