import { NextRequest, NextResponse } from 'next/server';
import { mkdir, rename, rm, writeFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import {
  GEMINI_VOICE_MODELS,
  GEMINI_PREBUILT_VOICES,
  speechRequestFromParts,
  extractGeminiWavs,
  type GeminiVoiceModel,
} from '@/lib/studio/gemini-voice';
import { parseVoiceoverScript, findMissingVoiceProfiles, getVoiceoverSpeakerNames } from '@/lib/studio/voiceover-script';
import { preflightGeminiVoiceover } from '@/lib/studio/voiceover-single-request';
import { assembleVoiceoverWav } from '@/lib/studio/voiceover-production';
import { runGeminiKeyPool, type GeminiPoolResult } from '@/lib/studio/gemini-key-vault';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function quotaError(pooled: GeminiPoolResult, model: string) {
  const diagnostic = pooled.diagnostic;
  const seconds = Math.max(1, Math.ceil(pooled.retryAfterMs / 1000));
  const duration = seconds >= 86_400
    ? Math.floor(seconds / 86_400) + 'd ' + Math.floor((seconds % 86_400) / 3_600) + 'h'
    : seconds >= 3_600 ? Math.floor(seconds / 3_600) + 'h ' + Math.floor((seconds % 3_600) / 60) + 'm'
      : Math.floor(seconds / 60) + 'm ' + seconds % 60 + 's';
  const reason = diagnostic?.quotaKind === 'daily'
    ? 'The daily quota for this Gemini project and model has been exhausted.'
    : diagnostic?.quotaKind === 'minute'
      ? 'The per-minute quota for this Gemini project and model has been reached.'
      : 'No configured Gemini account is currently available for this model.';
  return {
    error: reason + ' Abekyo has checked the available accounts. Retry after ' + duration + '.',
    code: diagnostic?.quotaKind === 'daily' ? 'DAILY_QUOTA_EXHAUSTED' : 'RATE_LIMITED',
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

  let parsed;
  let preflight;
  try {
    parsed = parseVoiceoverScript(script);
    preflight = preflightGeminiVoiceover(parsed, style);
  } catch (error) {
    return NextResponse.json({
      error: error instanceof Error ? error.message : 'Could not prepare the voiceover script.',
    }, { status: 400 });
  }
  if (!parsed.wordCount || !preflight.parts.length) {
    return NextResponse.json({ error: 'Add some spoken narration before generating a voiceover.' }, { status: 400 });
  }

  // Browser-saved profiles are sent by the client for server-side preflight too.
  // The backend never assumes a [VOICE:] name exists just because a tag parsed.
  const savedProfileNames = Array.isArray(raw.savedProfileNames)
    ? raw.savedProfileNames.filter((name): name is string =>
        typeof name === 'string' && name.trim().length > 0 && name.length <= 60,
      ).slice(0, 30)
    : [];
  const missingProfiles = findMissingVoiceProfiles(parsed, savedProfileNames);
  if (missingProfiles.length) {
    return NextResponse.json({
      error: 'Save a character voice profile for: ' + missingProfiles.join(', ') +
        '. Alternatively, correct the character name in the [VOICE: ...] tag. No Gemini request was sent.',
      code: 'MISSING_VOICE_PROFILES',
      missingCharacters: missingProfiles,
    }, { status: 422 });
  }

  const speakerNames = getVoiceoverSpeakerNames(parsed);
  if (speakerNames.length > 1) {
    return NextResponse.json({
      error: 'This script uses multiple saved characters (' + speakerNames.join(', ') +
        '), but multi-character synthesis is not enabled in this build. No Gemini request was sent.',
      code: 'MULTI_SPEAKER_NOT_ENABLED',
      speakerNames,
    }, { status: 409 });
  }
  const selectedProfileName = typeof raw.selectedProfileName === 'string'
    ? raw.selectedProfileName.trim()
    : '';
  if (speakerNames.length === 1 &&
      selectedProfileName.toLowerCase() !== speakerNames[0].toLowerCase()) {
    return NextResponse.json({
      error: 'Select the saved character "' + speakerNames[0] +
        '" in the Character voice panel before generating. This build can currently render one character voice per request.',
      code: 'VOICE_PROFILE_SELECTION_MISMATCH',
      character: speakerNames[0],
    }, { status: 409 });
  }
  if (!preflight.withinSafeLimit) {
    return NextResponse.json({
      error: preflight.reason || 'This script exceeds the safe one-request input budget.',
      code: 'SINGLE_REQUEST_LIMIT_EXCEEDED',
      details: {
        wordCount: parsed.wordCount,
        estimatedInputTokens: preflight.estimatedTokens,
        safeEstimatedTokenLimit: 7_000,
        limitType: 'Abekyo conservative estimate; not a published Gemini TTS limit',
        requestCount: 1,
        promptCharacters: preflight.promptCharacters,
      },
    }, { status: 413 });
  }

  const modelId = model as GeminiVoiceModel;
  const requestBody = speechRequestFromParts(modelId, preflight.parts, voice as string);
  const requestId = randomUUID();
  const directory = path.join(process.cwd(), 'public', 'uploads', 'audio');
  const filename = 'gemini-voiceover-' + requestId + '.wav';
  const destination = path.join(directory, filename);
  const temporary = destination + '.tmp';

  try {
    const pooled = await runGeminiKeyPool(async apiKey => {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 240_000);
      try {
        return await fetch(
          'https://generativelanguage.googleapis.com/v1beta/interactions',
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
            body: JSON.stringify(requestBody),
            signal: controller.signal,
          },
        );
      } finally {
        clearTimeout(timer);
      }
    }, modelId);

    if (!pooled.response) {
      if (pooled.configured === 0 && pooled.diagnostic &&
          [401, 403].includes(pooled.diagnostic.statusCode)) {
        return NextResponse.json({
          error: 'All configured Gemini account keys were rejected. Check the keys and model access in the home-page vault.',
          code: 'INVALID_GEMINI_KEYS',
          details: {
            model: modelId,
            statusCode: pooled.diagnostic.statusCode,
            providerStatus: pooled.diagnostic.providerStatus,
            providerMessage: pooled.diagnostic.message,
          },
        }, { status: 502 });
      }
      if (pooled.configured === 0) {
        return NextResponse.json({
          error: 'Add a Gemini API key in the home-page vault or configure GEMINI_API_KEY.',
          code: 'NO_GEMINI_KEYS',
        }, { status: 503 });
      }
      const unavailable = quotaError(pooled, modelId);
      const seconds = Math.max(1, Math.ceil(pooled.retryAfterMs / 1000));
      return NextResponse.json(unavailable, {
        status: 429,
        headers: { 'Retry-After': String(seconds) },
      });
    }

    if (!pooled.response.ok) {
      const details = pooled.diagnostic ? {
        model: modelId,
        statusCode: pooled.diagnostic.statusCode,
        providerStatus: pooled.diagnostic.providerStatus,
        quotaKind: pooled.diagnostic.quotaKind,
        quotaId: pooled.diagnostic.quotaId,
        quotaMetric: pooled.diagnostic.quotaMetric,
        providerMessage: pooled.diagnostic.message,
      } : { model: modelId, statusCode: pooled.response.status };
      return NextResponse.json({
        error: pooled.diagnostic?.message || 'Gemini could not generate this voiceover.',
        code: 'PROVIDER_FAILED',
        details,
      }, { status: 502 });
    }

    const body: unknown = await pooled.response.json();
    const wavBlocks = extractGeminiWavs(body);
    if (!wavBlocks.length) {
      return NextResponse.json({
        error: 'Gemini returned no valid audio blocks. No file was saved.',
        code: 'INVALID_AUDIO',
      }, { status: 502 });
    }

    const assembled = assembleVoiceoverWav(wavBlocks.map(wav => ({ kind: 'audio' as const, wav })));
    await mkdir(directory, { recursive: true });
    await writeFile(temporary, assembled.wav);
    await rename(temporary, destination);
    return NextResponse.json({
      url: '/uploads/audio/' + filename,
      size: assembled.wav.length,
      durationSeconds: assembled.durationSeconds,
      wordCount: parsed.wordCount,
      speechRequests: 1,
      speechParts: preflight.parts.length,
      audioBlocks: wavBlocks.length,
      estimatedInputTokens: preflight.estimatedTokens,
      providerAttempts: pooled.configured,
      wordTimingStatus: 'unavailable',
      provider: 'gemini',
    });
  } catch (error) {
    await rm(temporary, { force: true }).catch(() => {});
    const timeout = error instanceof Error && error.name === 'AbortError';
    console.warn('[voiceover/production] synthesis', timeout ? 'timed out' : 'failed');
    const message = timeout
      ? 'Gemini voice generation timed out after four minutes.'
      : error instanceof Error && /WAV|audio format|voiceover is too large/i.test(error.message)
        ? error.message
        : 'Gemini could not finish the voiceover. No partial audio was generated.';
    return NextResponse.json({ error: message, code: 'VOICEOVER_FAILED' }, { status: 502 });
  } finally {
    await rm(temporary, { force: true }).catch(() => {});
  }
}
