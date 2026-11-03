import { NextRequest, NextResponse } from 'next/server';
import { mkdir, writeFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import {
  GEMINI_VOICE_MODELS,
  GEMINI_PREBUILT_VOICES,
  splitGeminiTtsText,
  speechRequest,
  extractGeminiWav,
  type GeminiVoiceModel,
} from '@/lib/studio/gemini-voice';
import { assembleVoiceoverWav, type VoiceoverAudioPart } from '@/lib/studio/voiceover-production';
import { runGeminiKeyPool } from '@/lib/studio/gemini-key-vault';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Separate from audition: produces full-scene audio files for the real timeline.
 * Word timings are ESTIMATED; Gemini 3.8 does not supply per-word acoustic boundaries.
 */
export async function POST(request: NextRequest) {
  if (!['localhost', '127.0.0.1', '::1'].includes(request.nextUrl.hostname.toLowerCase())) {
    return NextResponse.json({ error: 'Localhost only.' }, { status: 403 });
  }
  let input: unknown;
  try { input = await request.json(); }
  catch { return NextResponse.json({ error: 'Invalid JSON.' }, { status: 400 }); }
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return NextResponse.json({ error: 'Expected a narration request.' }, { status: 400 });
  }
  const raw = input as Record<string, unknown>;
  const text = typeof raw.text === 'string' ? raw.text.trim() : '';
  const style = typeof raw.style === 'string' ? raw.style.trim() : '';
  const model = raw.model ?? 'gemini-3.8-flash-tts';
  const voice = raw.voice ?? 'Kore';
  if (!text ||
      !GEMINI_VOICE_MODELS.some(m => m === model) ||
      !GEMINI_PREBUILT_VOICES.some(v => v === voice)) {
    return NextResponse.json({ error: 'Provide narration text and a supported Gemini voice/model.' }, { status: 400 });
  }
  try {
    const audioParts: VoiceoverAudioPart[] = [];

    for (const chunk of splitGeminiTtsText(text)) {
      let pacedWaitMs = 0;
      let pooled: Awaited<ReturnType<typeof runGeminiKeyPool>>;
      while (true) {
        pooled = await runGeminiKeyPool(async apiKey => {
          const timeout = new AbortController();
          const timer = setTimeout(() => timeout.abort(), 180000);
          try {
            return await fetch('https://generativelanguage.googleapis.com/v1beta/interactions', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
              body: JSON.stringify(speechRequest(model as GeminiVoiceModel, chunk, style, voice as string)),
              signal: timeout.signal,
            });
          } finally {
            clearTimeout(timer);
          }
        });
        if (pooled.response || pooled.configured === 0 ||
            pooled.retryAfterMs > 5000 || pacedWaitMs + pooled.retryAfterMs + 50 > 5000) break;
        const waitMs = Math.max(250, pooled.retryAfterMs + 50);
        await new Promise(resolve => setTimeout(resolve, waitMs));
        pacedWaitMs += waitMs;
      }
      if (!pooled.response) {
        const seconds = Math.ceil(pooled.retryAfterMs / 1000);
        return NextResponse.json({
          error: pooled.configured === 0
            ? 'Add a Gemini key in the Studio vault or configure GEMINI_API_KEY.'
            : 'All Gemini keys are busy, cooling down or unavailable. Please retry after ' + seconds + ' seconds.',
          code: pooled.configured === 0 ? 'NO_GEMINI_KEYS' : 'RATE_LIMITED',
          retryAfterMs: pooled.retryAfterMs,
        }, {
          status: pooled.configured === 0 ? 503 : 429,
          headers: pooled.configured === 0 ? undefined : { 'Retry-After': String(seconds) },
        });
      }
      const response = pooled.response;
      if (!response.ok) {
        const error = response.status === 429 ? 'Gemini TTS quota/rate limit exceeded.' :
          [401, 403].includes(response.status) ? 'Gemini model permission denied for this API key.' :
          response.status === 404 ? 'Gemini TTS model unavailable to this project.' :
          'Gemini TTS provider request failed (HTTP ' + response.status + ').';
        return NextResponse.json({ error, code: 'PROVIDER_FAILED' }, { status: 502 });
      }
      const body: unknown = await response.json();
      const wav = extractGeminiWav(body);
      if (!wav) return NextResponse.json({ error: 'Gemini did not return valid WAV audio.', code: 'INVALID_AUDIO' }, { status: 502 });
      audioParts.push({ kind: 'audio', wav });
    }

    const assembled = assembleVoiceoverWav(audioParts);
    const filename = 'gemini-production-' + randomUUID() + '.wav';
    const dir = path.join(process.cwd(), 'public', 'uploads', 'audio');
    await mkdir(dir, { recursive: true });
    await writeFile(path.join(dir, filename), assembled.wav);
    return NextResponse.json({
      url: '/uploads/audio/' + filename,
      size: assembled.wav.length, durationSeconds: assembled.durationSeconds,
      words: [], wordTimingStatus: 'estimated',
      provider: 'gemini',
    });
  } catch (err) {
    const timeout = err instanceof Error && err.name === 'AbortError';
    console.warn('[studio/gemini-production] synthesis', timeout ? 'timed out' : 'failed');
    return NextResponse.json({ error: timeout
      ? 'Gemini production audio timed out after three minutes.'
      : 'Gemini production voice request failed. Check server logs and your model availability.',
    }, { status: 502 });
  }
}
