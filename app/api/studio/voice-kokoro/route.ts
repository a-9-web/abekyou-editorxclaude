import { NextRequest, NextResponse } from 'next/server';
import { isLocalStudioRequest } from '@/lib/studio/local-access';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { randomUUID } from 'node:crypto';
import { mkdir, readFile, unlink } from 'node:fs/promises';
import path from 'node:path';
import { KOKORO_VOICES, MAX_PRODUCTION_VOICE_TEXT, wavDurationSeconds } from '@/lib/studio/production-voice';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
const run = promisify(execFile);
let active = false;

/**
 * Local CPU ONNX inference, with model files cached after their first download.
 * The output is measured from WAV PCM data; no model key or remote voice API.
 */
export async function POST(request: NextRequest) {
  if (!isLocalStudioRequest(request)) {
    return NextResponse.json({ error: 'Kokoro production synthesis is localhost-only.' }, { status: 403 });
  }
  let body: unknown;
  try { body = await request.json(); }
  catch { return NextResponse.json({ error: 'Invalid JSON.' }, { status: 400 }); }
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return NextResponse.json({ error: 'Expected a text/voice object.' }, { status: 400 });
  }
  const params = body as Record<string,unknown>;
  const text = typeof params.text === 'string' ? params.text.trim() : '';
  const voice = typeof params.voice === 'string' ? params.voice : 'af_heart';
  if (!text || text.length > MAX_PRODUCTION_VOICE_TEXT || !KOKORO_VOICES.some(v => v === voice)) {
    return NextResponse.json({ error: 'Choose a supported Kokoro voice and 1–3000 narration characters.' }, { status: 400 });
  }
  if (active) return NextResponse.json({ error: 'Kokoro CPU inference is already busy. Wait for the current scene.' }, { status: 429 });
  active = true;
  const dir = path.join(process.cwd(), 'public', 'uploads', 'audio');
  const filename = 'kokoro-' + randomUUID() + '.wav';
  const target = path.join(dir, filename);
  try {
    await mkdir(dir, { recursive: true });
    const node = process.execPath;
    await run(node, [path.join(process.cwd(), 'scripts', 'kokoro_voice.mjs'), voice, text, target], {
      timeout: 300_000, maxBuffer: 128 * 1024, windowsHide: true,
      env: { ...process.env, HF_HUB_DISABLE_TELEMETRY: '1' },
    });
    const wav = await readFile(target);
    const durationSeconds = wavDurationSeconds(wav);
    return NextResponse.json({ url: '/uploads/audio/' + filename, size: wav.length,
      durationSeconds, words: [], wordTimingStatus: 'estimated', provider: 'kokoro' });
  } catch (error) {
    await unlink(target).catch(() => {});
    const missing = error && typeof error === 'object' && 'code' in error && error.code === 'MODULE_NOT_FOUND';
    // execFile errors may embed the full --text argument; never log them.
    console.warn('[studio/kokoro] CPU synthesis failed', missing ? 'dependency missing' : 'worker failure');
    return NextResponse.json({
      error: 'Kokoro local inference failed. Run npm install, verify model-download access on first launch, allow several minutes for CPU inference, and check available RAM.',
      code: missing ? 'DEPENDENCY_MISSING' : 'KOKORO_FAILED',
    }, { status: 503 });
  } finally { active = false; }
}
