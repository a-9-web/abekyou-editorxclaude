import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { readFile, unlink } from 'node:fs/promises';
import path from 'node:path';
import { POST } from '@/app/api/voiceover/production/route';
import { POST as sceneProductionPOST } from '@/app/api/studio/voice-gemini-production/route';

function wave(seconds = 0.1) {
  const samples = Math.floor(seconds * 24000);
  const dataBytes = samples * 2;
  const buffer = Buffer.alloc(44 + dataBytes);
  buffer.write('RIFF', 0);
  buffer.writeUInt32LE(buffer.length - 8, 4);
  buffer.write('WAVE', 8);
  buffer.write('fmt ', 12);
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20);
  buffer.writeUInt16LE(1, 22);
  buffer.writeUInt32LE(24000, 24);
  buffer.writeUInt32LE(48000, 28);
  buffer.writeUInt16LE(2, 32);
  buffer.writeUInt16LE(16, 34);
  buffer.write('data', 36);
  buffer.writeUInt32LE(dataBytes, 40);
  return buffer;
}

const originalKey = process.env.GEMINI_API_KEY;
const provider = vi.fn();
async function call(input: unknown, url = 'http://localhost:3000/api/voiceover/production') {
  return POST(new NextRequest(url, {
    method: 'POST',
    body: JSON.stringify(input),
    headers: { 'content-type': 'application/json' },
  }));
}

async function callScene(input: unknown) {
  return sceneProductionPOST(new NextRequest(
    'http://localhost:3000/api/studio/voice-gemini-production',
    {
      method: 'POST',
      body: JSON.stringify(input),
      headers: { 'content-type': 'application/json' },
    },
  ));
}

beforeEach(() => {
  process.env.GEMINI_API_KEY = 'fake-voiceover-test-key';
  provider.mockReset();
  vi.stubGlobal('fetch', provider);
});

