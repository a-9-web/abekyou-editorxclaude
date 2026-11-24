import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { readFile, rm, unlink } from 'node:fs/promises';
import path from 'node:path';
import { POST } from '@/app/api/voiceover/production/route';
import { POST as sceneProductionPOST } from '@/app/api/studio/voice-gemini-production/route';
import { GET as voiceoverHistoryGET } from '@/app/api/voiceover/history/route';

function wave(seconds = 0.1) {
  const samples = Math.floor(seconds * 24_000);
  const dataBytes = samples * 2;
  const buffer = Buffer.alloc(44 + dataBytes);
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
  buffer.writeUInt32LE(dataBytes, 40);
  return buffer;
}
function interactionAudio(audio: Buffer) {
  return { steps: [{ type: 'model_output', content: [{ type: 'audio', data: audio.toString('base64') }] }] };
}

const originalKey = process.env.GEMINI_API_KEY;
const provider = vi.fn();
let fakeNow = Date.now();
async function call(input: unknown, url = 'http://localhost:3000/api/voiceover/production') {
  return POST(new NextRequest(url, {
    method: 'POST', body: JSON.stringify(input), headers: { 'content-type': 'application/json' },
  }));
}
async function callScene(input: unknown) {
  return sceneProductionPOST(new NextRequest('http://localhost:3000/api/studio/voice-gemini-production', {
    method: 'POST', body: JSON.stringify(input), headers: { 'content-type': 'application/json' },
  }));
}

async function readHistory(id?: string) {
  const suffix = id ? '?id=' + encodeURIComponent(id) : '';
  return voiceoverHistoryGET(new NextRequest('http://localhost:3000/api/voiceover/history' + suffix));
}

beforeEach(() => {
  fakeNow += 30_000;
  vi.spyOn(Date, 'now').mockImplementation(() => fakeNow);
  process.env.GEMINI_API_KEY = 'fake-voiceover-test-key';
  provider.mockReset();
  vi.stubGlobal('fetch', provider);
});
afterEach(async () => {
  if (originalKey === undefined) delete process.env.GEMINI_API_KEY;
  else process.env.GEMINI_API_KEY = originalKey;
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  await rm(path.join(process.cwd(), '.studio-private', 'voiceover-history.json'), { force: true }).catch(() => {});
});

