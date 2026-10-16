import { describe, expect, it } from 'vitest';
import {
  STUDIO_STEPS, normalizeStudioTab, studioSpeakingTime,
  studioStepCompletion, studioWordCount, type StudioTab,
} from '@/lib/studio/navigation';

describe('Standalone Studio six-step pipeline metadata', () => {
  it('keeps exactly six steps in production order, independent of previous UI numbering', () => {
    expect(STUDIO_STEPS.map(s => s.id)).toEqual([1,2,3,4,5,6]);
    expect(STUDIO_STEPS.map(s => s.title)).toEqual([
      'Script & Style','Assets','Direction','Voiceover','Timeline & Subtitles','Preview & Export',
    ]);
  });
  it('restores valid active tabs from JSON localStorage draft and safely migrates corrupt values', () => {
    const draft = JSON.stringify({title:'Saved project',activeTab:4,scenes:[{id:'scene-1'}]});
    const parsed = JSON.parse(draft) as { activeTab: number };
    expect(normalizeStudioTab(parsed.activeTab)).toBe(4);
    for (const tab of [1,2,3,4,5,6] as StudioTab[]) {
      expect(normalizeStudioTab(JSON.parse(JSON.stringify({activeTab:tab})).activeTab)).toBe(tab);
    }
    for (const invalid of [0,7,99,2.3,-1,null,undefined,'invalid','99',{},[]]) {
      expect(normalizeStudioTab(invalid)).toBe(1);
    }
    expect(normalizeStudioTab('3')).toBe(3);
  });
  it('updates progress markers from script, image count, scenes, voice tracks, captions and approval', () => {
    const baseline = {
      script:'',assetCount:0,sceneCount:0,voicedScenes:0,matchedScenes:0,hasSubtitles:false,approved:false,
    };
    expect(studioStepCompletion(baseline)).toEqual({1:false,2:false,3:false,4:false,5:false,6:false});
    expect(studioStepCompletion({...baseline,script:'Hello world.'})).toMatchObject({1:true,2:false,3:false});
    expect(studioStepCompletion({...baseline,script:'Script',assetCount:3,sceneCount:2})).toEqual({
      1:true,2:true,3:true,4:false,5:false,6:false,
    });
    expect(studioStepCompletion({...baseline,script:'Script',assetCount:3,sceneCount:2,
      voicedScenes:2,matchedScenes:2,hasSubtitles:true,approved:true})).toEqual({
      1:true,2:true,3:true,4:true,5:true,6:true,
    });
    expect(studioStepCompletion({...baseline,sceneCount:2,voicedScenes:1,matchedScenes:2,
      hasSubtitles:true,approved:true})[4]).toBe(false);
  });
  it('derives live word count and approximate narration time from original script', () => {
    expect(studioWordCount('  ')).toBe(0);
    expect(studioWordCount('Break the loop.\nTake the first step.')).toBe(7);
    expect(studioSpeakingTime(0)).toBe('0:00');
    expect(studioSpeakingTime(75)).toBe('0:30');
    expect(studioSpeakingTime(150)).toBe('1:00');
    expect(studioSpeakingTime(375)).toBe('2:30');
  });
});
