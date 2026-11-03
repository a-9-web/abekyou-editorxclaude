import { NextRequest, NextResponse } from 'next/server';
import { mkdir, writeFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import {
  GEMINI_VOICE_MODELS,
  GEMINI_PREBUILT_VOICES,
  speechRequest,
  extractGeminiWav,
  type GeminiVoiceModel,
} from '@/lib/studio/gemini-voice';
import { MAX_VOICEOVER_SCRIPT_LENGTH, parseVoiceoverScript } from '@/lib/studio/voiceover-script';
import { buildVoiceoverProductionPlan, assembleVoiceoverWav, type VoiceoverAudioPart, type VoiceoverProductionStep } from '@/lib/studio/voiceover-production';
import { runGeminiKeyPool } from '@/lib/studio/gemini-key-vault';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const MAX_SPEECH_REQUESTS = 40;

/** Generates all spoken sections and assembles them with exact script pauses. */
export async function POST(request: NextRequest) {
  if (!['localhost', '127.0.0.1', '::1'].includes(request.nextUrl.hostname.toLowerCase())) {
    return NextResponse.json({ error: 'Voiceover generation is available on localhost only.' }, { status: 403 });
  }

  let input: unknown;
  try { input = await request.json(); }
  catch { return NextResponse.json({ error: 'Invalid JSON.' }, { status: 400 }); }
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return NextResponse.json({ error: 'Expected a voiceover generation request.' }, { status: 400 });
  }

  const raw = input as Record<string, unknown>;
  const script = typeof raw.script === 'string' ? raw.script : '';
  const style = typeof raw.style === 'string' ? raw.style.trim() : '';
  const model = raw.model ?? 'gemini-3.8-flash-tts';
  const voice = raw.voice ?? 'Charon';

  if (!script.trim() || script.length > MAX_VOICEOVER_SCRIPT_LENGTH || style.length > 400 ||
      !GEMINI_VOICE_MODELS.some(item => item === model) ||
      !GEMINI_PREBUILT_VOICES.some(item => item === voice)) {
    return NextResponse.json({
      error: 'Provide a script of 1–50,000 characters, character direction up to 400 characters, and a supported Gemini voice/model.',
    }, { status: 400 });
  }

  let plan: VoiceoverProductionStep[];
  try {
    plan = buildVoiceoverProductionPlan(parseVoiceoverScript(script), style);
  } catch (error) {
    return NextResponse.json({
      error: error instanceof Error ? error.message : 'Could not prepare the voiceover script.',
    }, { status: 400 });
  }

  const speechSteps = plan.filter(step => step.kind === 'speech');
  if (!speechSteps.length) {
    return NextResponse.json({ error: 'Add some spoken narration before generating a voiceover.' }, { status: 400 });
  }
  if (speechSteps.length > MAX_SPEECH_REQUESTS) {
    return NextResponse.json({
      error: 'This script creates too many separate voice sections. Use fewer [VOICE: ...] changes so that no more than 40 Gemini requests are needed.',
    }, { status: 400 });
  }

  const audioParts: VoiceoverAudioPart[] = [];
  try {
    for (const step of plan) {
      if (step.kind === 'pause') {
        audioParts.push(step);
        continue;
      }

      // The key vault paces each credential independently. When this script
      // needs another section immediately, wait once for the normal 4.5s
      // interval rather than misreporting the pacing delay as a quota failure.
      let pacedWaitMs = 0;
      let pooled: Awaited<ReturnType<typeof runGeminiKeyPool>>;
      while (true) {
        pooled = await runGeminiKeyPool(async apiKey => {
          const controller = new AbortController();
          const timer = setTimeout(() => controller.abort(), 180000);
          try {
            return await fetch('https://generativelanguage.googleapis.com/v1beta/interactions', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
              body: JSON.stringify(speechRequest(model as GeminiVoiceModel, step.text, step.style, voice as string)),
              signal: controller.signal,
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
            : 'All Gemini keys are busy, cooling down or unavailable. Retry after ' + seconds + ' seconds.',
          code: pooled.configured === 0 ? 'NO_GEMINI_KEYS' : 'RATE_LIMITED',
          retryAfterMs: pooled.retryAfterMs,
        }, {
          status: pooled.configured === 0 ? 503 : 429,
          headers: pooled.configured === 0 ? undefined : { 'Retry-After': String(seconds) },
        });
      }

      if (!pooled.response.ok) {
        const status = pooled.response.status;
        const error = status === 429 ? 'Gemini TTS quota/rate limit exceeded.' :
          [401, 403].includes(status) ? 'Gemini model permission denied for this API key.' :
          status === 404 ? 'Gemini TTS model unavailable to this project.' :
          'Gemini TTS provider request failed (HTTP ' + status + ').';
        return NextResponse.json({ error, code: 'PROVIDER_FAILED' }, { status: 502 });
      }

      const body: unknown = await pooled.response.json();
      const wav = extractGeminiWav(body);
      if (!wav) {
        return NextResponse.json({
          error: 'Gemini did not return valid WAV audio for one of the voice sections.',
          code: 'INVALID_AUDIO',
        }, { status: 502 });
      }
      audioParts.push({ kind: 'audio', wav });
    }

    const assembled = assembleVoiceoverWav(audioParts);
    const filename = 'gemini-voiceover-' + randomUUID() + '.wav';
    const directory = path.join(process.cwd(), 'public', 'uploads', 'audio');
    await mkdir(directory, { recursive: true });
    await writeFile(path.join(directory, filename), assembled.wav);

    return NextResponse.json({
      url: '/uploads/audio/' + filename,
      size: assembled.wav.length,
      durationSeconds: assembled.durationSeconds,
      speechRequests: speechSteps.length,
      wordTimingStatus: 'unavailable',
      provider: 'gemini',
    });
  } catch (error) {
    const timeout = error instanceof Error && error.name === 'AbortError';
    console.warn('[voiceover/production] synthesis', timeout ? 'timed out' : 'failed');
    return NextResponse.json({
      error: timeout
        ? 'A Gemini voice section timed out after three minutes. No partial voiceover was saved.'
        : error instanceof Error && /WAV|audio format|voiceover is too large/i.test(error.message)
          ? error.message
          : 'Gemini could not finish the voiceover. No partial audio was saved.',
      code: 'VOICEOVER_FAILED',
    }, { status: 502 });
  }
}
