import { describe, expect, it } from 'vitest';
import { parseVoiceoverScript } from '@/lib/studio/voiceover-script';
import { GEMINI_PREBUILT_VOICES } from '@/lib/studio/gemini-voice-constants';
import {
  assembleVoiceoverWav,
  buildVoiceoverProductionPlan,
} from '@/lib/studio/voiceover-production';
import { splitGeminiTtsText } from '@/lib/studio/gemini-voice';

function wave(seconds = 0.1, sampleRate = 24000) {
  const samples = Math.floor(seconds * sampleRate);
  const dataBytes = samples * 2;
  const buffer = Buffer.alloc(44 + dataBytes);
  buffer.write('RIFF', 0);
  buffer.writeUInt32LE(buffer.length - 8, 4);
  buffer.write('WAVE', 8);
  buffer.write('fmt ', 12);
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20);
  buffer.writeUInt16LE(1, 22);
  buffer.writeUInt32LE(sampleRate, 24);
  buffer.writeUInt32LE(sampleRate * 2, 28);
  buffer.writeUInt16LE(2, 32);
  buffer.writeUInt16LE(16, 34);
  buffer.write('data', 36);
  buffer.writeUInt32LE(dataBytes, 40);
  return buffer;
}

describe('voiceover production planning', () => {
  it('applies voice directions to following speech and resets on an empty marker', () => {
    const parsed = parseVoiceoverScript(
      'Opening line.\n[VOICE: intimate and restrained]\n*Say this softly.*\n...\n[VOICE:]\nReturn to normal.',
    );
    const plan = buildVoiceoverProductionPlan(parsed, 'Warm, grounded narrator');

    expect(plan).toHaveLength(4);
    expect(plan[0]).toMatchObject({ kind: 'speech', text: 'Opening line.', style: 'Warm, grounded narrator' });
    expect(plan[1]).toMatchObject({
      kind: 'speech',
      text: 'Say this softly.',
      style: expect.stringContaining('intimate and restrained'),
    });
    expect(plan[1]).toMatchObject({ style: expect.stringContaining('Softer and more intimate') });
    expect(plan[2]).toEqual({ kind: 'pause', durationMs: 600 });
    expect(plan[3]).toMatchObject({ kind: 'speech', text: 'Return to normal.', style: 'Warm, grounded narrator' });
  });

  it('keeps explicit silence and breath pauses in the production plan', () => {
    const parsed = parseVoiceoverScript('First. [SILENCE: 2.5s] Second... Third ---');
    const plan = buildVoiceoverProductionPlan(parsed, 'Neutral');
    expect(plan.filter(step => step.kind === 'pause')).toEqual([
      { kind: 'pause', durationMs: 2500 },
      { kind: 'pause', durationMs: 600 },
      { kind: 'pause', durationMs: 1200 },
    ]);
  });

  it('keeps multiword Gemini inline tags intact when splitting a long transcript', () => {
    const chunks = splitGeminiTtsText('alpha <heavy breath> omega', 10);
    expect(chunks).toEqual(['alpha', '<heavy breath>', 'omega']);
    expect(chunks.join(' ')).toBe('alpha <heavy breath> omega');
  });

  it('splits long speech into Gemini-sized requests without losing its text', () => {
    const text = ('word '.repeat(3000)).trim();
    const plan = buildVoiceoverProductionPlan(parseVoiceoverScript(text), 'Neutral');
    const speech = plan.filter(step => step.kind === 'speech');
    expect(speech.length).toBeGreaterThan(1);
    expect(speech.every(step => step.kind === 'speech' && step.text.length <= 6000)).toBe(true);
    expect(speech.map(step => step.text).join(' ')).toBe(text);
  });

  it('accepts long permanent and temporary voice directions without a local style cap', () => {
    const permanentStyle = 'Warm, grounded narrator. '.repeat(30);
    const temporaryDirection = 'intimate, restrained, reflective. '.repeat(20);
    const parsed = parseVoiceoverScript(`[VOICE: ${temporaryDirection}] A spoken line.`);
    const plan = buildVoiceoverProductionPlan(parsed, permanentStyle);
    const speech = plan.find(step => step.kind === 'speech');
    expect(speech?.kind).toBe('speech');
    if (speech?.kind === 'speech') {
      expect(speech.style.length).toBeGreaterThan(400);
      expect(speech.style).toContain(permanentStyle.trim());
      expect(speech.style).toContain(temporaryDirection.trim());
    }
  });

  it('exposes the full set of Gemini prebuilt voices', () => {
    expect(GEMINI_PREBUILT_VOICES).toHaveLength(30);
    expect(GEMINI_PREBUILT_VOICES).toContain('Sulafat');
    expect(GEMINI_PREBUILT_VOICES).toContain('Achernar');
  });

  it('assembles PCM segments and inserts exact digital silence', () => {
    const audio = wave(0.1);
    const result = assembleVoiceoverWav([
      { kind: 'audio', wav: audio },
      { kind: 'pause', durationMs: 100 },
      { kind: 'audio', wav: audio },
    ]);
    expect(result.durationSeconds).toBeCloseTo(0.3, 4);
    expect(result.wav.toString('ascii', 0, 4)).toBe('RIFF');
    expect(result.wav.readUInt32LE(40)).toBe(14400);
    expect(result.wav.length).toBe(44 + 14400);
  });

  it('rejects generated WAV parts that use inconsistent sample rates', () => {
    expect(() => assembleVoiceoverWav([
      { kind: 'audio', wav: wave(0.1, 24000) },
      { kind: 'audio', wav: wave(0.1, 22050) },
    ])).toThrow(/mismatched audio formats/i);
  });
});
