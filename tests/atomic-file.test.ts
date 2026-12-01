import { mkdtemp, readFile, rename, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { writeFileAtomically, writeJsonAtomically } from '@/lib/studio/atomic-file';

describe('atomic file writes', () => {
  it('retries a transient Windows EPERM rename failure without losing the file', async () => {
    const directory = await mkdtemp(path.join(os.tmpdir(), 'abekyo-atomic-file-'));
    const filename = path.join(directory, 'manifest.json');
    let attempts = 0;
    const flakyRename = async (source: string, destination: string) => {
      attempts++;
      if (attempts < 3) {
        throw Object.assign(new Error('The destination is temporarily locked.'), { code: 'EPERM' });
      }
      await rename(source, destination);
    };

    try {
      await writeFileAtomically(filename, JSON.stringify({ saved: true }), flakyRename);
      expect(attempts).toBe(3);
      expect(JSON.parse(await readFile(filename, 'utf8'))).toEqual({ saved: true });
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });

  it('serializes concurrent updates and leaves one complete JSON document', async () => {
    const directory = await mkdtemp(path.join(os.tmpdir(), 'abekyo-atomic-queue-'));
    const filename = path.join(directory, 'manifest.json');

    try {
      await Promise.all(
        Array.from({ length: 12 }, (_, index) =>
          writeJsonAtomically(filename, { revision: index, chunks: [index, index + 1] }),
        ),
      );
      expect(JSON.parse(await readFile(filename, 'utf8'))).toEqual({
        revision: 11,
        chunks: [11, 12],
      });
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });
});
