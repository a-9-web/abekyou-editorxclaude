import { describe, expect, it } from 'vitest';
import { parseVoiceoverScript, findMissingVoiceProfiles } from '@/lib/studio/voiceover-script';

describe('voiceover script parser', () => {
  it('separates spoken narration from directions and keeps their order', () => {
    const parsed = parseVoiceoverScript(
      'The first line.\n[STYLE: intimate, reflective] *This is private.* ...\n[SFX: distant impact]\nWait --- now.',
    );

    expect(parsed.segments.map(segment => segment.kind)).toEqual([
      'speech', 'directive', 'speech', 'pause', 'directive', 'speech', 'pause', 'speech',
    ]);
    expect(parsed.segments[0]).toMatchObject({
      kind: 'speech', text: 'The first line.', delivery: 'default', sourceLine: 1,
    });
    expect(parsed.segments[1]).toMatchObject({
      kind: 'directive', directive: 'style', value: 'intimate, reflective', sourceLine: 2,
    });
    expect(parsed.segments[2]).toMatchObject({
      kind: 'speech', text: 'This is private.', delivery: 'soft', sourceLine: 2,
    });
    expect(parsed.segments[3]).toMatchObject({
      kind: 'pause', pauseType: 'breath', durationMs: 600, sourceLine: 2,
    });
    expect(parsed.segments[4]).toMatchObject({
      kind: 'directive', directive: 'sfx', value: 'distant impact', sourceLine: 3,
    });
    expect(parsed.segments[6]).toMatchObject({
      kind: 'pause', pauseType: 'silence', durationMs: 1200,
    });
    expect(parsed.spokenText).toBe('The first line. This is private. Wait now.');
    expect(parsed.wordCount).toBe(8);
  });

  it('recognizes underscore italics and explicit silence durations', () => {
    const parsed = parseVoiceoverScript('_stay with me_ [SILENCE: 2.5s] after the storm.');
    expect(parsed.segments[0]).toMatchObject({
      kind: 'speech', text: 'stay with me', delivery: 'soft',
    });
    expect(parsed.segments[1]).toMatchObject({
      kind: 'directive', directive: 'silence', durationMs: 2500,
    });
    expect(parsed.spokenText).toBe('stay with me after the storm.');
  });

  it('treats any closed square-bracket block as non-spoken direction', () => {
    const parsed = parseVoiceoverScript('Before [CAMERA: close-up] after.');
    expect(parsed.segments[1]).toMatchObject({
      kind: 'directive', directive: 'unknown', value: 'close-up',
    });
    expect(parsed.spokenText).toBe('Before after.');
  });

  it('keeps STYLE separate from VOICE and preserves Gemini inline vocal tags', () => {
    const parsed = parseVoiceoverScript(
      '[STYLE: out of breath, labored] So you sprint. <pant> You run past fatigue. <gasp> <heavy breath>',
    );

    expect(parsed.segments[0]).toMatchObject({
      kind: 'directive', directive: 'style', value: 'out of breath, labored',
    });
    expect(parsed.spokenText).toBe('So you sprint. <pant> You run past fatigue. <gasp> <heavy breath>');
    expect(parsed.wordCount).toBe(7);
  });

  it('keeps an unmatched opening bracket as ordinary spoken text', () => {
    const parsed = parseVoiceoverScript('Say [this clearly');
    expect(parsed.spokenText).toBe('Say [this clearly');
    expect(parsed.segments).toHaveLength(1);
  });

  it('parses scripts beyond the old 50,000-character application cap', () => {
    const script = 'a'.repeat(50_001);
    expect(parseVoiceoverScript(script).spokenText).toBe(script);
  });
  it('attaches the active STYLE direction to each following speech segment until reset', () => {
    const parsed = parseVoiceoverScript(
      'Default line. [STYLE: intimate, restrained] First directed line.\nSecond directed line. [STYLE:] Back to default.',
    );
    const speech = parsed.segments.filter(segment => segment.kind === 'speech');
    expect(speech[0]).not.toHaveProperty('styleDirection');
    expect(speech[1]).toMatchObject({ styleDirection: 'intimate, restrained' });
    expect(speech[2]).toMatchObject({ styleDirection: 'intimate, restrained' });
    expect(speech[3]).not.toHaveProperty('styleDirection');
  });

  it('treats VOICE as a saved character name and STYLE as a separate delivery override', () => {
    const parsed = parseVoiceoverScript(
      '[VOICE: Narrator] Opening line. [STYLE: quiet, intimate] A softer line. [VOICE: Friend] Hey, Joe.',
    );
    const speech = parsed.segments.filter(segment => segment.kind === 'speech');
    expect(speech[0]).toMatchObject({ speakerName: 'Narrator' });
    expect(speech[0]).not.toHaveProperty('styleDirection');
    expect(speech[1]).toMatchObject({ speakerName: 'Narrator', styleDirection: 'quiet, intimate' });
    expect(speech[2]).toMatchObject({ speakerName: 'Friend' });
    expect(speech[2]).not.toHaveProperty('styleDirection');
  });

  it('finds missing saved character names without case-sensitive false negatives', () => {
    const parsed = parseVoiceoverScript(
      '[VOICE: Narrator] Hello. [VOICE: Voicemail] This is a reminder. [VOICE: Friend] Hi.',
    );
    expect(findMissingVoiceProfiles(parsed, ['narrator', 'Friend', 'Voicemaile'])).toEqual(['Voicemail']);
    expect(findMissingVoiceProfiles(parsed, ['Narrator', 'Voicemail', 'Friend'])).toEqual([]);
  });

});
