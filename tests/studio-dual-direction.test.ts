import { describe, expect, it, vi } from 'vitest';
import {
  attachPendingAssets, resolvePendingAsset, reconcilePendingAssetIndices,
  parseDirectionReviewerInput, parseGeneratedDirection, EMPTY_DIRECTION_WARNING,
} from '@/lib/studio/dual-direction';
import { draftFromScript } from '@/lib/studio/plan';

const two = () => draftFromScript('Video', 'A person looks at the phone.\n\nThey close the phone.');
const assets = [
  { name: 'start.png', url: '/uploads/image/start.png' },
  { name: 'end.png', url: '/uploads/image/end.png' },
];
const needs = [
  { sceneIndex: 0, kind: 'variation' as const, referenceAssetIndex: 0, prompt: 'Same room and perspective. Phone screen OFF.', why: 'Physical change' },
  { sceneIndex: 0, kind: 'overlay' as const, referenceAssetIndex: 0, prompt: 'Separate transparent red arrow.', why: 'Small emphasis' },
  { sceneIndex: 1, kind: 'newAsset' as const, referenceAssetIndex: null, prompt: 'A different safe shot.', why: 'New subject' },
];

describe('Phase 2 Stage 2 — reviewer guard and generated plan validation', () => {
  it('rejects empty and malformed JSON without requiring network or clipboard access', () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('No network call expected'));
    try {
      for (const text of ['', ' ', 'not json', '{}', '{"scenes":[{"title":"missing narration"}]}']) {
        const result = parseDirectionReviewerInput(text);
        expect(result).toEqual({ valid: false, warning: EMPTY_DIRECTION_WARNING });
      }
      expect(fetchSpy).not.toHaveBeenCalled();
    } finally { fetchSpy.mockRestore(); }
  });

  it('accepts valid pasted direction and preserves narration in parsed scenes', () => {
    const pasted = '{"title":"Video","scenes":[{"title":"Scene 1","narration":"A person looks at the phone.","visualIndex":0}]}';
    const result = parseDirectionReviewerInput(pasted);
    expect(result.valid).toBe(true);
    if (result.valid) expect(result.plan.scenes[0].narration).toBe('A person looks at the phone.');
  });

  it('parses a generated Studio JSON plan and rejects unrelated AI prose', () => {
    const generated = parseGeneratedDirection({
      title: 'Video', scenes: [{
        title: 'Scene 1(i) - phone off',
        narration: 'They close the phone.',
        visualIndex: 1, duration: 3.0, transition: 'none',
        visualCues: [{kind:'zoom',focus:'right',color:'yellow',start:.2,end:.7}],
      }],
    });
    expect(generated.scenes[0].transition).toBe('none');
    expect(generated.scenes[0].visualIndex).toBe(1);
    expect(generated.scenes[0].visualCues).toHaveLength(1);
    expect(() => parseGeneratedDirection('not a plan')).toThrow(/valid Studio direction/);
  });
});

