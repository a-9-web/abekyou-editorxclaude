import {describe,it,expect} from 'vitest';
import {draftFromScript} from '@/lib/studio/plan';
import {insertStoryboardScene,deleteStoryboardScene,moveStoryboardScene,updateStoryboardNarration} from '@/lib/studio/storyboard-ops';
import {readFileSync} from 'node:fs';
import path from 'node:path';
describe('CapCut scene editor structural actions',()=>{
  const fixture=()=>{
    const items=draftFromScript('Test','One two three.\n\nFour five six.').scenes;
    return items.map((scene,i)=>({
      ...scene,id:'card-'+i,visualIndex:i,imageUrl:'/projects/test/assets/'+i+'.png',
      audioUrl:'/projects/test/audio/'+i+'.wav',
      wordTimings:[{word:'One',startMs:0,endMs:600}],
      wordTimingsAudioUrl:'/projects/test/audio/'+i+'.wav',
      visualCues:[{kind:'zoom' as const,focus:'left' as const,color:'yellow' as const,start:0.2,end:0.5}],
    }));
  };
  it('inserts blank cards with null art without losing any recorded scenes',()=>{
    const scenes=fixture();const next=insertStoryboardScene(scenes,1,'new-card');
    expect(next).toHaveLength(3);
    expect(next[0]).toBe(scenes[0]);expect(next[2]).toBe(scenes[1]);
    expect(next[1]).toMatchObject({id:'new-card',narration:'',audioUrl:'',visualIndex:null});
  });
  it('moves and deletes cards without rebinding existing recordings and cues',()=>{
    const scenes=fixture();const moved=moveStoryboardScene(scenes,0,1);
    expect(moved[0]).toBe(scenes[1]);expect(moved[1]).toBe(scenes[0]);
    expect(moved[1].wordTimings).toBe(scenes[0].wordTimings);
    expect(moved[1].visualCues).toBe(scenes[0].visualCues);
    const removed=deleteStoryboardScene(moved,scenes[1].id);
    expect(removed).toEqual([scenes[0]]);expect(removed[0].audioUrl).toBe(scenes[0].audioUrl);
  });
  it('invalidates only edited narration, keeping camera and image bindings',()=>{
    const scenes=fixture();const changed=updateStoryboardNarration(scenes,scenes[0].id,'A changed line.');
    expect(changed[0].audioUrl).toBe('');
    expect(changed[0].wordTimings).toBeUndefined();
    expect(changed[0].visualIndex).toBe(0);
    expect(changed[0].visualCues).toEqual(scenes[0].visualCues);
    expect(changed[1]).toBe(scenes[1]);
    expect(updateStoryboardNarration(scenes,scenes[0].id,scenes[0].narration)[0]).toBe(scenes[0]);
  });
  it('allows inserting into an empty storyboard with no artwork',()=>{
    expect(insertStoryboardScene([],0,'first')).toHaveLength(1);
    expect(()=>insertStoryboardScene(fixture(),10,'bad')).toThrow();
  });
});
describe('CapCut UI layout wiring',()=>{
  const page=readFileSync(path.join(process.cwd(),'app/studio/page.tsx'),'utf8');
  const stage1=page.split('{activeTab === 1 &&')[1]?.split('{activeTab === 2 &&')[0]??'';
  const stage2=page.split('{activeTab === 2 &&')[1]?.split('{activeTab === 3 &&')[0]??'';
  const stage3=page.split('{activeTab === 3 &&')[1]?.split('{activeTab === 4 &&')[0]??'';
  it('keeps Step 1 raw and provides style drafts with confirmed deletion in Step 2',()=>{
    expect(stage1).toContain('Full Narration Script');
    expect(stage1).not.toContain('Visual Style');
    expect(stage2).toContain('Add New Channel Style');
    expect(stage2).toContain('Unsaved style draft');
    expect(stage2).toContain('Confirm Delete?');
    expect(stage2).toContain('Save Template as Style Default');
  });
  it('zooms only the storyboard canvas and includes pinned cinema controls',()=>{
    expect(stage3).toContain('id="storyboard-cards-container"');
    expect(stage3).toContain("transform:'scale('+storyboardZoom/100+')'");
    expect(stage3).toContain('Zoom out storyboard');
    expect(stage3).toContain('Pinned Cinema Player');
    expect(stage3).toContain('Scrub pinned cinema');
    expect(stage3).toContain('Apply to all scenes');
    expect(stage3).toContain('Delete scene ');
  });
});
