import {describe,expect,it} from 'vitest';
import {STUDIO_STEPS,normalizeStudioTab,migrateLegacyStudioTab,studioSpeakingTime,
  studioStepCompletion,studioWordCount,type StudioTab} from '@/lib/studio/navigation';
describe('Four-stage CapCut Studio',()=>{
  it('exposes the four pipeline stages',()=>{
    expect(STUDIO_STEPS.map(s=>s.id)).toEqual([1,2,3,4]);
    expect(STUDIO_STEPS.map(s=>s.title)).toEqual(['Script & Style','Assets & Prompts','Storyboard','Preview & Export']);
  });
  it('restores stage IDs and migrates old six-stage projects without losing data',()=>{
    for(const n of [1,2,3,4] as StudioTab[])expect(normalizeStudioTab(n)).toBe(n);
    expect(migrateLegacyStudioTab(1)).toBe(1);
    expect(migrateLegacyStudioTab(2)).toBe(2);
    for(const id of [3,4,5])expect(migrateLegacyStudioTab(id)).toBe(3);
    expect(migrateLegacyStudioTab(6)).toBe(4);
    for(const id of [-1,0,7,null,undefined,'invalid',99])expect(normalizeStudioTab(id)).toBe(1);
  });
  it('calculates progress from unchanged narration, visuals, voice and captions',()=>{
    const base={script:'',assetCount:0,sceneCount:0,voicedScenes:0,matchedScenes:0,hasSubtitles:false,approved:false};
    expect(studioStepCompletion(base)).toEqual({1:false,2:false,3:false,4:false});
    expect(studioStepCompletion({...base,script:'Raw script'})).toEqual({1:true,2:false,3:false,4:false});
    expect(studioStepCompletion({...base,script:'Raw script',assetCount:2,sceneCount:2})).toEqual({1:true,2:true,3:true,4:false});
    expect(studioStepCompletion({...base,script:'Raw',assetCount:2,sceneCount:2,voicedScenes:2,
      matchedScenes:2,hasSubtitles:true,approved:true})).toEqual({1:true,2:true,3:true,4:true});
  });
  it('keeps accurate raw script word and speaking-time metrics',()=>{
    expect(studioWordCount('')).toBe(0);
    expect(studioWordCount('Break the loop.\nTake the first step.')).toBe(7);
    expect(studioSpeakingTime(150)).toBe('1:00');
  });
});