describe('full-script Gemini voiceover production API', () => {
  it('generates the complete narration in one Interactions request with styled turns and inline pauses', async () => {
    const firstTurn = wave(0.1);
    const secondTurn = wave(0.2);
    provider.mockResolvedValueOnce(new Response(JSON.stringify({
      steps: [{
        type: 'model_output',
        content: [
          { type: 'audio', data: firstTurn.toString('base64') },
          { type: 'audio', data: secondTurn.toString('base64') },
        ],
      }],
    }), { status: 200 }));

    const response = await call({
      script: 'First line.\n---\n[STYLE: quieter and more intimate]\n*Then softly.*',
      style: 'Warm, grounded narrator',
      voice: 'Charon',
      model: 'gemini-3.8-flash-tts',
    });

    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.url).toMatch(/^\/uploads\/audio\/gemini-voiceover-[a-z0-9-]+\.wav$/i);
    expect(body.durationSeconds).toBeCloseTo(0.3, 3);
    expect(body.audioBlocks).toBe(2);
    expect(body.speechRequests).toBe(1);
    expect(body.speechParts).toBe(2);
    expect(body.providerAttempts).toBe(1);
    expect(provider).toHaveBeenCalledTimes(1);

    const [url, init] = provider.mock.calls[0];
    expect(url).toBe('https://generativelanguage.googleapis.com/v1beta/interactions');
    const requestBody = JSON.parse(init.body);
    expect(requestBody.model).toBe('gemini-3.8-flash-tts');
    expect(requestBody.input).toHaveLength(1);
    expect(requestBody.input[0].type).toBe('user_input');
    expect(requestBody.input[0].content[0]).toMatchObject({
      type: 'text', text: 'First line. <long pause>',
    });
    expect(requestBody.input[0].content[0].annotations[0]).toMatchObject({
      type: 'speech_metadata',
    });
    expect(requestBody.input[0].content[0].annotations[0].style).toContain('Warm, grounded narrator');
    expect(requestBody.input[0].content[0].annotations[0].style).toContain(
      'Preserve the selected character voice identity, accent, pitch range, and vocal timbre.',
    );
    expect(requestBody.input[0].content[1].text).toBe('Then softly.');
    expect(requestBody.input[0].content[1].annotations[0].style).toContain('quieter and more intimate');
    expect(requestBody.input[0].content[1].annotations[0].style).toContain(
      'Use a softer, more intimate register without changing the character voice.',
    );
    expect(requestBody.response_format).toEqual({ type: 'audio' });
    expect(requestBody.generation_config.speech_config).toEqual([{ voice: 'Charon' }]);

    const saved = path.join(process.cwd(), 'public', body.url.slice(1));
    try {
      const output = await readFile(saved);
      expect(output.toString('ascii', 0, 4)).toBe('RIFF');
      expect(output.readUInt32LE(40)).toBe(14_400);
    } finally {
      await unlink(saved).catch(() => {});
    }
  }, 15_000);

  it('preserves inline vocal tags and maps STYLE to sustained speech metadata', async () => {
    const audio = wave();
    provider.mockResolvedValueOnce(new Response(JSON.stringify(interactionAudio(audio)), { status: 200 }));

    const response = await call({
      script: '[STYLE: out of breath, labored]\nSo you sprint. <pant> You run past fatigue. <gasp>',
      style: 'Quiet, reflective narrator',
      voice: 'Charon',
      model: 'gemini-3.8-flash-tts',
    });

    expect(response.status).toBe(200);
    const requestBody = JSON.parse(provider.mock.calls[0][1].body);
    expect(provider).toHaveBeenCalledTimes(1);
    expect(requestBody.input[0].content).toHaveLength(1);
    expect(requestBody.input[0].content[0].text).toBe('So you sprint. <pant> You run past fatigue. <gasp>');
    expect(requestBody.input[0].content[0].annotations[0].style).toContain('out of breath, labored');
    expect(requestBody.input[0].content[0].annotations[0].style).toContain('Quiet, reflective narrator');

    const body = await response.json();
    await unlink(path.join(process.cwd(), 'public', body.url.slice(1))).catch(() => {});
  }, 15_000);

  it('keeps a 500–1,000 word narration in one optimized request while preserving every split turn', async () => {
    const audio = wave();
    provider.mockResolvedValueOnce(new Response(JSON.stringify(interactionAudio(audio)), { status: 200 }));
    const script = ('Long narration sentence. ').repeat(180);
    const style = ('A consistent, warm, expressive character voice. ').repeat(4);

    const response = await call({ script, style, voice: 'Sulafat', model: 'gemini-3.8-flash-tts' });
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.wordCount).toBeGreaterThan(500);
    expect(body.speechRequests).toBe(1);
    expect(body.speechParts).toBeGreaterThan(1);
    expect(body.providerAttempts).toBe(1);
    expect(provider).toHaveBeenCalledTimes(1);
    const requestBody = JSON.parse(provider.mock.calls[0][1].body);
    expect(requestBody.input[0].content.map((turn: { text: string }) => turn.text).join(' ')).toBe(script.trim());
    expect(requestBody.input[0].content[0].annotations[0].style).toContain(style.trim());
    await unlink(path.join(process.cwd(), 'public', body.url.slice(1))).catch(() => {});
  }, 15_000);

  it('uses the same Interactions request and response format for Studio scene narration', async () => {
    const audio = wave();
    provider.mockResolvedValueOnce(new Response(JSON.stringify(interactionAudio(audio)), { status: 200 }));
    const response = await callScene({
      text: 'A scene narration that should produce one audio file.',
      style: 'Warm, steady documentary delivery',
      voice: 'Sulafat',
      model: 'gemini-3.8-flash-tts',
    });
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(provider).toHaveBeenCalledTimes(1);
    expect(provider.mock.calls[0][0]).toBe('https://generativelanguage.googleapis.com/v1beta/interactions');
    const requestBody = JSON.parse(provider.mock.calls[0][1].body);
    expect(requestBody.input[0].content[0].text).toBe('A scene narration that should produce one audio file.');
    expect(requestBody.input[0].content[0].annotations[0].style).toBe('Warm, steady documentary delivery');
    await unlink(path.join(process.cwd(), 'public', body.url.slice(1))).catch(() => {});
  }, 15_000);

  it('rejects a VOICE name that does not match a saved profile before contacting Gemini', async () => {
    const response = await call({
      script: '[VOICE: Narrator] Hello. [VOICE: Voicemail] This is a reminder.',
      style: 'Warm narrator',
      voice: 'Charon',
      model: 'gemini-3.8-flash-tts',
      savedProfileNames: ['Narrator', 'Joe', 'Friend', 'Voicemaile'],
      selectedProfileName: 'Narrator',
    });
    expect(response.status).toBe(422);
    const body = await response.json();
    expect(body.code).toBe('MISSING_VOICE_PROFILES');
    expect(body.missingCharacters).toEqual(['Voicemail']);
    expect(provider).not.toHaveBeenCalled();
  });

  it('generates a two-character dialogue chunk with both saved voices and ordered speaker annotations', async () => {
    const audio = wave();
    provider.mockResolvedValueOnce(new Response(JSON.stringify(interactionAudio(audio)), { status: 200 }));
    const response = await call({
      script: '[VOICE: Narrator] Hello. [VOICE: Friend] Hi. [VOICE: Narrator] Let us go.',
      voiceProfiles: [
        { name: 'Narrator', model: 'gemini-3.8-flash-tts', voice: 'Charon', style: 'Warm narrator' },
        { name: 'Friend', model: 'gemini-3.8-flash-tts', voice: 'Kore', style: 'Bright, friendly voice' },
      ],
      selectedProfileName: 'Narrator',
      jobId: 'b5f3e8f1-94fc-4b3c-8d31-6c14c04dc351',
    });
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.speechRequests).toBe(1);
    expect(body.historySaved).toBe(true);
    expect(body.historyId).toBe(body.resumeJobId);
    expect(body.chunkPlan[0].speakers).toEqual(['Narrator', 'Friend']);

    const historyResponse = await readHistory(body.historyId);
    expect(historyResponse.status).toBe(200);
    const historyBody = await historyResponse.json();
    expect(historyBody.record).toMatchObject({
      id: body.historyId,
      script: '[VOICE: Narrator] Hello. [VOICE: Friend] Hi. [VOICE: Narrator] Let us go.',
      selectedProfileName: 'Narrator',
      outputUrl: body.url,
      speechRequests: 1,
    });
    expect(historyBody.record.voiceProfiles.map((profile: { name: string }) => profile.name))
      .toEqual(['Narrator', 'Friend']);
    const requestBody = JSON.parse(provider.mock.calls[0][1].body);
    expect(requestBody.generation_config.speech_config).toEqual({
      speakers: [
        { speaker: 'Narrator', voice: 'Charon' },
        { speaker: 'Friend', voice: 'Kore' },
      ],
    });
    expect(requestBody.input[0].content.map((turn: { annotations: Array<{ speaker: string }> }) =>
      turn.annotations[0].speaker,
    )).toEqual(['Narrator', 'Friend', 'Narrator']);
    expect(requestBody.generation_config.speech_config).not.toHaveProperty('mode');
    await unlink(path.join(process.cwd(), 'public', body.url.slice(1))).catch(() => {});
    await rm(path.join(process.cwd(), '.studio-private', 'voiceover-jobs', body.resumeJobId), {
      recursive: true, force: true,
    }).catch(() => {});
  }, 15_000);

  it('optimizes four-character dialogue into three ordered requests and resumes completed chunks after quota failure', async () => {
    const script =
      '[VOICE: Narrator] Opening. ' +
      '[VOICE: Voicemail] Leave a message. ' +
      '[VOICE: Narrator] He listened. ' +
      '[VOICE: Friend] Hey Joe. ' +
      '[VOICE: Joe] What? ' +
      '[VOICE: Friend] Nothing. ' +
      '[VOICE: Narrator] The end.';
    const voiceProfiles = [
      { name: 'Narrator', model: 'gemini-3.8-flash-tts', voice: 'Charon', style: 'Warm narrator' },
      { name: 'Voicemail', model: 'gemini-3.8-flash-tts', voice: 'Kore', style: 'Filtered recorded voice' },
      { name: 'Joe', model: 'gemini-3.8-flash-tts', voice: 'Puck', style: 'Casual, surprised voice' },
      { name: 'Friend', model: 'gemini-3.8-flash-tts', voice: 'Aoede', style: 'Friendly conversational voice' },
    ];
    const jobId = '7d6a4b9e-6413-4f12-94ca-6c239e9a4a51';
    const input = { script, voiceProfiles, selectedProfileName: 'Narrator', jobId };
    const quotaResponse = () => new Response(JSON.stringify({
      error: {
        status: 'RESOURCE_EXHAUSTED',
        message: 'Per-minute request quota reached.',
        details: [
          { '@type': 'type.googleapis.com/google.rpc.RetryInfo', retryDelay: '30s' },
          { '@type': 'type.googleapis.com/google.rpc.QuotaFailure', violations: [{
            quotaId: 'GenerateRequestsPerMinutePerProjectPerModel-FreeTier',
            quotaMetric: 'generativelanguage.googleapis.com/generate_requests',
            description: 'Requests per minute per project and model.',
          }] },
        ],
      },
    }), { status: 429 });

    provider
      .mockImplementationOnce(async () => {
        fakeNow += 20_500;
        return new Response(JSON.stringify(interactionAudio(wave())), { status: 200 });
      })
      .mockImplementationOnce(async () => {
        fakeNow += 20_500;
        return quotaResponse();
      });

    const firstAttempt = await call(input);
    expect(firstAttempt.status).toBe(429);
    const failed = await firstAttempt.json();
    expect(failed.completedChunks).toBe(1);
    expect(failed.chunkCount).toBe(3);
    expect(failed.resumeJobId).toBe(jobId);

    const firstChunkRequest = JSON.parse(provider.mock.calls[0][1].body);
    expect(firstChunkRequest.input[0].content.map((turn: { annotations: Array<{ speaker: string }> }) =>
      turn.annotations[0].speaker,
    )).toEqual(['Narrator', 'Voicemail', 'Narrator']);
    expect(JSON.parse(provider.mock.calls[1][1].body).input[0].content.map(
      (turn: { annotations: Array<{ speaker: string }> }) => turn.annotations[0].speaker,
    )).toEqual(['Friend', 'Joe', 'Friend']);

    // Advance beyond the quota cooldown before retrying. The first audio chunk
    // is already persisted and must not be requested a second time.
    fakeNow += 60_000;
    provider
      .mockImplementationOnce(async () => {
        fakeNow += 20_500;
        return new Response(JSON.stringify(interactionAudio(wave())), { status: 200 });
      })
      .mockImplementationOnce(async () => {
        fakeNow += 20_500;
        return new Response(JSON.stringify(interactionAudio(wave())), { status: 200 });
      });

    const resumed = await call({ ...input, jobId: failed.resumeJobId });
    expect(resumed.status).toBe(200);
    const complete = await resumed.json();
    expect(complete.speechRequests).toBe(3);
    expect(complete.chunkPlan.map((chunk: { speakers: string[] }) => chunk.speakers)).toEqual([
      ['Narrator', 'Voicemail'],
      ['Friend', 'Joe'],
      ['Narrator'],
    ]);
    expect(complete.chunksReused).toBe(1);
    expect(provider).toHaveBeenCalledTimes(4);

    const resumedChunkRequest = JSON.parse(provider.mock.calls[2][1].body);
    expect(resumedChunkRequest.input[0].content.map((turn: { annotations: Array<{ speaker: string }> }) =>
      turn.annotations[0].speaker,
    )).toEqual(['Friend', 'Joe', 'Friend']);
    const finalChunkRequest = JSON.parse(provider.mock.calls[3][1].body);
    expect(finalChunkRequest.generation_config.speech_config).toEqual([{ voice: 'Charon' }]);

    const outputPath = path.join(process.cwd(), 'public', complete.url.slice(1));
    try {
      const output = await readFile(outputPath);
      expect(output.toString('ascii', 0, 4)).toBe('RIFF');
      expect(complete.durationSeconds).toBeCloseTo(0.3, 3);
    } finally {
      await unlink(outputPath).catch(() => {});
      await rm(path.join(process.cwd(), '.studio-private', 'voiceover-jobs', jobId), {
        recursive: true, force: true,
      }).catch(() => {});
    }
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
  it('blocks an indivisible turn whose saved voice style alone exceeds the per-request safety budget', async () => {
    const response = await call({
      script: 'A short spoken line.',
      style: 'x'.repeat(30_000),
      voice: 'Charon',
      model: 'gemini-3.8-flash-tts',
    });
    expect(response.status).toBe(413);
    expect((await response.json()).code).toBe('UNSPLITTABLE_DIALOGUE_TURN');
    expect(provider).not.toHaveBeenCalled();
  });
  it('reports structured quota cooldowns for the single complete request', async () => {
    provider.mockResolvedValueOnce(new Response(JSON.stringify({
      error: {
        status: 'RESOURCE_EXHAUSTED',
        message: 'Per-minute request quota reached.',
        details: [
          { '@type': 'type.googleapis.com/google.rpc.RetryInfo', retryDelay: '286s' },
          { '@type': 'type.googleapis.com/google.rpc.QuotaFailure', violations: [{
            quotaId: 'GenerateRequestsPerMinutePerProjectPerModel-FreeTier',
            quotaMetric: 'generativelanguage.googleapis.com/generate_requests',
            description: 'Requests per minute per project and model.',
          }] },
        ],
      },
    }), { status: 429 }));

    const response = await call({
      script: 'First section.\n[STYLE: softer, more intimate]\nSecond section.',
      style: 'Warm narrator', voice: 'Charon', model: 'gemini-3.8-flash-tts',
    });
    expect(response.status).toBe(429);
    const body = await response.json();
    expect(body.code).toBe('RATE_LIMITED');
    expect(body.details.quotaKind).toBe('minute');
    expect(body.retryAfterMs).toBeGreaterThan(285_000);
    expect(body.retryAfterMs).toBeLessThanOrEqual(286_000);
    expect(body.partialUrl).toBeUndefined();
    expect(provider).toHaveBeenCalledTimes(1);
  }, 15_000);

  it('rejects a duplicate concurrent request for the same job without spending another Gemini request', async () => {
    const jobId = 'b82e6a11-2fa5-4fc0-904e-5ad8bbf7342a';
    const input = {
      script: 'A single saved narration job.',
      voiceProfiles: [{
        name: 'Narrator',
        model: 'gemini-3.8-flash-tts',
        voice: 'Charon',
        style: 'Warm narrator',
      }],
      selectedProfileName: 'Narrator',
      jobId,
    };

    let resolveProvider!: (response: Response) => void;
    const pendingProviderResponse = new Promise<Response>(resolve => {
      resolveProvider = resolve;
    });
    provider.mockReturnValueOnce(pendingProviderResponse);

    const firstRequest = call(input);
    for (let attempt = 0; attempt < 100 && provider.mock.calls.length === 0; attempt++) {
      await new Promise(resolve => setTimeout(resolve, 10));
    }
    expect(provider).toHaveBeenCalledTimes(1);

    const duplicate = await call(input);
    expect(duplicate.status).toBe(409);
    expect((await duplicate.json()).code).toBe('JOB_ALREADY_RUNNING');

    resolveProvider(new Response(JSON.stringify(interactionAudio(wave())), { status: 200 }));
    const firstResponse = await firstRequest;
    expect(firstResponse.status).toBe(200);
    const body = await firstResponse.json();
    expect(provider).toHaveBeenCalledTimes(1);

    try {
      await unlink(path.join(process.cwd(), 'public', body.url.slice(1))).catch(() => {});
      await rm(path.join(process.cwd(), '.studio-private', 'voiceover-jobs', jobId), {
        recursive: true,
        force: true,
      });
    } finally {
      await unlink(path.join(process.cwd(), 'public', body.url.slice(1))).catch(() => {});
      await rm(path.join(process.cwd(), '.studio-private', 'voiceover-jobs', jobId), {
        recursive: true,
        force: true,
      }).catch(() => {});
    }
  }, 15_000);

});
