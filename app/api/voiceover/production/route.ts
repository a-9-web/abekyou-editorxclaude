import { NextRequest, NextResponse } from 'next/server';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import {
  GEMINI_VOICE_MODELS,
  GEMINI_PREBUILT_VOICES,
  speechRequest,
  extractGeminiWav,
  type GeminiVoiceModel,
} from '@/lib/studio/gemini-voice';
import { parseVoiceoverScript } from '@/lib/studio/voiceover-script';
import {
  buildVoiceoverProductionPlan,
  assembleVoiceoverWav,
  type VoiceoverAudioPart,
  type VoiceoverProductionStep,
} from '@/lib/studio/voiceover-production';
import { runGeminiKeyPool, type GeminiPoolResult } from '@/lib/studio/gemini-key-vault';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function quotaError(pooled: GeminiPoolResult, model: string): { error: string; code: string; details?: Record<string, unknown> } {
  const diagnostic = pooled.diagnostic;
  const seconds = Math.max(1, Math.ceil(pooled.retryAfterMs / 1000));
  const duration = seconds >= 86_400
    ? Math.floor(seconds / 86_400) + 'd ' + Math.floor((seconds % 86_400) / 3_600) + 'h'
    : seconds >= 3_600 ? Math.floor(seconds / 3_600) + 'h ' + Math.floor((seconds % 3_600) / 60) + 'm'
      : Math.floor(seconds / 60) + 'm ' + seconds % 60 + 's';
  const reason = diagnostic?.quotaKind === 'daily'
    ? 'The daily project quota for this model has been exhausted.'
    : diagnostic?.quotaKind === 'minute'
      ? 'The per-minute project quota for this model has been reached.'
      : 'No configured key is currently available for this model.';
  return {
    error: reason + ' Abekyo will retry when the project cooldown ends (' + duration + ').',
    code: diagnostic?.quotaKind === 'daily' ? 'DAILY_QUOTA_EXHAUSTED' : 'RATE_LIMITED',
    ...(diagnostic ? { details: {
      model,
      statusCode: diagnostic.statusCode,
      providerStatus: diagnostic.providerStatus,
      quotaKind: diagnostic.quotaKind,
      quotaId: diagnostic.quotaId,
      quotaMetric: diagnostic.quotaMetric,
      retryAfterMs: pooled.retryAfterMs,
      cooldownUntil: diagnostic.cooldownUntil,
      providerMessage: diagnostic.message,
    } } : { details: { model, retryAfterMs: pooled.retryAfterMs } }),
  };
}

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
  if (!script.trim() ||
      !GEMINI_VOICE_MODELS.some(item => item === model) ||
      !GEMINI_PREBUILT_VOICES.some(item => item === voice)) {
    return NextResponse.json({ error: 'Provide spoken narration and a supported Gemini voice/model.' }, { status: 400 });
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

  const audioParts: VoiceoverAudioPart[] = [];
  const requestId = randomUUID();
  const directory = path.join(process.cwd(), 'public', 'uploads', 'audio');
  const partialFilename = 'gemini-voiceover-partial-' + requestId + '.wav';
  const partialPath = path.join(directory, partialFilename);
  const partialUrl = '/uploads/audio/' + partialFilename;
  let partialDurationSeconds = 0;
  let completedSpeechRequests = 0;

  const saveCheckpoint = async () => {
    if (!audioParts.some(part => part.kind === 'audio')) return;
    const assembled = assembleVoiceoverWav(audioParts);
    await mkdir(directory, { recursive: true });
    await writeFile(partialPath, assembled.wav);
    partialDurationSeconds = assembled.durationSeconds;
  };
  const failure = async (status: number, error: string, code: string, details?: Record<string, unknown>) => {
    await saveCheckpoint().catch(() => {});
    const hasPartial = partialDurationSeconds > 0;
    const retryAfterMs = typeof details?.retryAfterMs === 'number' ? details.retryAfterMs : undefined;
    return NextResponse.json({
      error,
      code,
      ...(retryAfterMs !== undefined ? { retryAfterMs } : {}),
      ...(details ? { details } : {}),
      ...(hasPartial ? {
        partialUrl,
        partialDurationSeconds,
        completedSpeechRequests,
        totalSpeechRequests: speechSteps.length,
      } : {}),
    }, { status });
  };

  try {
    for (const step of plan) {
      if (step.kind === 'pause') {
        audioParts.push(step);
        await saveCheckpoint();
        continue;
      }

      let pooled: GeminiPoolResult;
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
        }, model as string);

        if (pooled.response || pooled.configured === 0) break;
        // Waiting here is only for Abekyo's own project pacing. Provider quota
        // errors already carry a diagnostic and are returned immediately.
        if (pooled.diagnostic || pooled.retryAfterMs > 120_000) break;
        await new Promise(resolve => setTimeout(resolve, Math.max(250, pooled.retryAfterMs + 50)));
      }

      if (!pooled.response) {
        if (pooled.configured === 0 && pooled.diagnostic &&
            [401, 403].includes(pooled.diagnostic.statusCode)) {
          return await failure(502,
            'All configured Gemini keys were rejected. Check the credentials and model access in the home-page vault.',
            'INVALID_GEMINI_KEYS',
            {
              model,
              statusCode: pooled.diagnostic.statusCode,
              providerStatus: pooled.diagnostic.providerStatus,
              providerMessage: pooled.diagnostic.message,
            });
        }
        const unavailable = quotaError(pooled, model as string);
        return await failure(pooled.configured === 0 ? 503 : 429, unavailable.error, unavailable.code, unavailable.details);
      }
      if (!pooled.response.ok) {
        const details = pooled.diagnostic ? {
          model,
          statusCode: pooled.diagnostic.statusCode,
          providerStatus: pooled.diagnostic.providerStatus,
          quotaKind: pooled.diagnostic.quotaKind,
          quotaId: pooled.diagnostic.quotaId,
          quotaMetric: pooled.diagnostic.quotaMetric,
          providerMessage: pooled.diagnostic.message,
        } : { model, statusCode: pooled.response.status };
        const message = pooled.diagnostic?.message || 'Gemini could not generate one of the voice sections.';
        return await failure(502, message, 'PROVIDER_FAILED', details);
      }

      const body: unknown = await pooled.response.json();
      const wav = extractGeminiWav(body);
      if (!wav) {
        return await failure(502, 'Gemini did not return valid WAV audio for one of the voice sections.',
          'INVALID_AUDIO', { model, completedSpeechRequests, totalSpeechRequests: speechSteps.length });
      }
      audioParts.push({ kind: 'audio', wav });
      completedSpeechRequests += 1;
      await saveCheckpoint();
    }

    const assembled = assembleVoiceoverWav(audioParts);
    const filename = 'gemini-voiceover-' + requestId + '.wav';
    await mkdir(directory, { recursive: true });
    await writeFile(path.join(directory, filename), assembled.wav);
    await rm(partialPath, { force: true }).catch(() => {});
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
    const message = timeout
      ? 'A Gemini voice section timed out after three minutes.'
      : error instanceof Error && /WAV|audio format|voiceover is too large/i.test(error.message)
        ? error.message
        : 'Gemini could not finish the voiceover.';
    return await failure(502, message, 'VOICEOVER_FAILED', {
      completedSpeechRequests,
      totalSpeechRequests: speechSteps.length,
    });
  }
}
