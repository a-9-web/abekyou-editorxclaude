import { describe, expect, it } from 'vitest';
import { validateVisualSuggestions } from '@/lib/studio/vision';

describe('Gemini visual matching validation', () => {
  it('accepts valid indices and orders matches by asset position', () => {
    const results = validateVisualSuggestions({ matches: [
      { assetIndex: 1, sceneIndex: 0, description: 'Alex at his desk', reason: 'Matches working', confidence: 0.96 },
      { assetIndex: 0, sceneIndex: 1, description: 'Orange brain', reason: 'Matches comfort', confidence: 0.83 },
    ] }, 2, 3);
    expect(results.map(x => x.assetIndex)).toEqual([0, 1]);
    expect(results[0].sceneIndex).toBe(1);
  });

  it('accepts unmatched images and rejects invalid or duplicate assignments', () => {
    const result = validateVisualSuggestions({ matches: [
      { assetIndex: 0, sceneIndex: null, reason: 'No matching scene' },
      { assetIndex: 0, sceneIndex: 2 },
      { assetIndex: 1, sceneIndex: -1 },
      { assetIndex: 9, sceneIndex: 0 },
      { assetIndex: 1, sceneIndex: 1, confidence: 2 },
    ] }, 2, 2);
    expect(result).toHaveLength(2);
    expect(result[0].sceneIndex).toBeNull();
    expect(result[1].confidence).toBe(1);
  });

  it('rejects an unusable response without crashing UI code', () => {
    expect(() => validateVisualSuggestions(null, 1, 1)).toThrow(/invalid/);
    expect(() => validateVisualSuggestions({ foo: 1 }, 1, 1)).toThrow(/invalid/);
  });
});
