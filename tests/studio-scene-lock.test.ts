import { describe, expect, it } from 'vitest';
import { lockDirectionScenes } from '@/lib/studio/scene-lock';
import { parseDirectorPlan, type StudioScene } from '@/lib/studio/plan';
import { applyVisualCues } from '@/lib/studio/direction';
import { attachPendingAssets } from '@/lib/studio/dual-direction';
const plan=(line:string) => parseDirectorPlan(JSON.stringify({title:'Film',scenes:[{narration:line,visualIndex:0,transition:'none'}]})).scenes[0];
describe('Direction scene lock',()=>{
  it('keeps recorded audio, exact timing and word boundaries for unchanged narration',()=>{
    const old:StudioScene={...plan('Same line.'),audioUrl:'/projects/a/audio/voice.mp3',duration:11,wordTimings:[{word:'Same',startMs:0,endMs:300}],wordTimingsAudioUrl:'/projects/a/audio/voice.mp3',wordTimingSource:'aligned'};
    const next=lockDirectionScenes([old],[{...plan('Same line.'),visualIndex:3,title:'Scene 1(i)'}]);
    expect(next[0]).toMatchObject({audioUrl:old.audioUrl,duration:11,visualIndex:3,title:'Scene 1(i)',wordTimingsAudioUrl:old.audioUrl});
    expect(next[0].wordTimings).toEqual(old.wordTimings);
  });
  it('never carries recordings or captions onto rewritten narration',()=>{
    const old={...plan('First narration.'),audioUrl:'/some.mp3',duration:20};
    const next=lockDirectionScenes([old],[plan('Different narration.')]);
    expect(next[0].audioUrl).toBe('');
    expect(next[0].duration).not.toBe(20);
  });
  it('does not reassign one recording twice for duplicate lines',()=>{
    const old={...plan('Repeat.'),audioUrl:'/one.mp3',duration:9};
    const next=lockDirectionScenes([old],[plan('Repeat.'),{...plan('Repeat.'),id:'scene-second'}]);
    expect(next.filter(x=>x.audioUrl)).toHaveLength(1);
  });
  it('keeps visual cues and reserves missing physical images without changing indices',()=>{
    const locked=lockDirectionScenes([], [plan('New narration.')]);
    const cued=applyVisualCues(locked,[{sceneIndex:0,kind:'zoom',focus:'center',start:0.2,end:0.5,color:'yellow'}]);
    const pending=attachPendingAssets(cued,[{sceneIndex:0,kind:'variation',prompt:'New expression',why:'Needed for action',referenceAssetIndex:0}],1);
    expect(pending.scenes[0].visualIndex).toBe(0);
    expect(pending.scenes[0].visualCues).toHaveLength(1);
    expect(pending.scenes[0].pendingAssets).toHaveLength(1);
  });
});
