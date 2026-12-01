import { chmod, mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import type { VoiceoverHistoryRecord } from './voiceover-history-types';

export const VOICEOVER_HISTORY_LIMIT = 200;
export const VOICEOVER_HISTORY_PATH = path.join(
  process.cwd(),
  '.studio-private',
  'voiceover-history.json',
);

let operationQueue: Promise<void> = Promise.resolve();

function serialize<T>(operation: () => Promise<T>): Promise<T> {
  const result = operationQueue.then(operation, operation);
  operationQueue = result.then(() => undefined, () => undefined);
  return result;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value));
}

function isHistoryRecord(value: unknown): value is VoiceoverHistoryRecord {
  if (!isRecord(value)) return false;
  return typeof value.id === 'string' &&
    typeof value.createdAt === 'string' &&
    typeof value.script === 'string' &&
    typeof value.selectedProfileName === 'string' &&
    Array.isArray(value.voiceProfiles) &&
    typeof value.outputUrl === 'string' &&
    /^\/uploads\/audio\/gemini-voiceover-[a-z0-9-]+\.wav$/i.test(value.outputUrl) &&
    typeof value.durationSeconds === 'number' && Number.isFinite(value.durationSeconds) &&
    typeof value.size === 'number' && Number.isFinite(value.size) &&
    typeof value.wordCount === 'number' &&
    typeof value.speechRequests === 'number' &&
    typeof value.speechParts === 'number' &&
    typeof value.audioBlocks === 'number' &&
    typeof value.estimatedInputTokens === 'number' &&
    typeof value.maxChunkEstimatedInputTokens === 'number' &&
    typeof value.providerAttempts === 'number' &&
    typeof value.chunksReused === 'number' &&
    Array.isArray(value.chunkPlan) &&
    value.provider === 'gemini';
}

async function readUnlocked(filePath: string): Promise<VoiceoverHistoryRecord[]> {
  try {
    const raw: unknown = JSON.parse(await readFile(filePath, 'utf8'));
    if (!Array.isArray(raw)) throw new Error('Voiceover history file must contain a JSON array.');
    return raw.filter(isHistoryRecord)
      .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
  } catch (error) {
    if (isRecord(error) && error.code === 'ENOENT') return [];
    throw error;
  }
}

async function writeUnlocked(filePath: string, records: VoiceoverHistoryRecord[]): Promise<void> {
  await mkdir(path.dirname(filePath), { recursive: true, mode: 0o700 });
  const temporary = filePath + '.' + randomUUID() + '.tmp';
  try {
    await writeFile(temporary, JSON.stringify(records, null, 2) + '\n', { mode: 0o600 });
    await chmod(temporary, 0o600).catch(() => {});
    await rename(temporary, filePath);
  } finally {
    await rm(temporary, { force: true }).catch(() => {});
  }
}

export function listVoiceoverHistory(
  filePath = VOICEOVER_HISTORY_PATH,
): Promise<VoiceoverHistoryRecord[]> {
  return serialize(() => readUnlocked(filePath));
}

export function getVoiceoverHistoryEntry(
  id: string,
  filePath = VOICEOVER_HISTORY_PATH,
): Promise<VoiceoverHistoryRecord | null> {
  return serialize(async () => {
    const records = await readUnlocked(filePath);
    return records.find(record => record.id === id) ?? null;
  });
}

/**
 * Upsert by generation ID so a retry after a successful audio assembly can
 * repair a failed history write without creating duplicate history entries.
 */
export function saveVoiceoverHistoryEntry(
  record: VoiceoverHistoryRecord,
  filePath = VOICEOVER_HISTORY_PATH,
): Promise<VoiceoverHistoryRecord> {
  if (!isHistoryRecord(record)) {
    return Promise.reject(new Error('The completed voiceover history record is invalid.'));
  }
  return serialize(async () => {
    const records = await readUnlocked(filePath);
    const existing = records.find(item => item.id === record.id);
    const saved = existing ? { ...record, createdAt: existing.createdAt } : record;
    const next = [saved, ...records.filter(item => item.id !== record.id)]
      .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
      .slice(0, VOICEOVER_HISTORY_LIMIT);
    await writeUnlocked(filePath, next);
    return saved;
  });
}
