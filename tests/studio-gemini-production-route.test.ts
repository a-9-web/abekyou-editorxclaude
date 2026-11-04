import { describe, expect, it, vi, afterEach, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';
import { readFile, unlink } from 'node:fs/promises';
import path from 'node:path';
import { POST } from '@/app/api/studio/voice-gemini-production/route';

function wave(seconds = 1) {
  const samples = Math.floor(seconds * 24_000);
  const buffer = Buffer.alloc(44 + samples * 2);
  buffer.write('RIFF', 0);
  buffer.writeUInt32LE(buffer.length - 8, 4);
  buffer.write('WAVE', 8);
  buffer.write('fmt ', 12);
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20);
  buffer.writeUInt16LE(1, 22);
  buffer.writeUInt32LE(24_000, 24);
  buffer.writeUInt32LE(48_000, 28);
  buffer.writeUInt16LE(2, 32);
  buffer.writeUInt16LE(16, 34);
  buffer.write('data', 36);
  buffer.writeUInt32LE(samples * 2, 40);
  return buffer;
}
function interactionAudio(audio: Buffer) {
  return { steps: [{ type: 'model_output', content: [{ type: 'audio', data: audio.toString('base64') }] }] };
}
const originalKey = process.env.GEMINI_API_KEY;
const provider = vi.fn();
let fakeNow = 40_000;
const query = { text: 'Hello story.', style: 'Calm, warm, restrained', voice: 'Kore', model: 'gemini-3.8-flash-tts' };
async function call(input: unknown) {
  return POST(new NextRequest('http://localhost:3000/api/studio/voice-gemini-production', {
    method: 'POST', body: JSON.stringify(input), headers: { 'content-type': 'application/json' },
  }));
}
beforeEach(() => {
  process.env.GEMINI_API_KEY = 'fake-unit-key';
  fakeNow += 30_000;
  vi.spyOn(Date, 'now').mockReturnValue(fakeNow);
  provider.mockReset();
  vi.stubGlobal('fetch', provider);
});
afterEach(() => {
  if (originalKey === undefined) delete process.env.GEMINI_API_KEY;
  else process.env.GEMINI_API_KEY = originalKey;
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('Gemini 3.8 Flash TTS full-scene production API', () => {
  it('sends scene narration using Interactions metadata and writes a measured WAV', async () => {
    const audio = wave(1.5);
    provider.mockResolvedValueOnce(new Response(JSON.stringify(interactionAudio(audio)), { status: 200 }));
    const response = await call(query);
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.url).toMatch(/^\/uploads\/audio\/gemini-production-[a-z0-9-]+\.wav$/i);
    expect(body.durationSeconds).toBe(1.5);
    expect(body.wordTimingStatus).toBe('estimated');
    const [url, init] = provider.mock.calls[0];
    expect(url).toBe('https://generativelanguage.googleapis.com/v1beta/interactions');
    const remote = JSON.parse(init.body);
    expect(remote.input[0].content[0]).toMatchObject({
      type: 'text', text: query.text,
      annotations: [{ type: 'speech_metadata', style: query.style }],
    });
    expect(remote.generation_config.speech_config).toEqual([{ voice: 'Kore' }]);
    const stored = path.join(process.cwd(), 'public', body.url.slice(1));
    try { expect(await readFile(stored)).toEqual(audio); }
    finally { await unlink(stored); }
  });
  it('rejects an unsupported voice without consuming API quota', async () => {
    const bad = await call({ ...query, voice: 'NotAGeminiVoice' });
    expect(bad.status).toBe(400);
    expect(provider).not.toHaveBeenCalled();
  });
  it('does not save a corrupt upstream WAV response', async () => {
    provider.mockResolvedValueOnce(new Response(JSON.stringify({
      steps: [{ type: 'model_output', content: [{ type: 'audio', data: Buffer.alloc(60).toString('base64') }] }],
    }), { status: 200 }));
    const response = await call({ ...query, text: 'Different from cached script.' });
    expect(response.status).toBe(502);
    expect((await response.json()).code).toBe('INVALID_AUDIO');
  });
});
