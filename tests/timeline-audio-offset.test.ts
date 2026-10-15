import { describe, it, expect } from 'vitest';
import { timelineToAudioOffset } from '@/src/timeline';

describe('timelineToAudioOffset — actual per-clip narration speed', () => {
  it('maps a normal Studio 1.0x clip without modifying its timing', () => {
    expect(timelineToAudioOffset(0, 1)).toBe(0);
    expect(timelineToAudioOffset(5, 1)).toBe(5);
    expect(timelineToAudioOffset(10, 1)).toBe(10);
  });

  it('preserves accelerated clips at 1.2x and 1.5x', () => {
    expect(timelineToAudioOffset(2.5, 1.2)).toBeCloseTo(3);
    expect(timelineToAudioOffset(5, 1.5)).toBeCloseTo(7.5);
  });

  it('preserves slowed narration at 0.75x', () => {
    expect(timelineToAudioOffset(4, 0.75)).toBeCloseTo(3);
  });

  it('preserves linear audio offsets for any rate', () => {
    for (const rate of [0.5, 0.75, 1.0, 1.2, 1.5, 2]) {
      expect(timelineToAudioOffset(2, rate) + timelineToAudioOffset(3, rate))
        .toBeCloseTo(timelineToAudioOffset(5, rate));
    }
  });

  it('does not have a hidden default playback rate', () => {
    // @ts-expect-error A clip's playback rate is a required argument.
    expect(() => timelineToAudioOffset(2)).toThrow(RangeError);
  });

  it('rejects invalid offsets and rates instead of silently drifting', () => {
    for (const rate of [0, -1, Number.NaN, Infinity]) {
      expect(() => timelineToAudioOffset(2, rate)).toThrow(RangeError);
    }
    expect(() => timelineToAudioOffset(-1, 1)).toThrow(RangeError);
    expect(() => timelineToAudioOffset(Infinity, 1)).toThrow(RangeError);
  });
});
