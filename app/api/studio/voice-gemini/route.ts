import { NextRequest, NextResponse } from 'next/server';
import { mkdir, stat, writeFile } from 'node:fs/promises';
import { randomUUID, createHash } from 'node:crypto';
import path from 'node:path';
import { GEMINI_VOICE_MODELS, GEMINI_PREBUILT_VOICES, speechRequest, extractGeminiWav, type GeminiVoiceModel } from '@/lib/studio/gemini-voice';
import { runGeminiKeyPool } from '@/lib/studio/gemini-key-vault';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
const samples = new Map<string, { url: string; expires: number }>();

/**
 * Short sample only — A/B audition against Edge TTS before adopting a provider.
 * No call is made until the user clicks the corresponding button.
 * Gemini 3.8 uses the Interactions API and returns WAV with a RIFF header.
 */
export async function POST(request: NextRequest) {
  if (!['localhost','127.0.0.1','::1'].includes(request.nextUrl.hostname.toLowerCase())) {
    return NextResponse.json({ error: 'Localhost only.' }, { status: 403 });
  }
  let body: unknown;
  try { body = await request.json(); }
  catch { return NextResponse.json({ error: 'Invalid JSON.' }, { status: 400 }); }
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return NextResponse.json({ error: 'Expected a voice test request.' }, { status: 400 });
  }
  const b = body as Record<string, unknown>;
  const text = typeof b.text === 'string' ? b.text.trim() : '';
  const style = typeof b.style === 'string' ? b.style.trim() : '';
  const voice = typeof b.voice === 'string' ? b.voice : 'Kore';
  const model = typeof b.model === 'string' ? b.model : 'gemini-3.8-flash-tts';
  if (!text || text.length > 500 || style.length > 400 ||
      !GEMINI_VOICE_MODELS.some(m => m === model) || !GEMINI_PREBUILT_VOICES.some(v => v === voice)) {
    return NextResponse.json({ error: 'Short test requires 1–500 text characters, up to 400 style characters, and a supported voice/model.' }, { status: 400 });
  }
  const id = createHash('sha256').update(JSON.stringify([text, style, voice, model])).digest('hex');
  const prior = samples.get(id);
  if (prior && prior.expires > Date.now()) {
    const f = path.join(process.cwd(),'public',prior.url.slice(1));
    if (await stat(f).then(s => s.isFile()).catch(() => false)) return NextResponse.json({ url: prior.url, cached: true });
  }
  try {

    const pooled=await runGeminiKeyPool(async apiKey=>{
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 65000);
      try {
        return await fetch('https://generativelanguage.googleapis.com/v1beta/interactions', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
          body: JSON.stringify(speechRequest(model as GeminiVoiceModel, text, style, voice)),
          signal: controller.signal,
        });
      }finally{clearTimeout(timer);}
    });
    if(!pooled.response){
      const seconds=Math.ceil(pooled.retryAfterMs/1000);
      return NextResponse.json({
        error:pooled.configured===0?'Configure a Gemini API key using the Studio key vault or GEMINI_API_KEY.':
          'No Gemini key is ready. Retry after '+seconds+' seconds.',
        code:pooled.configured===0?'NO_GEMINI_KEYS':'RATE_LIMITED',
        retryAfterMs:pooled.retryAfterMs,
      },{status:pooled.configured===0?503:429,
        headers:pooled.configured===0?undefined:{'Retry-After':String(seconds)}});
    }
    const response=pooled.response;
    if (!response.ok) {
      const code = response.status;
      const error = code === 429 ? 'Gemini TTS free-tier rate limit exceeded; wait and retry.' :
        code === 404 ? 'Gemini TTS model unavailable on this API key/project.' :
        code === 403 || code === 401 ? 'Gemini TTS permission denied; verify key, regional eligibility and model access.' :
        'Gemini TTS request failed (HTTP ' + code + ').';
      return NextResponse.json({ error }, { status: 502 });
    }
    const json: unknown = await response.json();
    const wav = extractGeminiWav(json);
    if (!wav) {
      return NextResponse.json({ error: 'Gemini TTS did not return a valid WAV sample. No audio was saved.' }, { status: 502 });
    }
    const filename = 'gemini-sample-' + randomUUID() + '.wav';
    const dir = path.join(process.cwd(),'public','uploads','audio');
    await mkdir(dir, { recursive: true });
    await writeFile(path.join(dir,filename),wav);
    const url = '/uploads/audio/' + filename;
    samples.set(id, { url, expires: Date.now() + 60 * 60 * 1000 });
    if (samples.size > 8) samples.delete(samples.keys().next().value!);
    return NextResponse.json({ url, bytes: wav.length, cached: false });
  } catch (err) {
    console.warn('[studio/voice-gemini] sample failed:', err instanceof Error ? err.name : 'UNKNOWN');
    return NextResponse.json({ error: 'Gemini TTS sample failed or timed out. Try a shorter sentence or a different model.' }, { status: 502 });
  }
}
