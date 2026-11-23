import { NextRequest, NextResponse } from 'next/server';
import { isLocalStudioRequest } from '@/lib/studio/local-access';
import { mkdir, writeFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import {
  GEMINI_VOICE_MODELS,
  GEMINI_PREBUILT_VOICES,
  splitGeminiTtsText,
  speechRequest,
  extractGeminiWavs,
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
  if (!isLocalStudioRequest(request)) {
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
        }, model as string);
        if (pooled.response || pooled.configured === 0 || pooled.diagnostic || pooled.retryAfterMs > 120_000) break;
        // Wait only for Abekyo's local project pacing. Provider quota responses
        // are returned with their original diagnostic instead of being hidden.
        await new Promise(resolve => setTimeout(resolve, Math.max(250, pooled.retryAfterMs + 50)));
      }
      if (!pooled.response) {
        if (pooled.configured === 0 && pooled.diagnostic &&
            [401, 403].includes(pooled.diagnostic.statusCode)) {
          return NextResponse.json({
            error: 'All configured Gemini keys were rejected. Check the credentials and model access in the home-page vault.',
            code: 'INVALID_GEMINI_KEYS',
            details: {
              model,
              statusCode: pooled.diagnostic.statusCode,
              providerStatus: pooled.diagnostic.providerStatus,
              providerMessage: pooled.diagnostic.message,
            },
          }, { status: 502 });
        }
        const seconds = Math.max(1, Math.ceil(pooled.retryAfterMs / 1000));
        const diagnostic = pooled.diagnostic;
        const duration = seconds >= 86_400
          ? Math.floor(seconds / 86_400) + 'd ' + Math.floor((seconds % 86_400) / 3_600) + 'h'
          : Math.floor(seconds / 60) + 'm ' + seconds % 60 + 's';
        const reason = diagnostic?.quotaKind === 'daily'
          ? 'The daily project quota for this model has been exhausted.'
          : diagnostic?.quotaKind === 'minute'
            ? 'The per-minute project quota for this model has been reached.'
            : 'No configured Gemini key is currently available for this model.';
        return NextResponse.json({
          error: pooled.configured === 0
            ? 'Add a Gemini key in the home-page vault or configure GEMINI_API_KEY.'
            : reason + ' Abekyo will retry when the cooldown ends (' + duration + ').',
          code: pooled.configured === 0 ? 'NO_GEMINI_KEYS' :
            diagnostic?.quotaKind === 'daily' ? 'DAILY_QUOTA_EXHAUSTED' : 'RATE_LIMITED',
          retryAfterMs: pooled.retryAfterMs,
          ...(diagnostic ? { details: {
            model,
            statusCode: diagnostic.statusCode,
            providerStatus: diagnostic.providerStatus,
            quotaKind: diagnostic.quotaKind,
            quotaId: diagnostic.quotaId,
            quotaMetric: diagnostic.quotaMetric,
            cooldownUntil: diagnostic.cooldownUntil,
            providerMessage: diagnostic.message,
          } } : {}),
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
      const wavBlocks = extractGeminiWavs(body);
      if (!wavBlocks.length) return NextResponse.json({ error: 'Gemini did not return valid WAV audio blocks.', code: 'INVALID_AUDIO' }, { status: 502 });
      for (const wav of wavBlocks) audioParts.push({ kind: 'audio', wav });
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
