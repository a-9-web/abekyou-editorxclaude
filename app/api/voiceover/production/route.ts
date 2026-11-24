import { NextRequest, NextResponse } from 'next/server';
import { isLocalStudioRequest } from '@/lib/studio/local-access';
import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, rm } from 'node:fs/promises';
import { writeFileAtomically, writeJsonAtomically } from '@/lib/studio/atomic-file';
import path from 'node:path';
import {
  GEMINI_VOICE_MODELS,
  GEMINI_PREBUILT_VOICES,
  speechRequestFromDialogueTurns,
  extractGeminiWavs,
  type GeminiVoiceModel,
} from '@/lib/studio/gemini-voice';
import {
  parseVoiceoverScript,
  findMissingVoiceProfiles,
} from '@/lib/studio/voiceover-script';
import {
  planVoiceoverChunks,
  type VoiceoverCharacterProfile,
  type VoiceoverPlannedChunk,
} from '@/lib/studio/voiceover-chunk-planner';
import { assembleVoiceoverWav } from '@/lib/studio/voiceover-production';
import { runGeminiKeyPool, GEMINI_KEY_INTERVAL_MS, type GeminiPoolResult } from '@/lib/studio/gemini-key-vault';
import {
  getVoiceoverHistoryEntry,
  saveVoiceoverHistoryEntry,
} from '@/lib/studio/voiceover-history';
import type { VoiceoverHistoryRecord } from '@/lib/studio/voiceover-history-types';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type VoiceoverProgressPhase =
  | 'preparing'
  | 'waiting'
  | 'generating'
  | 'assembling'
  | 'saving'
  | 'completed'
  | 'failed';

interface StoredVoiceoverJob {
  version: 1;
  fingerprint: string;
  chunkCount: number;
  completed: boolean;
  status?: VoiceoverProgressPhase;
  completedChunks?: number;
  currentChunkIndex?: number;
  message?: string;
  updatedAt?: string;
  durationSeconds?: number;
  size?: number;
  historyRecord?: VoiceoverHistoryRecord;
}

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

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value));
}

function validProfileList(value: unknown): value is VoiceoverCharacterProfile[] {
  if (!Array.isArray(value) || value.length < 1 || value.length > 30) return false;
  return value.every(item =>
    isRecord(item) &&
    typeof item.name === 'string' && item.name.trim().length > 0 && item.name.trim().length <= 60 &&
    (item.id === undefined || (typeof item.id === 'string' && item.id.length <= 80)) &&
    typeof item.style === 'string' &&
    typeof item.model === 'string' && GEMINI_VOICE_MODELS.includes(item.model as GeminiVoiceModel) &&
    typeof item.voice === 'string' && GEMINI_PREBUILT_VOICES.includes(item.voice as typeof GEMINI_PREBUILT_VOICES[number]),
  );
}

function chunkSummary(chunk: VoiceoverPlannedChunk) {
  return {
    index: chunk.index,
    speakers: chunk.speakers.map(speaker => speaker.speaker),
    model: chunk.model,
    turns: chunk.turns.length,
    estimatedTokens: chunk.estimatedTokens,
    promptCharacters: chunk.promptCharacters,
  };
}

async function persistJobProgress(
  manifestPath: string,
  manifest: StoredVoiceoverJob,
  progress: Partial<Pick<StoredVoiceoverJob,
    'status' | 'completedChunks' | 'currentChunkIndex' | 'message'
  >>,
) {
  Object.assign(manifest, progress, { updatedAt: new Date().toISOString() });
  await writeJsonAtomically(manifestPath, manifest);
}

async function readValidWav(filename: string): Promise<Buffer | null> {
  try {
    const wav = await readFile(filename);
    assembleVoiceoverWav([{ kind: 'audio', wav }]);
    return wav;
  } catch {
    await rm(filename, { force: true }).catch(() => {});
    return null;
  }
}

function resumeDetails(jobId: string, completedChunks: number, chunkCount: number) {
  return {
    resumeJobId: jobId,
    completedChunks,
    chunkCount,
    nextChunkIndex: Math.min(chunkCount, completedChunks + 1),
  };
}

