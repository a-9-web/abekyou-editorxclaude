export const GEMINI_VOICE_MODELS = ['gemini-3.8-flash-tts', 'gemini-3.8-flash-lite-tts'] as const;
export const GEMINI_PREBUILT_VOICES = [
  'Zephyr', 'Puck', 'Charon', 'Kore', 'Fenrir', 'Leda', 'Orus', 'Aoede',
  'Callirrhoe', 'Autonoe', 'Enceladus', 'Iapetus', 'Umbriel', 'Algieba',
  'Despina', 'Erinome', 'Algenib', 'Rasalgethi', 'Laomedeia', 'Achernar',
  'Alnilam', 'Schedar', 'Gacrux', 'Pulcherrima', 'Achird', 'Zubenelgenubi',
  'Vindemiatrix', 'Sadachbia', 'Sadaltager', 'Sulafat',
] as const;
export type GeminiVoiceModel = typeof GEMINI_VOICE_MODELS[number];
export type GeminiPrebuiltVoice = typeof GEMINI_PREBUILT_VOICES[number];

/**
 * Conservative batching target for the 8,192-token TTS input window.
 * Gemini's TTS model does not expose token counting, so longer narration is
 * split automatically at word boundaries instead of rejected by a UI limit.
 */
export const GEMINI_TTS_REQUEST_CHUNK_CHARS = 6_000;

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
    let cut = remaining.lastIndexOf(' ', maxChars);
    if (cut < 1) cut = maxChars;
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
