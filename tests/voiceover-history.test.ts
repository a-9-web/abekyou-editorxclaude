import { afterEach, describe, expect, it } from 'vitest';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import {
  getVoiceoverHistoryEntry,
  listVoiceoverHistory,
  saveVoiceoverHistoryEntry,
  VOICEOVER_HISTORY_LIMIT,
} from '@/lib/studio/voiceover-history';
import type { VoiceoverHistoryRecord } from '@/lib/studio/voiceover-history-types';

const temporaryDirectories: string[] = [];

async function makeHistoryPath() {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'abekyo-voiceover-history-'));
  temporaryDirectories.push(directory);
  return path.join(directory, 'history.json');
}

function sampleRecord(overrides: Partial<VoiceoverHistoryRecord> = {}): VoiceoverHistoryRecord {
  const id = randomUUID();
  return {
    id,
    createdAt: '2026-11-05T08:00:00.000Z',
    script: '[VOICE: Narrator]\nA complete saved generation.',
    selectedProfileName: 'Narrator',
    voiceProfiles: [{
      id: 'narrator-profile',
      name: 'Narrator',
      model: 'gemini-3.8-flash-tts',
      voice: 'Charon',
      style: 'Warm, measured narrator.',
    }],
    outputUrl: '/uploads/audio/gemini-voiceover-' + id + '.wav',
    durationSeconds: 18.25,
    size: 875_000,
    wordCount: 42,
    speechRequests: 1,
    speechParts: 2,
    audioBlocks: 2,
    estimatedInputTokens: 180,
    maxChunkEstimatedInputTokens: 180,
    providerAttempts: 1,
    chunksReused: 0,
    chunkPlan: [{
      index: 1,
      speakers: ['Narrator'],
      model: 'gemini-3.8-flash-tts',
      turns: 2,
      estimatedTokens: 180,
      promptCharacters: 520,
    }],
    provider: 'gemini',
    ...overrides,
  };
}

afterEach(async () => {
  await Promise.all(temporaryDirectories.splice(0).map(directory =>
    rm(directory, { recursive: true, force: true }),
  ));
});

describe('persistent voiceover generation history', () => {
  it('stores and retrieves the original script, profile snapshot, chunk plan, and playable WAV path', async () => {
    const filePath = await makeHistoryPath();
    const record = sampleRecord();

    await saveVoiceoverHistoryEntry(record, filePath);
    const loaded = await getVoiceoverHistoryEntry(record.id, filePath);

    expect(loaded).toEqual(record);
    expect(loaded?.script).toContain('[VOICE: Narrator]');
    expect(loaded?.voiceProfiles[0]).toMatchObject({
      name: 'Narrator',
      voice: 'Charon',
      style: 'Warm, measured narrator.',
    });
    expect(loaded?.outputUrl).toBe(record.outputUrl);
    expect((await listVoiceoverHistory(filePath))).toHaveLength(1);
  });

  it('upserts a retry by generation ID instead of creating duplicate history rows', async () => {
    const filePath = await makeHistoryPath();
    const record = sampleRecord();
    const originalCreatedAt = record.createdAt;

    await saveVoiceoverHistoryEntry(record, filePath);
    const updated = {
      ...record,
      createdAt: '2026-11-05T09:00:00.000Z',
      providerAttempts: 0,
      chunksReused: 1,
    };
    await saveVoiceoverHistoryEntry(updated, filePath);

    const records = await listVoiceoverHistory(filePath);
    expect(records).toHaveLength(1);
    expect(records[0].createdAt).toBe(originalCreatedAt);
    expect(records[0].providerAttempts).toBe(0);
    expect(records[0].chunksReused).toBe(1);
  });

  it('sorts generations newest first and enforces the history retention limit', async () => {
    const filePath = await makeHistoryPath();
    const recordsToSave = Array.from({ length: VOICEOVER_HISTORY_LIMIT + 3 }, (_, index) =>
      sampleRecord({ createdAt: new Date(Date.UTC(2026, 10, 1, 0, index)).toISOString() }),
    );
    for (const record of recordsToSave) {
      await saveVoiceoverHistoryEntry(record, filePath);
    }

    const records = await listVoiceoverHistory(filePath);
    expect(records).toHaveLength(VOICEOVER_HISTORY_LIMIT);
    expect(records[0].id).toBe(recordsToSave[recordsToSave.length - 1].id);
    expect(records.at(-1)?.id).toBe(recordsToSave[3].id);
  });

  it('rejects a record that does not point to a generated Abekyo WAV', async () => {
    const filePath = await makeHistoryPath();
    const invalid = sampleRecord({ outputUrl: 'https://example.com/audio.wav' });

    await expect(saveVoiceoverHistoryEntry(invalid, filePath)).rejects.toThrow(/history record is invalid/i);
    expect(await listVoiceoverHistory(filePath)).toEqual([]);
  });
});
