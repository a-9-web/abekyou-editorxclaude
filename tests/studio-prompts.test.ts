import { describe, expect, it } from 'vitest';
import {
  buildAssetGenerationPrompt, buildProDirectionPrompt,
  normalizeBatchSize, normalizeVisualStyle, VISUAL_STYLE_OPTIONS,
} from '@/lib/studio/prompts';

const base = { title: 'A general-purpose story', script: 'Break the loop today. Close the phone, and take a first step.', visualStyle: 'stickman', batchSize: 20 as const };

describe('Phase 2 Stage 1 — prompt configuration', () => {
  it('defines exactly the six selectable styles in the requested order', () => {
    expect(VISUAL_STYLE_OPTIONS.map(option => option.label)).toEqual([
      'Stickman (Minimalist)', 'Documentary / Archival Realism',
      '2D Flat Modern Illustration', 'Cinematic Oil Painting',
      'Dark Noir Graphic Novel', 'Custom Style',
    ]);
  });
  it('normalizes valid custom and preset sizes, and rejects invalid inputs', () => {
    for (const n of [10,20,21,22,25,30,40,999]) expect(normalizeBatchSize(String(n))).toBe(n);
    expect(normalizeBatchSize('All')).toBe('all');
    expect(normalizeBatchSize('all')).toBe('all');
    for (const bad of [0,-1,1001,2.5,'','zero','22.4',Infinity,null]) {
      expect(normalizeBatchSize(bad)).toBe(20);
    }
  });
  it('migrates known old style IDs safely', () => {
    expect(normalizeVisualStyle('cinematic-realistic')).toBe('documentary');
    expect(normalizeVisualStyle('educational-graphics')).toBe('flat-2d');
    expect(normalizeVisualStyle('oil-painting')).toBe('oil-painting');
  });
});

describe('Phase 2 Stage 1 — master asset-generation prompt', () => {
  it('locks stickman identity and physical continuity across batches and micro-variations', () => {
    const result = buildAssetGenerationPrompt(base);
    expect(result).toContain('THREE SHORT BLACK HAIRS');
    expect(result).toContain('WHITE OVAL HEAD');
    expect(result).toContain('LOCKED HOODIE COLOR');
    expect(result).toContain('SIDE CHARACTER BIBLE');
    expect(result).toContain('16:9');
    expect(result).toContain('Scene 1(i)');
    expect(result).toContain('Scene 1(ii)');
    expect(result).toContain('Change ONLY');
    expect(result).toContain('2–3.5 seconds');
    expect(result).toContain('Global Index 0');
    expect(result).toContain('Global Index 1');
    expect(result).toContain('Global Index 2');
    expect(result).toContain('phone screen is now OFF');
    expect(result).toContain(base.script);
  });
  it('counts all generated images, including variations, inside the global batch cap', () => {
    for (const n of [10,20,21,22,25,30,40]) {
      const asset = buildAssetGenerationPrompt({ ...base, batchSize:n });
      expect(asset).toContain('BATCH SIZE: '+n+' TOTAL GENERATED FRAMES');
      expect(asset).toContain('0 to '+(n-1));
      expect(asset).toContain('Global Index 0');
    }
    const all = buildAssetGenerationPrompt({ ...base, batchSize:'all' });
    expect(all).toContain('ALL required visual frames');
    expect(all).toContain('Respect external generation tool limits');
  });
  it('uses detailed style-specific bibles and propagates custom rules faithfully', () => {
    const checks = [
      ['documentary','historical era'],
      ['flat-2d','5–7'],
      ['oil-painting','canvas grain'],
      ['dark-noir','hatching/stippling'],
    ] as const;
    for (const [style, required] of checks) {
      const result = buildAssetGenerationPrompt({...base, visualStyle:style});
      expect(result.toLowerCase()).toContain(required.toLowerCase());
      expect(result).not.toContain('THREE SHORT BLACK HAIRS');
    }
    const custom = buildAssetGenerationPrompt({...base, visualStyle:'custom', customStyle:'Paper-cut maps with copper ink and white margins.'});
    expect(custom).toContain('Paper-cut maps with copper ink and white margins.');
  });
  it('does not claim newly generated images exist and respects honest model limitations', () => {
    const p = buildAssetGenerationPrompt(base);
    expect(p).toContain('never falsely claim completed slides');
    expect(p).toContain('text-only proposals');
  });
});

describe('Phase 2 Stage 1 — professional direction prompt', () => {
  it('produces an importer-compatible strict JSON contract with real global indices', () => {
    const prompt = buildProDirectionPrompt({
      ...base, batchSize:22,
      existingVisuals: [{ index: 0, name: 'crossroads.png' }],
      existingScenes: [{ title:'Intro', narration:'Break the loop today.', visualIndex:0, visualPrompt:'Person at table' }],
    });
    expect(prompt).toContain('Studio importer accepts 1–80 scenes');
    expect(prompt).toContain('COPY');
    expect(prompt).toContain('"scenes"');
    expect(prompt).toContain('"visualIndex"');
    expect(prompt).toContain('"visualCues"');
    expect(prompt).toContain('crossroads.png');
    expect(prompt).toContain('22 generated slides');
    expect(prompt).toContain('Break the loop today.');
    expect(prompt).toContain('phone screen turning off');
  });
  it('reacts to changes in visual style and batch size without stale cached text', () => {
    const a=buildProDirectionPrompt(base);
    const b=buildProDirectionPrompt({...base,visualStyle:'dark-noir',batchSize:40});
    expect(b).not.toBe(a);
    expect(b).toContain('DARK NOIR');
    expect(b).toContain('40 generated slides');
    expect(a).toContain('20 generated slides');
  });
  it('does not hallucinate that unprovided images have been inspected', () => {
    const output=buildProDirectionPrompt(base);
    expect(output).toContain('only proposed until');
    expect(output).toContain('do not claim to have inspected');
  });
});