afterEach(() => {
  if (originalKey === undefined) delete process.env.GEMINI_API_KEY;
  else process.env.GEMINI_API_KEY = originalKey;
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('full-script Gemini voiceover production API', () => {
  it('generates speech sections, applies direction metadata, and inserts scripted pauses', async () => {
    const audio = wave();
    provider
      .mockResolvedValueOnce(new Response(JSON.stringify({
        steps: [{ type: 'model_output', content: [{ type: 'audio', data: audio.toString('base64') }] }],
      }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({
        steps: [{ type: 'model_output', content: [{ type: 'audio', data: audio.toString('base64') }] }],
      }), { status: 200 }));

    const response = await call({
      script: 'First line.\n---\n[VOICE: quieter and more intimate]\n*Then softly.*',
      style: 'Warm, grounded narrator',
      voice: 'Charon',
      model: 'gemini-3.8-flash-tts',
    });

    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.url).toMatch(/^\/uploads\/audio\/gemini-voiceover-[a-z0-9-]+\.wav$/i);
    expect(body.durationSeconds).toBeCloseTo(1.4, 3);
    expect(body.speechRequests).toBe(2);
    expect(provider).toHaveBeenCalledTimes(2);

    const firstRequest = JSON.parse(provider.mock.calls[0][1].body);
    const secondRequest = JSON.parse(provider.mock.calls[1][1].body);
    expect(firstRequest.input[0].content[0].text).toBe('First line.');
    expect(secondRequest.input[0].content[0].text).toBe('Then softly.');
    expect(secondRequest.input[0].content[0].annotations[0].style).toContain('quieter and more intimate');
    expect(secondRequest.input[0].content[0].annotations[0].style).toContain('Softer and more intimate');

    const saved = path.join(process.cwd(), 'public', body.url.slice(1));
    try {
      const output = await readFile(saved);
      expect(output.toString('ascii', 0, 4)).toBe('RIFF');
      expect(output.readUInt32LE(40)).toBe(67200);
    } finally {
      await unlink(saved).catch(() => {});
    }
  }, 15_000);

  it('passes native inline vocal tags to Gemini and maps STYLE to speech metadata', async () => {
    const audio = wave();
    provider.mockResolvedValueOnce(new Response(JSON.stringify({
      steps: [{ type: 'model_output', content: [{ type: 'audio', data: audio.toString('base64') }] }],
    }), { status: 200 }));

    const response = await call({
      script: '[STYLE: out of breath, labored]\nSo you sprint. <pant> You run past fatigue. <gasp>',
      style: 'Quiet, reflective narrator',
      voice: 'Charon',
      model: 'gemini-3.8-flash-tts',
    });

    expect(response.status).toBe(200);
    const requestBody = JSON.parse(provider.mock.calls[0][1].body);
    expect(requestBody.input[0].content[0].text).toBe('So you sprint. <pant> You run past fatigue. <gasp>');
    expect(requestBody.input[0].content[0].annotations[0].style).toContain('out of breath, labored');
    expect(requestBody.input[0].content[0].annotations[0].style).toContain('Quiet, reflective narrator');

    const body = await response.json();
    await unlink(path.join(process.cwd(), 'public', body.url.slice(1))).catch(() => {});
  }, 15_000);

  it('accepts long scripts and character directions and automatically splits narration', async () => {
    const audio = wave();
    provider
      .mockResolvedValueOnce(new Response(JSON.stringify({
        steps: [{ type: 'model_output', content: [{ type: 'audio', data: audio.toString('base64') }] }],
      }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({
        steps: [{ type: 'model_output', content: [{ type: 'audio', data: audio.toString('base64') }] }],
      }), { status: 200 }));

    const script = ('Long narration sentence. ').repeat(300);
    const style = ('A consistent, warm, expressive character voice. ').repeat(12);
    const response = await call({
      script,
      style,
      voice: 'Sulafat',
      model: 'gemini-3.8-flash-tts',
    });

    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.speechRequests).toBe(2);
    expect(provider).toHaveBeenCalledTimes(2);
    const combinedText = provider.mock.calls
      .map(call => JSON.parse(call[1].body).input[0].content[0].text)
      .join(' ');
    expect(combinedText).toBe(script.trim());
    const firstStyle = JSON.parse(provider.mock.calls[0][1].body)
      .input[0].content[0].annotations[0].style;
    expect(firstStyle).toContain(style.trim());

    const saved = path.join(process.cwd(), 'public', body.url.slice(1));
    await unlink(saved).catch(() => {});
  }, 15_000);

  it('splits long Studio scene narration and accepts expanded style directions', async () => {
    const audio = wave();
    provider
      .mockResolvedValueOnce(new Response(JSON.stringify({
        steps: [{ type: 'model_output', content: [{ type: 'audio', data: audio.toString('base64') }] }],
      }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({
        steps: [{ type: 'model_output', content: [{ type: 'audio', data: audio.toString('base64') }] }],
      }), { status: 200 }));

    const text = ('A longer scene narration sentence. ').repeat(250);
    const style = ('Keep the same established character identity and expressive delivery. ').repeat(10);
    const response = await callScene({
      text,
      style,
      voice: 'Sulafat',
      model: 'gemini-3.8-flash-tts',
    });

    expect(response.status).toBe(200);
    const body = await response.json();
    expect(provider).toHaveBeenCalledTimes(2);
    expect(body.durationSeconds).toBeCloseTo(0.2, 3);
    const requests = provider.mock.calls.map(call => JSON.parse(call[1].body));
    expect(requests.map(request => request.input[0].content[0].text).join(' ')).toBe(text.trim());
    expect(requests[0].input[0].content[0].annotations[0].style).toBe(style.trim());

    await unlink(path.join(process.cwd(), 'public', body.url.slice(1))).catch(() => {});
  }, 15_000);

  it('rejects a script without spoken narration without contacting Gemini', async () => {
    const response = await call({ script: '[SFX: thunder]', style: '', voice: 'Charon' });
    expect(response.status).toBe(400);
    expect(provider).not.toHaveBeenCalled();
  });

  it('is restricted to localhost', async () => {
    const response = await call({ script: 'Hello.' }, 'https://example.com/api/voiceover/production');
    expect(response.status).toBe(403);
    expect(provider).not.toHaveBeenCalled();
  });

  it('keeps a playable partial WAV and reports completed sections when a later section hits quota', async () => {
    const audio = wave();
    provider
      .mockResolvedValueOnce(new Response(JSON.stringify({
        steps: [{ type: 'model_output', content: [{ type: 'audio', data: audio.toString('base64') }] }],
      }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({
        error: {
          status: 'RESOURCE_EXHAUSTED',
          message: 'Per-minute request quota reached.',
          details: [
            { '@type': 'type.googleapis.com/google.rpc.RetryInfo', retryDelay: '286s' },
            { '@type': 'type.googleapis.com/google.rpc.QuotaFailure', violations: [{
              quotaId: 'GenerateRequestsPerMinutePerProjectPerModel-FreeTier',
              quotaMetric: 'generativelanguage.googleapis.com/generate_requests',
              description: 'Requests per minute per project per model.',
            }] },
          ],
        },
      }), { status: 429 }));

    const response = await call({
      script: 'First section.\n[VOICE: softer, more intimate]\nSecond section.',
      style: 'Warm narrator',
      voice: 'Charon',
      model: 'gemini-3.8-flash-tts',
    });
    expect(response.status).toBe(429);
    const body = await response.json();
    expect(body.code).toBe('RATE_LIMITED');
    expect(body.details.quotaKind).toBe('minute');
    expect(body.retryAfterMs).toBeGreaterThan(285_000);
    expect(body.retryAfterMs).toBeLessThanOrEqual(286_000);
    expect(body.completedSpeechRequests).toBe(1);
    expect(body.totalSpeechRequests).toBe(2);
    expect(body.partialUrl).toMatch(/^\/uploads\/audio\/gemini-voiceover-partial-[a-z0-9-]+\.wav$/i);

    const partialPath = path.join(process.cwd(), 'public', body.partialUrl.slice(1));
    try {
      const partial = await readFile(partialPath);
      expect(partial.toString('ascii', 0, 4)).toBe('RIFF');
      expect(body.partialDurationSeconds).toBeCloseTo(0.1, 3);
    } finally {
      await unlink(partialPath).catch(() => {});
    }
  }, 15_000);

});
