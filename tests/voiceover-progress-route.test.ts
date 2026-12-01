import { afterEach, describe, expect, it } from 'vitest';
import { NextRequest } from 'next/server';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { GET as voiceoverProgressGET } from '@/app/api/voiceover/production/route';

const jobId = '4c21c3e8-d4c0-43a8-a89b-5cbe49a77f03';
const jobDirectory = path.join(process.cwd(), '.studio-private', 'voiceover-jobs', jobId);

afterEach(async () => {
  await rm(jobDirectory, { recursive: true, force: true });
});

describe('voiceover production progress API', () => {
  it('returns the current phase and completed chunk count for a local generation job', async () => {
    await mkdir(jobDirectory, { recursive: true });
    await writeFile(path.join(jobDirectory, 'manifest.json'), JSON.stringify({
      version: 1,
      fingerprint: 'test-fingerprint',
      chunkCount: 3,
      completed: false,
      status: 'generating',
      completedChunks: 1,
      currentChunkIndex: 2,
      message: 'Gemini is generating audio chunk 2 of 3…',
      updatedAt: '2026-11-23T19:30:00.000Z',
    }));

    const response = await voiceoverProgressGET(new NextRequest(
      'http://localhost:3000/api/voiceover/production?jobId=' + jobId,
    ));

    expect(response.status).toBe(200);
    expect(response.headers.get('Cache-Control')).toContain('no-store');
    await expect(response.json()).resolves.toMatchObject({
      jobId,
      status: 'generating',
      completedChunks: 1,
      chunkCount: 3,
      currentChunkIndex: 2,
      message: 'Gemini is generating audio chunk 2 of 3…',
    });
  });

  it('rejects malformed generation identifiers', async () => {
    const response = await voiceoverProgressGET(new NextRequest(
      'http://localhost:3000/api/voiceover/production?jobId=../../package.json',
    ));

    expect(response.status).toBe(400);
  });

  it('keeps progress restricted to local Studio requests', async () => {
    const response = await voiceoverProgressGET(new NextRequest(
      'https://example.com/api/voiceover/production?jobId=' + jobId,
    ));

    expect(response.status).toBe(403);
  });
});