function successfulPayload(
  url: string,
  wav: Buffer,
  durationSeconds: number,
  wordCount: number,
  plan: ReturnType<typeof planVoiceoverChunks>,
  providerAttempts: number,
  audioBlocks: number,
  chunksReused: number,
  jobId: string,
  historySaved: boolean,
) {
  return {
    url,
    size: wav.length,
    durationSeconds,
    wordCount,
    speechRequests: plan.chunks.length,
    completedChunks: plan.chunks.length,
    chunkCount: plan.chunks.length,
    speechParts: plan.turnCount,
    audioBlocks,
    estimatedInputTokens: plan.totalEstimatedTokens,
    maxChunkEstimatedInputTokens: plan.maxChunkEstimatedTokens,
    providerAttempts,
    chunksReused,
    chunkPlan: plan.chunks.map(chunkSummary),
    resumeJobId: jobId,
    historyId: jobId,
    historySaved,
    ...(!historySaved ? {
      historyWarning: 'The WAV was generated, but Abekyo could not save its history entry. Retry once to save it without regenerating completed chunks.',
    } : {}),
    wordTimingStatus: 'unavailable',
    provider: 'gemini',
  };
}

function buildHistoryRecord(args: {
  jobId: string;
  script: string;
  selectedProfileName: string;
  profiles: VoiceoverCharacterProfile[];
  url: string;
  wavSize: number;
  durationSeconds: number;
  wordCount: number;
  plan: ReturnType<typeof planVoiceoverChunks>;
  providerAttempts: number;
  audioBlocks: number;
  chunksReused: number;
}): VoiceoverHistoryRecord {
  return {
    id: args.jobId,
    createdAt: new Date().toISOString(),
    script: args.script,
    selectedProfileName: args.selectedProfileName,
    voiceProfiles: args.profiles.map(profile => ({
      ...(profile.id ? { id: profile.id } : {}),
      name: profile.name,
      model: profile.model,
      voice: profile.voice,
      style: profile.style,
    })),
    outputUrl: args.url,
    durationSeconds: args.durationSeconds,
    size: args.wavSize,
    wordCount: args.wordCount,
    speechRequests: args.plan.chunks.length,
    speechParts: args.plan.turnCount,
    audioBlocks: args.audioBlocks,
    estimatedInputTokens: args.plan.totalEstimatedTokens,
    maxChunkEstimatedInputTokens: args.plan.maxChunkEstimatedTokens,
    providerAttempts: args.providerAttempts,
    chunksReused: args.chunksReused,
    chunkPlan: args.plan.chunks.map(chunkSummary),
    provider: 'gemini',
  };
}

const activeVoiceoverJobs = new Set<string>();

