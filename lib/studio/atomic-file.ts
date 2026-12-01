import { randomUUID } from 'node:crypto';
import { rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';

export type RenameFile = (source: string, destination: string) => Promise<void>;

const pendingWrites = new Map<string, Promise<void>>();
const RETRYABLE_RENAME_ERRORS = new Set(['EPERM', 'EACCES', 'EBUSY', 'EEXIST']);
const MAX_RENAME_ATTEMPTS = 7;

function errorCode(error: unknown): string | undefined {
  if (!error || typeof error !== 'object' || !('code' in error)) return undefined;
  return typeof error.code === 'string' ? error.code : undefined;
}

function wait(milliseconds: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, milliseconds));
}

async function renameWithRetry(
  source: string,
  destination: string,
  renameFile: RenameFile,
): Promise<void> {
  for (let attempt = 0; attempt < MAX_RENAME_ATTEMPTS; attempt++) {
    try {
      await renameFile(source, destination);
      return;
    } catch (error) {
      const retryable = RETRYABLE_RENAME_ERRORS.has(errorCode(error) || '');
      if (!retryable || attempt === MAX_RENAME_ATTEMPTS - 1) throw error;
      // Windows Defender, indexers, and concurrent file readers can briefly
      // hold a destination file open. Retry with a short exponential backoff.
      await wait(Math.min(640, 20 * (2 ** attempt)));
    }
  }
}

async function serializeWrite<T>(filename: string, operation: () => Promise<T>): Promise<T> {
  const key = path.resolve(filename);
  const previous = pendingWrites.get(key) ?? Promise.resolve();
  const current = previous.catch(() => undefined).then(operation);
  const tail = current.then(() => undefined, () => undefined);
  pendingWrites.set(key, tail);

  try {
    return await current;
  } finally {
    if (pendingWrites.get(key) === tail) pendingWrites.delete(key);
  }
}

/**
 * Replaces a file without sharing a temporary filename between concurrent
 * writers. Updates to the same destination are serialized within this server
 * process, and transient Windows rename locks are retried.
 */
export async function writeFileAtomically(
  filename: string,
  data: string | Uint8Array,
  renameFile: RenameFile = rename,
): Promise<void> {
  await serializeWrite(filename, async () => {
    const temporary = filename + '.' + process.pid + '.' + randomUUID() + '.tmp';
    try {
      await writeFile(temporary, data, { flag: 'wx' });
      await renameWithRetry(temporary, filename, renameFile);
    } finally {
      await rm(temporary, { force: true }).catch(() => {});
    }
  });
}

export async function writeJsonAtomically(filename: string, value: unknown): Promise<void> {
  await writeFileAtomically(filename, JSON.stringify(value));
}
