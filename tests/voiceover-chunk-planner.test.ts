import { describe, expect, it } from 'vitest';
import { parseVoiceoverScript } from '@/lib/studio/voiceover-script';
import {
  planVoiceoverChunks,
  type VoiceoverCharacterProfile,
} from '@/lib/studio/voiceover-chunk-planner';

const profiles: VoiceoverCharacterProfile[] = [
  { name: 'Narrator', model: 'gemini-3.8-flash-tts', voice: 'Charon', style: 'warm, measured narrator' },
  { name: 'Voicemail', model: 'gemini-3.8-flash-tts', voice: 'Kore', style: 'filtered voicemail voice' },
  { name: 'Joe', model: 'gemini-3.8-flash-tts', voice: 'Puck', style: 'casual male voice' },
  { name: 'Friend', model: 'gemini-3.8-flash-tts', voice: 'Aoede', style: 'friendly conversational voice' },
];

function plan(script: string) {
  return planVoiceoverChunks(parseVoiceoverScript(script), profiles, 'Narrator');
}

describe('global voiceover chunk optimization', () => {
  it('keeps original dialogue order and finds the minimum three-request plan for the Narrator/Voicemail/Joe/Friend sequence', () => {
    const result = plan(
      '[VOICE: Narrator] Opening. [VOICE: Voicemail] Leave a message. ' +
      '[VOICE: Narrator] He listened. [VOICE: Friend] Hey Joe. ' +
      '[VOICE: Joe] What? [VOICE: Friend] Nothing. [VOICE: Narrator] The end.',
    );

    expect(result.chunks).toHaveLength(3);
    expect(result.chunks.map(chunk => chunk.speakers.map(speaker => speaker.speaker))).toEqual([
      ['Narrator', 'Voicemail'],
      ['Friend', 'Joe'],
      ['Narrator'],
    ]);
    expect(result.chunks.flatMap(chunk => chunk.turns.map(turn => turn.speaker))).toEqual([
      'Narrator', 'Voicemail', 'Narrator', 'Friend', 'Joe', 'Friend', 'Narrator',
    ]);
  });

  it('never creates a candidate containing three profiles, even when the third speaker appears briefly', () => {
    const result = plan(
      '[VOICE: Narrator] A. [VOICE: Joe] B. [VOICE: Friend] C. [VOICE: Joe] D.',
    );
    expect(result.chunks.every(chunk => chunk.speakers.length <= 2)).toBe(true);
    expect(result.chunks.map(chunk => chunk.speakers.length)).toEqual([2, 2]);
  });

  it('handles a different dialogue order and minimizes requests without grouping character tracks', () => {
    const result = plan(
      '[VOICE: Narrator] Intro. [VOICE: Joe] First line. [VOICE: Friend] Reply. ' +
      '[VOICE: Joe] Another line. [VOICE: Friend] Reply again. [VOICE: Narrator] Outro.',
    );
    expect(result.chunks).toHaveLength(3);
    expect(result.chunks.flatMap(chunk => chunk.turns.map(turn => turn.speaker))).toEqual([
      'Narrator', 'Joe', 'Friend', 'Joe', 'Friend', 'Narrator',
    ]);
  });

  it('does not combine profiles configured for different Gemini models in one request', () => {
    const mixed = profiles.map(profile => profile.name === 'Friend'
      ? { ...profile, model: 'gemini-3.8-flash-lite-tts' as const }
      : profile);
    const result = planVoiceoverChunks(
      parseVoiceoverScript('[VOICE: Joe] Hello. [VOICE: Friend] Hi.'),
      mixed,
      'Narrator',
    );
    expect(result.chunks).toHaveLength(2);
    expect(result.chunks.map(chunk => chunk.model)).toEqual([
      'gemini-3.8-flash-tts',
      'gemini-3.8-flash-lite-tts',
    ]);
    expect(result.chunks.every(chunk => chunk.speakers.length === 1)).toBe(true);
  });

  it('splits long utterances internally, then keeps the resulting turns within request budgets', () => {
    const longText = ('This is a complete sentence. ').repeat(1_000);
    const result = planVoiceoverChunks(
      parseVoiceoverScript('[VOICE: Narrator] ' + longText),
      profiles,
      'Narrator',
    );
    expect(result.chunks.length).toBeGreaterThan(1);
    expect(result.chunks.every(chunk => chunk.promptCharacters <= 24_000)).toBe(true);
    expect(result.chunks.every(chunk => chunk.estimatedTokens <= 7_000)).toBe(true);
    expect(result.chunks.every(chunk => chunk.speakers.length === 1)).toBe(true);
    expect(result.chunks.flatMap(chunk => chunk.turns.map(turn => turn.text.replace(/ <long pause>/g, ''))).join(' '))
      .toBe(longText.trim());
  });

  it('preserves pauses in source order and uses the selected character for unmarked lines', () => {
    const result = planVoiceoverChunks(
      parseVoiceoverScript('Unmarked opening. [SILENCE: 1.5s] [VOICE: Friend] Hello.'),
      profiles,
      'Narrator',
    );
    expect(result.chunks[0].turns[0].speaker).toBe('Narrator');
    expect(result.chunks[0].turns[0].text).toContain('<long pause>');
    expect(result.chunks[0].turns[1].speaker).toBe('Friend');
  });

  it('rejects an indivisible turn when its saved profile style exceeds the request budget', () => {
    const oversized = profiles.map(profile => profile.name === 'Narrator'
      ? { ...profile, style: 'x'.repeat(30_000) }
      : profile);
    expect(() => planVoiceoverChunks(
      parseVoiceoverScript('[VOICE: Narrator] Spoken line.'),
      oversized,
      'Narrator',
    )).toThrow(/exceed Abekyo's per-request safety budget/i);
  });
});
