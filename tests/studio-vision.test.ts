import { describe, expect, it } from 'vitest';
import { applyVisualSuggestions, validateVisualSuggestions } from '@/lib/studio/vision';
import type { StudioScene } from '@/lib/studio/plan';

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


describe('Vision suggestions apply to real media rather than only labels', () => {
  const scenes: StudioScene[] = [
    { id: 'a', title: 'A', narration: 'Alex reads.', visualPrompt: '', visualIndex: 0, imageUrl: '',
      duration: 4, effect: 'pan', transition: 'none', sfx: '', sfxUrl: '', audioUrl: '' },
    { id: 'b', title: 'B', narration: 'Brain appears.', visualPrompt: '', visualIndex: 1, imageUrl: '/old/original.png',
      duration: 4, effect: 'pan', transition: 'fade', sfx: '', sfxUrl: '', audioUrl: '' },
  ];
  const assets = [
    { name: 'alex.png', url: '/uploads/image/alex.png' },
    { name: 'brain.png', url: '/uploads/image/brain.png' },
  ];

  it('replaces stale explicit image URLs and counts changed vs unchanged', () => {
    const result = applyVisualSuggestions(scenes, assets, [
      { assetIndex: 1, sceneIndex: 0, confidence: 0.8, description: '', reason: '' },
      { assetIndex: 0, sceneIndex: 1, confidence: 0.9, description: '', reason: '' },
    ]);
    expect(result.changed).toBe(2);
    expect(result.assigned).toBe(2);
    expect(result.scenes[0].imageUrl).toBe('/uploads/image/brain.png');
    expect(result.scenes[0].visualIndex).toBe(1);
    expect(result.scenes[1].imageUrl).toBe('/uploads/image/alex.png');
    expect(scenes[1].imageUrl).toBe('/old/original.png');
  });

  it('preserves unrelated scenes and reports identical matches', () => {
    const result = applyVisualSuggestions(scenes, assets, [
      { assetIndex: 0, sceneIndex: 0, confidence: 0.9, description: '', reason: '' },
      { assetIndex: 1, sceneIndex: null, confidence: 0.8, description: '', reason: '' },
    ]);
    expect(result.changed).toBe(0);
    expect(result.unchanged).toBe(1);
    expect(result.skipped).toBe(1);
    expect(result.scenes[1]).toEqual(scenes[1]);
  });
});
