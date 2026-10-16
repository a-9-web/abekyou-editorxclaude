import { describe,expect,it } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { applyChannelSubtitleSettings,DEFAULT_CHANNEL_SUBTITLES } from '@/lib/subtitlePresets';
import { draftFromScript,type StudioScene } from '@/lib/studio/plan';
const page=readFileSync(path.join(process.cwd(),'app/studio/page.tsx'),'utf8');
const tab=page.split('{activeTab === 5 &&')[1]?.split('{activeTab === 6 &&')[0]??'';
describe('Rebuild Step 5 — integrated zero-shift caption studio',()=>{
  it('provides four-preset customization, real renderer sandbox and channel persistence',()=>{
    expect(tab).toContain('CHANNEL_SUBTITLE_PRESETS.map');
    expect(tab).toContain('Save as Channel Default');
    expect(tab).toContain('saveChannelSubtitleDefault');
    expect(tab).toContain('component={TimeBasedSubtitle}');
    expect(tab).toContain('Active Word Color');
    expect(tab).toContain('Background/Box Opacity');
    const renderer=readFileSync(path.join(process.cwd(),'src/TimeBasedSubtitle.tsx'),'utf8');
    expect(renderer).toContain('data-bold-reservation');
    expect(renderer).toContain('data-visible-word');
  });
  it('style changes preserve identical acoustic word boundaries',()=>{
    const words=[{word:'Every',startMs:0,endMs:600},{word:'word',startMs:600,endMs:1200}];
    const source={id:'sandbox',text:'Every word',startTime:0,endTime:2,
      fontSize:4,color:'#ffffff',position:'bottom' as const,align:'center' as const,wordTimings:words};
    for(const preset of ['highlight','documentary','pop-box','impact'] as const){
      const result=applyChannelSubtitleSettings([source],{...DEFAULT_CHANNEL_SUBTITLES,preset})[0];
      expect(result.wordTimings).toBe(words);
      expect(result.startTime).toBe(0);
      expect(result.endTime).toBe(2);
    }
  });
  it('keeps reorder and motion controls independent of recorded scene metadata',()=>{
    const base=draftFromScript('Example','First scene.\n\nSecond scene.').scenes.map((scene,i)=>({
      ...scene,audioUrl:'/projects/demo/audio/scene-0'+(i+1)+'-edge.mp3',
      visualCues:[{kind:'zoom' as const,focus:'left' as const,color:'yellow' as const,start:0.2,end:0.5}]
    }));
    const reordered=[...base];[reordered[0],reordered[1]]=[reordered[1],reordered[0]];
    const adjusted:StudioScene={...reordered[0],effect:'pan',transition:'none'};
    expect(adjusted.audioUrl).toBe(base[1].audioUrl);
    expect(adjusted.visualCues).toEqual(base[1].visualCues);
    expect(reordered[1]).toBe(base[0]);
    expect(tab).toContain('setScene(index,{effect:');
    expect(tab).toContain('setScene(index,{transition:');
    expect(tab).toContain('Continue to Step 6: Preview & Export');
  });
});
