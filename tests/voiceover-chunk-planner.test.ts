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

  it('merges consecutive physical lines and blank paragraphs into one continuous same-speaker, same-style turn', () => {
    const result = plan(
      '[VOICE: Joe]\n[STYLE: calm, hesitant]\n' +
      'I thought I had more time.\n' +
      'I kept putting everything off.\n\n' +
      'Eventually, I stopped trying.',
    );

    expect(result.turnCount).toBe(1);
    expect(result.chunks).toHaveLength(1);
    expect(result.chunks[0].turns).toHaveLength(1);
    expect(result.chunks[0].turns[0]).toMatchObject({
      speaker: 'Joe',
      text: 'I thought I had more time. I kept putting everything off. Eventually, I stopped trying.',
    });
    expect(result.chunks[0].turns[0].style).toContain('Performance direction: calm, hesitant');
    expect(result.chunks[0].turns[0].style).toContain('Preserve the selected character voice identity');
  });

  it('keeps true speaker changes and delivery changes as separate ordered turns', () => {
    const result = plan(
      '[VOICE: Joe]\n[STYLE: calm]\nFirst line.\nSecond line.\n' +
      '[STYLE: angry, controlled]\nThird line.\n' +
      '[VOICE: Friend]\n[STYLE: quiet concern]\nAre you okay?\n' +
      '[VOICE: Joe]\n[STYLE: angry, controlled]\nI am fine.',
    );

    const turns = result.chunks.flatMap(chunk => chunk.turns);
    expect(turns.map(turn => turn.speaker)).toEqual(['Joe', 'Joe', 'Friend', 'Joe']);
    expect(turns.map(turn => turn.text)).toEqual([
      'First line. Second line.',
      'Third line.',
      'Are you okay?',
      'I am fine.',
    ]);
    expect(turns[0].style).toContain('Performance direction: calm');
    expect(turns[1].style).toContain('Performance direction: angry, controlled');
    expect(turns[2].style).toContain('Performance direction: quiet concern');
  });

  it('keeps inline pause cues inside the same continuous dialogue turn', () => {
    const result = plan(
      '[VOICE: Joe]\n[STYLE: reflective]\n' +
      'I thought I had time. ... Then everything changed. [SILENCE: 1.2s] I kept going.',
    );
    expect(result.turnCount).toBe(1);
    expect(result.chunks[0].turns[0].text).toBe(
      'I thought I had time. <short pause> Then everything changed. <long pause> I kept going.',
    );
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
    )).toThrow(/per-request safety budget/i);
  });
});
