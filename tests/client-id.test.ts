import { afterEach, describe, expect, it, vi } from 'vitest';
import { createClientId } from '@/lib/utils/client-id';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('createClientId', () => {
  it('uses crypto.randomUUID when the browser provides it', () => {
    const randomUUID = vi.fn(() => 'browser-generated-uuid');
    vi.stubGlobal('crypto', { randomUUID } as unknown as Crypto);

    expect(createClientId()).toBe('browser-generated-uuid');
    expect(randomUUID).toHaveBeenCalledOnce();
  });

  it('creates a valid UUID v4 when randomUUID is unavailable', () => {
    const getRandomValues = vi.fn((bytes: Uint8Array) => {
      bytes.fill(0x2a);
      return bytes;
    });
    vi.stubGlobal('crypto', { getRandomValues } as unknown as Crypto);

    const id = createClientId();

    expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(getRandomValues).toHaveBeenCalledOnce();
  });
});
