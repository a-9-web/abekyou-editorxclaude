import { describe, expect, it } from 'vitest';
import { validateVisionDirection, applyVisualCues } from '@/lib/studio/direction';
import { draftFromScript, sceneToClips, parseDirectorPlan } from '@/lib/studio/plan';

describe('low-cost image reuse director', () => {
  const base = draftFromScript('General video', 'A phone is on the table.\n\nA mountain path appears.');
  it('accepts fractional motion beats and targeted asset-variation requests', () => {
    const direction = validateVisionDirection({
      cues: [
        { sceneIndex: 0, kind: 'zoom', focus: 'left', color: 'yellow', start: .1, end: .5 },
        { sceneIndex: 1, kind: 'highlight', focus: 'right', color: 'red', start: .5, end: 1 },
      ],
      needs: [{ sceneIndex: 0, kind: 'variation', referenceAssetIndex: 0,
        prompt: 'Same composition, phone now switched off.', why: 'actual state change' }],
    }, 2, 2);
    expect(direction.cues).toHaveLength(2);
    expect(direction.needs[0].kind).toBe('variation');
    const updated = applyVisualCues(base.scenes, direction.cues);
    const clips = sceneToClips(updated, [{ name: 'a.png', url: '/uploads/image/a.png' },{ name: 'b.png', url: '/uploads/image/b.png' }]);
    expect(clips[0].visualCues?.[0]).toMatchObject({ kind: 'zoom', focus: 'left' });
    expect(clips[1].visualCues?.[0].color).toBe('red');
    expect(base.scenes[0].visualCues).toBeUndefined();
  });

  it('drops invalid AI instructions without changing project', () => {
    const parsed = validateVisionDirection({ cues: [
      { sceneIndex: 999, kind: 'highlight', focus: 'left', color: 'red', start: 0, end: 1 },
      { sceneIndex: 0, kind: 'javascript', focus: 'left', color: 'red', start: 0, end: 1 },
      { sceneIndex: 0, kind: 'zoom', focus: 'left', color: 'red', start: 0.9, end: 0.1 },
    ], needs: [{ sceneIndex: -1, kind: 'newAsset', prompt: 'x' }] }, 2, 1);
    expect(parsed).toEqual({ cues: [], needs: [], cuts: [] });
  });

  it('permits an AI-generated scene plan to directly include motion cues', () => {
    const plan = parseDirectorPlan(JSON.stringify({
      title: 'A documentary', scenes: [{
        title: 'Mountain', narration: 'The mountain route is difficult.',
        visualIndex: 0, visualCues: [{kind:'zoom',focus:'right',color:'green',start:0.2,end:0.9}],
      }],
    }));
    expect(sceneToClips(plan.scenes, [{name:'mountain.png',url:'/uploads/image/mountain.png'}])[0].visualCues)
      .toEqual([{kind:'zoom',focus:'right',color:'green',start:0.2,end:0.9}]);
  });
});
