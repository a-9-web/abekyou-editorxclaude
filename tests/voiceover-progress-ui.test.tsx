// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import VoiceoverPage from '@/app/voiceover/page';

vi.mock('@/components/voiceover/VoiceoverAudioPlayer', () => ({
  default: () => null,
}));

vi.mock('@/components/voiceover/VoiceoverWorkspaceNav', () => ({
  default: () => null,
}));

let finishProduction: ((response: Response) => void) | null = null;

beforeEach(() => {
  window.localStorage.clear();
  finishProduction = null;
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('voiceover generation progress UI', () => {
  it('shows the live chunk counter and active Gemini request while generation is running', async () => {
    vi.stubGlobal('crypto', {
      randomUUID: () => '4c21c3e8-d4c0-43a8-a89b-5cbe49a77f03',
    } as unknown as Crypto);

    const fetchMock = vi.fn((input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/api/voiceover/production?jobId=')) {
        return Promise.resolve(new Response(JSON.stringify({
          jobId: '4c21c3e8-d4c0-43a8-a89b-5cbe49a77f03',
          status: 'generating',
          completedChunks: 0,
          chunkCount: 1,
          currentChunkIndex: 1,
          message: 'Gemini is generating audio chunk 1 of 1…',
        }), { status: 200, headers: { 'content-type': 'application/json' } }));
      }

      if (url === '/api/voiceover/production') {
        return new Promise<Response>(resolve => { finishProduction = resolve; });
      }

      return Promise.reject(new Error('Unexpected fetch: ' + url));
    });
    vi.stubGlobal('fetch', fetchMock);

    render(<VoiceoverPage />);

    const generateButton = await screen.findByRole('button', { name: 'Generate optimized voiceover' });
    await waitFor(() => expect(generateButton).toBeEnabled());
    fireEvent.click(generateButton);

    await waitFor(() => {
      expect(screen.getByRole('progressbar', { name: 'Completed audio chunks' })).toBeInTheDocument();
      expect(screen.getByText('0 / 1 chunks')).toBeInTheDocument();
      expect(screen.getByText('Gemini is generating audio chunk 1 of 1…')).toBeInTheDocument();
      expect(screen.getByText('Generating')).toBeInTheDocument();
    });

    finishProduction?.(new Response(JSON.stringify({
      url: '/uploads/audio/test-progress.wav',
      durationSeconds: 1,
      speechRequests: 1,
      historyId: '4c21c3e8-d4c0-43a8-a89b-5cbe49a77f03',
      historySaved: true,
    }), { status: 200, headers: { 'content-type': 'application/json' } }));

    await waitFor(() => expect(
      screen.queryByRole('progressbar', { name: 'Completed audio chunks' }),
    ).not.toBeInTheDocument());
  });
});