describe('Phase 2 Stage 2 — missing artwork creates safe scene-specific reservations', () => {
  it('attaches variation/overlay/newAsset requests within the correct scene only', () => {
    const original = two().scenes;
    const { scenes, added } = attachPendingAssets(original, needs, assets.length);
    expect(added).toBe(3);
    expect(scenes[0].pendingAssets?.map(s=>s.kind)).toEqual(['variation','overlay']);
    expect(scenes[1].pendingAssets?.map(s=>s.kind)).toEqual(['newAsset']);
    expect(scenes[0].pendingAssets?.map(s=>s.expectedIndex)).toEqual([2,3]);
    expect(scenes[1].pendingAssets?.[0].expectedIndex).toBe(4);
    expect(scenes[0].narration).toBe(original[0].narration);
    expect(scenes[0].visualIndex).toBe(original[0].visualIndex);
    expect(original[0].pendingAssets).toBeUndefined();
    expect(scenes[0].pendingAssets?.[0].prompt).toBe(needs[0].prompt);
  });

  it('avoids duplicate reservations on repeated apply and preserves resolved slots', () => {
    const once = attachPendingAssets(two().scenes, needs, 2);
    const again = attachPendingAssets(once.scenes, needs, 2);
    expect(again.added).toBe(0);
    expect(again.scenes).toStrictEqual(once.scenes);
  });

  it('allows an out-of-order variation upload without shifting existing assets or replacing the base image', () => {
    const scenes = attachPendingAssets(two().scenes, needs, assets.length).scenes;
    const slot = scenes[0].pendingAssets![1]; // overlay reservation #3 before variation #2
    const result = resolvePendingAsset(scenes, assets, scenes[0].id, slot.id,
      {name:'arrow.png',url:'/uploads/image/arrow.png'});
    expect(result.assetIndex).toBe(2);
    expect(result.assets.slice(0,2)).toStrictEqual(assets);
    expect(result.scenes[0].imageUrl).toBe(scenes[0].imageUrl);
    expect(result.scenes[0].visualIndex).toBe(scenes[0].visualIndex);
    expect(result.scenes[0].pendingAssets![1].expectedIndex).toBe(3);
    expect(result.scenes[0].pendingAssets![1].resolvedAssetIndex).toBe(2);
    expect(result.scenes[0].pendingAssets![1].resolvedUrl).toBe('/uploads/image/arrow.png');
    expect(result.scenes[0].narration).toBe(scenes[0].narration);
    expect(() => resolvePendingAsset(result.scenes, result.assets, scenes[0].id, slot.id,
      { name:'again.png',url:'/uploads/image/again.png' })).toThrow(/already contains/);
  });

  it('fills a truly empty scene base with newAsset, but never overwrites an existing frame', () => {
    const source = two().scenes.map(s=>({ ...s, imageUrl:'',visualIndex:null }));
    const staged = attachPendingAssets(source, [needs[2]], assets.length).scenes;
    const resolved = resolvePendingAsset(staged, assets, staged[1].id, staged[1].pendingAssets![0].id,
      {name:'scene.png',url:'/uploads/image/scene.png'});
    expect(resolved.scenes[1].visualIndex).toBe(2);
    expect(resolved.scenes[1].imageUrl).toBe('/uploads/image/scene.png');
    expect(resolved.scenes[0].visualIndex).toBeNull();
  });

  it('reconciles resolved indices by real URLs after reorder and reopens missing slots after deletion', () => {
    const staged = attachPendingAssets(two().scenes, [needs[0]], assets.length).scenes;
    const ready = resolvePendingAsset(staged, assets, staged[0].id, staged[0].pendingAssets![0].id,
      {name:'off.png',url:'/uploads/image/off.png'});
    const shuffled = [ready.assets[2],ready.assets[0],ready.assets[1]];
    const reordered = reconcilePendingAssetIndices(ready.scenes, shuffled);
    expect(reordered[0].pendingAssets![0].resolvedAssetIndex).toBe(0);
    const removed = reconcilePendingAssetIndices(ready.scenes, assets);
    expect(removed[0].pendingAssets![0].resolvedUrl).toBeUndefined();
    expect(removed[0].pendingAssets![0].resolvedAssetIndex).toBeUndefined();
  });

  it('rejects vanished scenes, incorrect slot IDs and missing URLs safely', () => {
    const staged = attachPendingAssets(two().scenes, needs, 2).scenes;
    const slotId = staged[0].pendingAssets![0].id;
    expect(() => resolvePendingAsset(staged, assets, 'not-a-scene',slotId,{name:'v.png',url:'/v.png'})).toThrow(/scene/);
    expect(() => resolvePendingAsset(staged, assets, staged[0].id,'not-a-slot',{name:'v.png',url:'/v.png'})).toThrow(/slot/);
    expect(() => resolvePendingAsset(staged, assets, staged[0].id,slotId,{name:'v.png',url:''})).toThrow(/URL/);
  });
});
