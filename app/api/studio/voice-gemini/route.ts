import { NextRequest, NextResponse } from 'next/server';
import { isLocalStudioRequest } from '@/lib/studio/local-access';
import { mkdir, stat, writeFile } from 'node:fs/promises';
import { randomUUID, createHash } from 'node:crypto';
import path from 'node:path';
import { GEMINI_VOICE_MODELS, GEMINI_PREBUILT_VOICES, speechRequest, extractGeminiWav, type GeminiVoiceModel } from '@/lib/studio/gemini-voice';
import { runGeminiKeyPool } from '@/lib/studio/gemini-key-vault';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
const samples = new Map<string, { url: string; expires: number }>();

/**
 * Short Gemini TTS audition. Successful identical samples are cached to avoid repeat requests.
 * No call is made until the user clicks the corresponding button.
 * Gemini 3.8 uses the Interactions API and returns WAV with a RIFF header.
 */
export async function POST(request: NextRequest) {
  if (!isLocalStudioRequest(request)) {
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
  if (!text || text.length > 500 ||
      !GEMINI_VOICE_MODELS.some(m => m === model) || !GEMINI_PREBUILT_VOICES.some(v => v === voice)) {
    return NextResponse.json({ error: 'Provide a short test sentence and a supported Gemini voice/model.' }, { status: 400 });
  }
  const id = createHash('sha256').update(JSON.stringify([text, style, voice, model])).digest('hex');
  const prior = samples.get(id);
  if (prior && prior.expires > Date.now()) {
    const f = path.join(process.cwd(),'public',prior.url.slice(1));
    if (await stat(f).then(s => s.isFile()).catch(() => false)) return NextResponse.json({ url: prior.url, cached: true });
  }
  try {

    let pooled: Awaited<ReturnType<typeof runGeminiKeyPool>>;
    while (true) {
      pooled = await runGeminiKeyPool(async apiKey=>{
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
      }, model);
      if (pooled.response || pooled.configured === 0 || pooled.diagnostic || pooled.retryAfterMs > 120_000) break;
      await new Promise(resolve => setTimeout(resolve, Math.max(250, pooled.retryAfterMs + 50)));
    }
    if(!pooled.response){
      if(pooled.configured===0 && pooled.diagnostic && [401,403].includes(pooled.diagnostic.statusCode)){
        return NextResponse.json({
          error:'All configured Gemini keys were rejected. Check the credentials and model access in the home-page vault.',
          code:'INVALID_GEMINI_KEYS',
          details:{
            model,statusCode:pooled.diagnostic.statusCode,providerStatus:pooled.diagnostic.providerStatus,
            providerMessage:pooled.diagnostic.message,
          },
        },{status:502});
      }
      const seconds=Math.max(1,Math.ceil(pooled.retryAfterMs/1000));
      const diagnostic=pooled.diagnostic;
      const reason=diagnostic?.quotaKind==='daily'?'The daily project quota for this model has been exhausted.':
        diagnostic?.quotaKind==='minute'?'The per-minute project quota for this model has been reached.':
        'No configured Gemini key is currently available for this model.';
      return NextResponse.json({
        error:pooled.configured===0?'Configure a Gemini key in the home-page vault or GEMINI_API_KEY.':
          reason+' Retry after '+seconds+' seconds.',
        code:pooled.configured===0?'NO_GEMINI_KEYS':diagnostic?.quotaKind==='daily'?'DAILY_QUOTA_EXHAUSTED':'RATE_LIMITED',
        retryAfterMs:pooled.retryAfterMs,
        ...(diagnostic?{details:{
          model,statusCode:diagnostic.statusCode,providerStatus:diagnostic.providerStatus,
          quotaKind:diagnostic.quotaKind,quotaId:diagnostic.quotaId,quotaMetric:diagnostic.quotaMetric,
          cooldownUntil:diagnostic.cooldownUntil,providerMessage:diagnostic.message,
        }}:{}),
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
