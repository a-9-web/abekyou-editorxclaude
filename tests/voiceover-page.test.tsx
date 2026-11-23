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
    expect(selector).toHaveValue('narrator');
    expect(screen.getByLabelText('Character name')).toHaveValue('Narrator');
    expect(screen.getByRole('button', { name: 'Edit selected character' })).toBeEnabled();
    expect(screen.getByRole('button', { name: '+ New' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Generate optimized voiceover' })).toBeEnabled();

    fireEvent.change(selector, { target: { value: 'joe' } });
    expect(screen.getByLabelText('Character name')).toHaveValue('Joe');
  });

  it('persists the built-in Narrator profile and enables controls when no profiles are stored', async () => {
    render(<VoiceoverPage />);

    await waitFor(() => {
      expect(screen.getByLabelText('Saved characters')).toBeEnabled();
      expect(screen.getByRole('button', { name: 'Edit selected character' })).toBeEnabled();
    });

    expect(screen.getByLabelText('Saved characters')).toHaveValue('narrator');
    expect(screen.getByLabelText('Character name')).toHaveValue('Narrator');
    expect(JSON.parse(window.localStorage.getItem(STORAGE_KEY) || '[]')).toEqual([
      expect.objectContaining({ id: 'narrator', name: 'Narrator', voice: 'Charon' }),
    ]);
    expect(screen.getByRole('button', { name: '+ New' })).toBeEnabled();
  });

  it('migrates the former built-in Joe profile while preserving its voice and permanent instructions', async () => {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify([{
      id: 'joe',
      name: 'Joe',
      model: 'gemini-3.8-flash-tts',
      voice: 'Sulafat',
      style: 'Keep this customized permanent voice identity.',
    }]));

    render(<VoiceoverPage />);

    await waitFor(() => expect(screen.getByLabelText('Saved characters')).toBeEnabled());

    expect(screen.getByLabelText('Saved characters')).toHaveValue('narrator');
    expect(screen.getByLabelText('Character name')).toHaveValue('Narrator');
    expect(screen.getByLabelText('Base voice')).toHaveValue('Sulafat');
    expect(screen.getByLabelText('Permanent voice direction')).toHaveValue('Keep this customized permanent voice identity.');
    expect(JSON.parse(window.localStorage.getItem(STORAGE_KEY) || '[]')).toEqual([
      expect.objectContaining({
        id: 'narrator',
        name: 'Narrator',
        voice: 'Sulafat',
        style: 'Keep this customized permanent voice identity.',
      }),
    ]);
  });
});