export async function GET(request: NextRequest) {
  if (!isLocalStudioRequest(request)) {
    return NextResponse.json({ error: 'Voiceover progress is available on localhost only.' }, { status: 403 });
  }

  const jobId = request.nextUrl.searchParams.get('jobId') || '';
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(jobId)) {
    return NextResponse.json({ error: 'The voiceover progress identifier is invalid.' }, { status: 400 });
  }

  const manifestPath = path.join(
    process.cwd(), '.studio-private', 'voiceover-jobs', jobId, 'manifest.json',
  );
  try {
    const parsed: unknown = JSON.parse(await readFile(manifestPath, 'utf8'));
    if (!isRecord(parsed) || parsed.version !== 1 ||
        typeof parsed.chunkCount !== 'number' || typeof parsed.completed !== 'boolean') {
      return NextResponse.json({ error: 'The saved voiceover progress state is damaged.' }, { status: 409 });
    }

    const phases: VoiceoverProgressPhase[] = [
      'preparing', 'waiting', 'generating', 'assembling', 'saving', 'completed', 'failed',
    ];
    const status = phases.includes(parsed.status as VoiceoverProgressPhase)
      ? parsed.status as VoiceoverProgressPhase
      : parsed.completed ? 'completed' : 'preparing';
    const chunkCount = Math.max(0, Math.floor(parsed.chunkCount));
    const completedChunks = Math.min(
      chunkCount,
      Math.max(0, Math.floor(typeof parsed.completedChunks === 'number' ? parsed.completedChunks : 0)),
    );

    return NextResponse.json({
      jobId,
      status,
      completedChunks,
      chunkCount,
      currentChunkIndex: Math.max(
        0, Math.min(chunkCount, Math.floor(
          typeof parsed.currentChunkIndex === 'number' ? parsed.currentChunkIndex : 0,
        )),
      ),
      message: typeof parsed.message === 'string' ? parsed.message : 'Preparing voiceover…',
      updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : null,
    }, {
      headers: { 'Cache-Control': 'no-store, max-age=0' },
    });
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') {
      return NextResponse.json({ error: 'Voiceover progress is not available yet.' }, { status: 404 });
    }
    console.error('[voiceover/production] progress read failed:', error);
    return NextResponse.json({ error: 'Could not read voiceover progress.' }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  if (!isLocalStudioRequest(request)) {
    return NextResponse.json({ error: 'Voiceover generation is available on localhost only.' }, { status: 403 });
  }

  let input: unknown;
  try { input = await request.json(); }
  catch { return NextResponse.json({ error: 'Invalid JSON.' }, { status: 400 }); }
  if (!isRecord(input)) {
    return NextResponse.json({ error: 'Expected a voiceover generation request.' }, { status: 400 });
  }

  const raw = input;
  const script = typeof raw.script === 'string' ? raw.script : '';
  const legacyStyle = typeof raw.style === 'string' ? raw.style.trim() : '';
  const legacyModel = raw.model ?? 'gemini-3.8-flash-tts';
  const legacyVoice = raw.voice ?? 'Charon';
  if (!script.trim()) {
    return NextResponse.json({ error: 'Provide spoken narration before generating a voiceover.' }, { status: 400 });
  }

  let parsed;
  try {
    parsed = parseVoiceoverScript(script);
  } catch (error) {
    return NextResponse.json({
      error: error instanceof Error ? error.message : 'Could not prepare the voiceover script.',
    }, { status: 400 });
  }
  if (!parsed.wordCount) {
    return NextResponse.json({ error: 'Add some spoken narration before generating a voiceover.' }, { status: 400 });
  }

  const selectedProfileName = typeof raw.selectedProfileName === 'string' && raw.selectedProfileName.trim()
    ? raw.selectedProfileName.trim()
    : '';

  let profiles: VoiceoverCharacterProfile[];
  if (Array.isArray(raw.voiceProfiles)) {
    if (!validProfileList(raw.voiceProfiles)) {
      return NextResponse.json({
        error: 'Each saved character must include a name, supported Gemini model, supported voice, and text style.',
        code: 'INVALID_VOICE_PROFILES',
      }, { status: 400 });
    }
    profiles = raw.voiceProfiles.map(profile => ({
      ...(typeof profile.id === 'string' ? { id: profile.id } : {}),
      name: profile.name.trim(),
      model: profile.model,
      voice: profile.voice,
      style: profile.style,
    }));
  } else {
    // Backward compatibility for older single-profile clients. Multi-profile
    // scripts require the actual saved voice assignments, not just profile names.
    if (!GEMINI_VOICE_MODELS.includes(legacyModel as GeminiVoiceModel) ||
        !GEMINI_PREBUILT_VOICES.includes(legacyVoice as typeof GEMINI_PREBUILT_VOICES[number])) {
      return NextResponse.json({ error: 'Provide a supported Gemini voice and model.' }, { status: 400 });
    }
    const savedNames = Array.isArray(raw.savedProfileNames)
      ? raw.savedProfileNames.filter((name): name is string =>
          typeof name === 'string' && name.trim().length > 0 && name.trim().length <= 60,
        )
      : [];
    const missing = findMissingVoiceProfiles(parsed, savedNames);
    if (missing.length) {
      return NextResponse.json({
        error: 'Save a character voice profile for: ' + missing.join(', ') +
          '. Alternatively, correct the character name in the [VOICE: ...] tag. No Gemini request was sent.',
        code: 'MISSING_VOICE_PROFILES',
        missingCharacters: missing,
      }, { status: 422 });
    }
    const explicitNames = new Set<string>();
    for (const segment of parsed.segments) {
      if (segment.kind === 'speech' && segment.speakerName?.trim()) {
        explicitNames.add(segment.speakerName.trim().toLocaleLowerCase());
      }
    }
    if (explicitNames.size > 1) {
      return NextResponse.json({
        error: 'This client sent character names without their saved voice assignments. Refresh Abekyo and try again.',
        code: 'VOICE_PROFILE_DATA_REQUIRED',
      }, { status: 409 });
    }
    profiles = [{
      name: selectedProfileName || savedNames[0] || 'Default',
      model: legacyModel as GeminiVoiceModel,
      voice: legacyVoice as typeof GEMINI_PREBUILT_VOICES[number],
      style: legacyStyle,
    }];
  }

  const selectedName = selectedProfileName || profiles[0]?.name || '';
  const missingProfiles = findMissingVoiceProfiles(parsed, profiles.map(profile => profile.name));
  if (missingProfiles.length) {
    return NextResponse.json({
      error: 'Save a character voice profile for: ' + missingProfiles.join(', ') +
        '. Correct the [VOICE: ...] marker if the name is misspelled. No Gemini request was sent.',
      code: 'MISSING_VOICE_PROFILES',
      missingCharacters: missingProfiles,
    }, { status: 422 });
  }

  let plan: ReturnType<typeof planVoiceoverChunks>;
  try {
    plan = planVoiceoverChunks(parsed, profiles, selectedName);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Could not optimize the dialogue chunks.';
    const code = error && typeof error === 'object' && 'code' in error
      ? String((error as { code?: unknown }).code) : 'CHUNK_PLANNING_FAILED';
    const status = code === 'MISSING_VOICE_PROFILE' || code === 'MISSING_DEFAULT_PROFILE'
      ? 422
      : code === 'UNSPLITTABLE_DIALOGUE_TURN' ? 413 : 400;
    return NextResponse.json({ error: message, code }, { status });
  }

  const suppliedJobId = typeof raw.jobId === 'string' && raw.jobId.length > 0;
  const jobId = suppliedJobId ? raw.jobId as string : randomUUID();
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(jobId)) {
    return NextResponse.json({ error: 'The voiceover resume identifier is invalid.', code: 'INVALID_JOB_ID' }, { status: 400 });
  }

  if (activeVoiceoverJobs.has(jobId)) {
    return NextResponse.json({
      error: 'This voiceover job is already running. Its progress is continuing; wait for it to finish before retrying.',
      code: 'JOB_ALREADY_RUNNING',
    }, { status: 409 });
  }
  activeVoiceoverJobs.add(jobId);
  try {
  const audioDirectory = path.join(process.cwd(), 'public', 'uploads', 'audio');
  const jobDirectory = path.join(process.cwd(), '.studio-private', 'voiceover-jobs', jobId);
  const manifestPath = path.join(jobDirectory, 'manifest.json');
  const finalFilename = 'gemini-voiceover-' + jobId + '.wav';
  const finalPath = path.join(audioDirectory, finalFilename);
  const fingerprint = createHash('sha256')
    .update(JSON.stringify({ script, profiles, selectedName, plannerVersion: 2 }))
    .digest('hex');
  await mkdir(jobDirectory, { recursive: true });

  let manifest: StoredVoiceoverJob;
  try {
    const existing = await readFile(manifestPath, 'utf8');
    const parsedManifest: unknown = JSON.parse(existing);
    if (!isRecord(parsedManifest) || parsedManifest.version !== 1 ||
        typeof parsedManifest.fingerprint !== 'string' ||
        typeof parsedManifest.chunkCount !== 'number' ||
        typeof parsedManifest.completed !== 'boolean') {
      return NextResponse.json({ error: 'The saved voiceover job state is damaged. Start a new generation job.', code: 'JOB_STATE_INVALID' }, { status: 409 });
    }
    if (parsedManifest.fingerprint !== fingerprint || parsedManifest.chunkCount !== plan.chunks.length) {
      return NextResponse.json({
        error: 'This resume ID belongs to a different script or saved voice setup. Start a new generation job.',
        code: 'JOB_ID_MISMATCH',
      }, { status: 409 });
    }
    manifest = parsedManifest as unknown as StoredVoiceoverJob;
  } catch (error) {
    if (!(error instanceof Error && 'code' in error && error.code === 'ENOENT')) {
      return NextResponse.json({ error: 'Could not read the saved voiceover job state.', code: 'JOB_STATE_READ_FAILED' }, { status: 500 });
    }
    manifest = {
      version: 1,
      fingerprint,
      chunkCount: plan.chunks.length,
      completed: false,
      status: 'preparing',
      completedChunks: 0,
      currentChunkIndex: 0,
      message: 'Preparing optimized Gemini requests…',
      updatedAt: new Date().toISOString(),
    };
    await writeJsonAtomically(manifestPath, manifest);
  }

  if (manifest.completed) {
    await persistJobProgress(manifestPath, manifest, {
      status: 'saving',
      completedChunks: plan.chunks.length,
      currentChunkIndex: plan.chunks.length,
      message: 'Restoring the completed WAV and checking History…',
    });
    const savedFinal = await readValidWav(finalPath);
    if (savedFinal) {
      const assembled = assembleVoiceoverWav([{ kind: 'audio', wav: savedFinal }]);
      let priorHistory = await getVoiceoverHistoryEntry(jobId);
      let historySaved = Boolean(priorHistory);
      if (!priorHistory) {
        try {
          const pendingHistory = manifest.historyRecord ?? buildHistoryRecord({
            jobId,
            script,
            selectedProfileName: selectedName,
            profiles,
            url: '/uploads/audio/' + finalFilename,
            wavSize: savedFinal.length,
            durationSeconds: assembled.durationSeconds,
            wordCount: parsed.wordCount,
            plan,
            providerAttempts: 0,
            audioBlocks: 0,
            chunksReused: plan.chunks.length,
          });
          priorHistory = await saveVoiceoverHistoryEntry(pendingHistory);
          historySaved = true;
        } catch (error) {
          console.warn('[voiceover/production] history save failed:', error);
        }
      }
      if (historySaved && manifest.historyRecord) {
        delete manifest.historyRecord;
      }
      await persistJobProgress(manifestPath, manifest, {
        status: 'completed',
        completedChunks: plan.chunks.length,
        currentChunkIndex: plan.chunks.length,
        message: historySaved
          ? 'Voiceover is complete and saved to History.'
          : 'Voiceover audio is ready; History needs a retry.',
      });
      if (!suppliedJobId && historySaved) await rm(jobDirectory, { recursive: true, force: true });
      return NextResponse.json(successfulPayload(
        '/uploads/audio/' + finalFilename,
        savedFinal,
        assembled.durationSeconds,
        priorHistory?.wordCount ?? parsed.wordCount,
        plan,
        priorHistory?.providerAttempts ?? 0,
        priorHistory?.audioBlocks ?? 0,
        priorHistory?.chunksReused ?? plan.chunks.length,
        jobId,
        historySaved,
      ));
    }
    manifest.completed = false;
    delete manifest.durationSeconds;
    delete manifest.size;
    await writeJsonAtomically(manifestPath, manifest);
  }

  if (!manifest.completed) {
    await persistJobProgress(manifestPath, manifest, {
      status: 'preparing',
      completedChunks: 0,
      currentChunkIndex: 0,
      message: 'Checking previously completed audio chunks…',
    });
  }

  const chunkFiles = plan.chunks.map(chunk =>
    path.join(jobDirectory, 'chunk-' + String(chunk.index).padStart(4, '0') + '.wav'),
  );
  const savedChunkWavs: Buffer[] = new Array(plan.chunks.length);
  let completedChunks = 0;
  let chunksReused = 0;
  let providerAttempts = 0;
  let audioBlocks = 0;
  let requestMade = false;

  const markFailed = (message: string, currentChunkIndex: number) =>
    persistJobProgress(manifestPath, manifest, {
      status: 'failed',
      completedChunks,
      currentChunkIndex,
      message,
    });

  try {
    for (let index = 0; index < plan.chunks.length; index++) {
      const cached = await readValidWav(chunkFiles[index]);
      if (cached) {
        savedChunkWavs[index] = cached;
        completedChunks++;
        chunksReused++;
        await persistJobProgress(manifestPath, manifest, {
          status: 'preparing',
          completedChunks,
          currentChunkIndex: index + 1,
          message: 'Reusing saved audio chunk ' + (index + 1) + ' of ' + plan.chunks.length + '…',
        });
        continue;
      }

      if (requestMade && process.env.NODE_ENV !== 'test') {
        await persistJobProgress(manifestPath, manifest, {
          status: 'waiting',
          completedChunks,
          currentChunkIndex: index + 1,
          message: 'Waiting before Gemini request ' + (index + 1) + ' of ' + plan.chunks.length + '…',
        });
        // Keep requests spaced at the existing conservative project/key cadence.
        await new Promise(resolve => setTimeout(resolve, GEMINI_KEY_INTERVAL_MS));
      }
      await persistJobProgress(manifestPath, manifest, {
        status: 'generating',
        completedChunks,
        currentChunkIndex: index + 1,
        message: 'Gemini is generating audio chunk ' + (index + 1) + ' of ' + plan.chunks.length + '…',
      });
      const chunk = plan.chunks[index];
      const requestBody = speechRequestFromDialogueTurns(
        chunk.model,
        chunk.turns.map(turn => ({
          speaker: turn.speaker,
          text: turn.text,
          ...(turn.style ? { style: turn.style } : {}),
        })),
        chunk.speakers,
      );

      const pooled = await runGeminiKeyPool(async apiKey => {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 240_000);
        try {
          return await fetch('https://generativelanguage.googleapis.com/v1beta/interactions', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
            body: JSON.stringify(requestBody),
            signal: controller.signal,
          });
        } finally {
          clearTimeout(timer);
        }
      }, chunk.model);
      requestMade = true;
      providerAttempts += pooled.configured;

      if (!pooled.response) {
        const progress = resumeDetails(jobId, completedChunks, plan.chunks.length);
        if (pooled.configured === 0 && pooled.diagnostic &&
            [401, 403].includes(pooled.diagnostic.statusCode)) {
          await markFailed('Gemini rejected all configured account keys.', index + 1);
          return NextResponse.json({
            error: 'All configured Gemini account keys were rejected. Check the keys and model access in the home-page vault.',
            code: 'INVALID_GEMINI_KEYS',
            details: {
              model: chunk.model,
              statusCode: pooled.diagnostic.statusCode,
              providerStatus: pooled.diagnostic.providerStatus,
              providerMessage: pooled.diagnostic.message,
            },
            ...progress,
          }, { status: 502 });
        }
        if (pooled.configured === 0) {
          await markFailed('No Gemini API keys are configured.', index + 1);
          return NextResponse.json({
            error: 'Add a Gemini API key in the home-page vault or configure GEMINI_API_KEY.',
            code: 'NO_GEMINI_KEYS',
            ...progress,
          }, { status: 503 });
        }
        const unavailable = quotaError(pooled, chunk.model);
        await markFailed(unavailable.error, index + 1);
        return NextResponse.json({ ...unavailable, ...progress }, {
          status: 429,
          headers: { 'Retry-After': String(Math.max(1, Math.ceil(pooled.retryAfterMs / 1000))) },
        });
      }

      if (!pooled.response.ok) {
        const failureMessage = pooled.diagnostic?.message || 'Gemini could not generate this voiceover chunk.';
        await markFailed(failureMessage, index + 1);
        const details = pooled.diagnostic ? {
          model: chunk.model,
          statusCode: pooled.diagnostic.statusCode,
          providerStatus: pooled.diagnostic.providerStatus,
          quotaKind: pooled.diagnostic.quotaKind,
          quotaId: pooled.diagnostic.quotaId,
          quotaMetric: pooled.diagnostic.quotaMetric,
          providerMessage: pooled.diagnostic.message,
        } : { model: chunk.model, statusCode: pooled.response.status };
        return NextResponse.json({
          error: failureMessage,
          code: 'PROVIDER_FAILED',
          details,
          ...resumeDetails(jobId, completedChunks, plan.chunks.length),
        }, { status: 502 });
      }

      const body: unknown = await pooled.response.json();
      const wavBlocks = extractGeminiWavs(body);
      if (!wavBlocks.length) {
        await markFailed('Gemini returned no valid audio for chunk ' + (index + 1) + '.', index + 1);
        return NextResponse.json({
          error: 'Gemini returned no valid audio for chunk ' + (index + 1) + '. Completed chunks have been saved for retry.',
          code: 'INVALID_AUDIO',
          ...resumeDetails(jobId, completedChunks, plan.chunks.length),
        }, { status: 502 });
      }

      const chunkWav = assembleVoiceoverWav(wavBlocks.map(wav => ({ kind: 'audio' as const, wav }))).wav;
      await writeFileAtomically(chunkFiles[index], chunkWav);
      savedChunkWavs[index] = chunkWav;
      completedChunks++;
      audioBlocks += wavBlocks.length;
      await persistJobProgress(manifestPath, manifest, {
        status: 'preparing',
        completedChunks,
        currentChunkIndex: index + 1,
        message: 'Audio chunk ' + (index + 1) + ' of ' + plan.chunks.length + ' completed.',
      });
    }

    await persistJobProgress(manifestPath, manifest, {
      status: 'assembling',
      completedChunks,
      currentChunkIndex: plan.chunks.length,
      message: 'Combining the completed chunks into one WAV…',
    });
    const assembled = assembleVoiceoverWav(
      savedChunkWavs.map(wav => ({ kind: 'audio' as const, wav })),
    );
    await mkdir(audioDirectory, { recursive: true });
    await writeFileAtomically(finalPath, assembled.wav);
    manifest.completed = true;
    manifest.durationSeconds = assembled.durationSeconds;
    manifest.size = assembled.wav.length;
    // Store the exact metadata alongside the completed file so a retry can
    // repair a history-write failure without losing the original statistics.
    const completedHistory = buildHistoryRecord({
      jobId,
      script,
      selectedProfileName: selectedName,
      profiles,
      url: '/uploads/audio/' + finalFilename,
      wavSize: assembled.wav.length,
      durationSeconds: assembled.durationSeconds,
      wordCount: parsed.wordCount,
      plan,
      providerAttempts,
      audioBlocks,
      chunksReused,
    });
    manifest.historyRecord = completedHistory;
    await persistJobProgress(manifestPath, manifest, {
      status: 'saving',
      completedChunks,
      currentChunkIndex: plan.chunks.length,
      message: 'Saving the finished WAV and its History entry…',
    });

    // Persist a generation only after the complete final WAV exists.
    let historySaved = false;
    try {
      await saveVoiceoverHistoryEntry(completedHistory);
      historySaved = true;
    } catch (error) {
      // The WAV remains successful. Retrying the same ID repairs history from
      // the existing completed output without calling Gemini again.
      console.warn('[voiceover/production] history save failed:', error);
    }

    await Promise.all(chunkFiles.map(filename => rm(filename, { force: true })));
    if (historySaved) {
      delete manifest.historyRecord;
    }
    await persistJobProgress(manifestPath, manifest, {
      status: 'completed',
      completedChunks,
      currentChunkIndex: plan.chunks.length,
      message: historySaved
        ? 'Voiceover is complete and saved to History.'
        : 'Voiceover audio is ready; History needs a retry.',
    });
    if (!suppliedJobId && historySaved) await rm(jobDirectory, { recursive: true, force: true });

    return NextResponse.json(successfulPayload(
      '/uploads/audio/' + finalFilename,
      assembled.wav,
      assembled.durationSeconds,
      parsed.wordCount,
      plan,
      providerAttempts,
      audioBlocks,
      chunksReused,
      jobId,
      historySaved,
    ));
  } catch (error) {
    const timeout = error instanceof Error && error.name === 'AbortError';
    console.warn('[voiceover/production] synthesis', timeout ? 'timed out' : 'failed');
    const message = timeout
      ? 'Gemini voice generation timed out. Completed chunks have been saved; retry to resume.'
      : error instanceof Error && /WAV|audio format|voiceover is too large/i.test(error.message)
        ? error.message
        : 'Gemini could not finish the voiceover. Completed chunks have been saved when available; retry to resume.';
    await markFailed(message, Math.min(plan.chunks.length, completedChunks + 1)).catch(() => {});
    return NextResponse.json({
      error: message,
      code: timeout ? 'VOICEOVER_TIMEOUT' : 'VOICEOVER_FAILED',
      ...resumeDetails(jobId, completedChunks, plan.chunks.length),
    }, { status: 502 });
  } finally {
    await Promise.all([
      ...chunkFiles.map(filename => rm(filename + '.tmp', { force: true }).catch(() => {})),
      rm(finalPath + '.tmp', { force: true }).catch(() => {}),
    ]);
  }
  } finally {
    activeVoiceoverJobs.delete(jobId);
  }
}
