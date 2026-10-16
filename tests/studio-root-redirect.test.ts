import { describe, expect, it, vi } from 'vitest';

const redirected = vi.hoisted(() => vi.fn());
vi.mock('next/navigation', () => ({ redirect: redirected }));

import Home from '@/app/page';

describe('Standalone Studio default entry route', () => {
  it('redirects root directly to /studio, never mounting the classic uploader', () => {
    Home();
    expect(redirected).toHaveBeenCalledExactlyOnceWith('/studio');
  });
});
