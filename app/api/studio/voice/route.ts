import { NextRequest, NextResponse } from 'next/server';
import { randomUUID } from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdir, stat, unlink, readFile } from 'node:fs/promises';
import path from 'node:path';
import { explainVoiceFailure } from '@/lib/studio/voice-errors';
import { EDGE_TTS_MAX_SEGMENT_CHARS } from '@/lib/studio/plan';
import { parseEdgeWordSubtitles } from '@/lib/studio/word-timings';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const run = promisify(execFile);
const VOICES = new Set([
  'en-US-AriaNeural', 'en-US-GuyNeural', 'en-US-JennyNeural',
  'en-US-ChristopherNeural', 'en-GB-SoniaNeural', 'en-GB-RyanNeural',
]);
let generating = false;

/**
 * Local-server Edge TTS integration. Does not call an LLM or any paid API.
 * Requires Python with 'edge-tts' installed; its online speech service still
 * needs Internet, and its availability is not guaranteed.
 */
export async function POST(request: NextRequest) {
  // Avoid exposing a publicly reachable unrestricted online TTS relay.
  const hostname = request.nextUrl.hostname.toLowerCase();
  if (!['localhost', '127.0.0.1', '::1'].includes(hostname)) {
    return NextResponse.json({ error: 'Voice generation is available on localhost only.' }, { status: 403 });
  }
  if (generating) return NextResponse.json({ error: 'Narration is already being generated. Try again in a moment.' }, { status: 429 });

  let body: unknown;
  try { body = await request.json(); }
  catch { return NextResponse.json({ error: 'Invalid JSON.' }, { status: 400 }); }
  if (body === null || typeof body !== 'object' || Array.isArray(body)) {
    return NextResponse.json({ error: 'Expected an object.' }, { status: 400 });
  }
  const input = body as Record<string, unknown>;
  const text = typeof input.text === 'string' ? input.text.trim() : '';
  const voice = typeof input.voice === 'string' ? input.voice : 'en-US-AriaNeural';
  if (!text || text.length > EDGE_TTS_MAX_SEGMENT_CHARS) {
    return NextResponse.json({ error: `One Edge TTS segment must contain 1–${EDGE_TTS_MAX_SEGMENT_CHARS} characters. Split longer narration before requesting audio.` }, { status: 400 });
  }
  if (!VOICES.has(voice)) return NextResponse.json({ error: 'Unsupported voice.' }, { status: 400 });

  generating = true;
  const filename = 'studio-' + randomUUID() + '.mp3';
  const outputDir = path.join(process.cwd(), 'public', 'uploads', 'audio');
  const outputPath = path.join(outputDir, filename);
  const subtitlePath = path.join(outputDir, filename.replace(/\.mp3$/, '.srt'));
  try {
    await mkdir(outputDir, { recursive: true });
    // Each argument is passed directly to Python, never to a shell.
    const python = process.env.EDGE_TTS_PYTHON || (process.platform === 'win32' ? 'python' : 'python3');
    // Current edge-tts CLI defaults to SentenceBoundary and removed the old
    // --words-in-cue flag. The Python bridge explicitly requests WordBoundary.
    const bridge = path.join(process.cwd(), 'scripts', 'edge_word_tts.py');
    await run(python, [bridge, '--voice', voice, '--text', text,
      '--write-media', outputPath, '--write-subtitles', subtitlePath], {
      timeout: 90000, maxBuffer: 128 * 1024, windowsHide: true,
    });
    const result = await stat(outputPath);
    if (result.size < 100) throw new Error('TTS did not create a usable audio file.');
    // Missing or malformed boundary metadata MUST NOT discard valid MP3 audio.
    // Do not retain extra caption files; Studio persists only the parsed data.
    const srt = await readFile(subtitlePath, 'utf8').catch(() => '');
    const words = parseEdgeWordSubtitles(srt);
    return NextResponse.json({ url: '/uploads/audio/' + filename, size: result.size,
      words, wordTimingStatus: words.length ? 'aligned' : 'unavailable' });
  } catch (error) {
    await unlink(outputPath).catch(() => {});
    // Never log execFile's error.message: it includes the full --text script.
    // The classifier reads only stderr/exit codes and returns safe guidance.
    const failure = explainVoiceFailure(error);
    console.warn('[studio/voice] TTS generation failed:', failure.code);
    return NextResponse.json(failure, { status: 503 });
  } finally {
    await unlink(subtitlePath).catch(() => {});
    generating = false;
  }
}
