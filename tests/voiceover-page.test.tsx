// @vitest-environment jsdom

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import VoiceoverPage from '@/app/voiceover/page';

vi.mock('@/components/voiceover/VoiceoverAudioPlayer', () => ({
  default: () => null,
}));

vi.mock('@/components/voiceover/VoiceoverWorkspaceNav', () => ({
  default: () => null,
}));

const STORAGE_KEY = 'abekyo.voiceover.profiles.v1';

beforeEach(() => {
  window.localStorage.clear();
});

describe('voiceover page profile initialization', () => {
  it('restores saved characters and enables selection, editing, and generation controls', async () => {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify([
      {
        id: 'joe',
        name: 'Joe',
        model: 'gemini-3.8-flash-tts',
        voice: 'Charon',
        style: 'Deep, warm, consistent narrator.',
      },
      {
        id: 'narrator',
        name: 'Narrator',
        model: 'gemini-3.8-flash-tts',
        voice: 'Sulafat',
        style: 'Warm, measured documentary narrator.',
      },
    ]));

    render(<VoiceoverPage />);

    const selector = screen.getByLabelText('Saved characters');
    await waitFor(() => expect(selector).toBeEnabled());

    expect(selector.querySelectorAll('option')).toHaveLength(2);
    expect(screen.getByRole('button', { name: 'Edit selected character' })).toBeEnabled();
    expect(screen.getByRole('button', { name: '+ New' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Generate optimized voiceover' })).toBeEnabled();

    fireEvent.change(selector, { target: { value: 'narrator' } });
    expect(screen.getByLabelText('Character name')).toHaveValue('Narrator');
  });

  it('falls back to the built-in Joe profile and still enables the editor when no profiles are stored', async () => {
    render(<VoiceoverPage />);

    await waitFor(() => {
      expect(screen.getByLabelText('Saved characters')).toBeEnabled();
      expect(screen.getByRole('button', { name: 'Edit selected character' })).toBeEnabled();
    });

    expect(screen.getByLabelText('Character name')).toHaveValue('Joe');
    expect(screen.getByRole('button', { name: '+ New' })).toBeEnabled();
  });
});
