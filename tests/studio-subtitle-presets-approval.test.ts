// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import {
  CHANNEL_SUBTITLE_PRESETS, DEFAULT_CHANNEL_SUBTITLES,
  normalizeChannelSubtitles, applyChannelSubtitleSettings,
  contrastOnAccent, rgbaFromHex, CHANNEL_SUBTITLE_DEFAULT_KEY, readChannelSubtitleDefault,
  saveChannelSubtitleDefault,
} from '@/lib/subtitlePresets';
import { calculateStudioApproval } from '@/lib/studio/approval-checklist';
import { draftFromScript, sceneToClips } from '@/lib/studio/plan';
import type { Subtitle } from '@/src/types';

const example: Subtitle = {
  id: 'stable', text: 'Break the loop.', startTime: 2.15, endTime: 3.6,
  position: 'bottom', align: 'center', fontSize: 5, color: '#fff',
  wordTimings: [{word:'Break',startMs:2200,endMs:2600}],
  positionYPercent: 85,
};

describe('Phase 2 Stage 4 — channel caption presets', () => {
  it('provides four uniquely named requested channel styles without replacing legacy presets', () => {
    expect(CHANNEL_SUBTITLE_PRESETS.map(x=>x.label)).toEqual([
      'Channel Highlight (Bold + Accent Glow)',
      'Clean Minimal Documentary',
      'High-Retention Pop Box',
      'Hormozi / Impact Karaoke',
    ]);
  });
  it('derives channel font/color/background while keeping exact text, timing and placement', () => {
    for (const preset of CHANNEL_SUBTITLE_PRESETS) {
      const result = applyChannelSubtitleSettings([example], {
        ...DEFAULT_CHANNEL_SUBTITLES, preset:preset.id,
        accentColor:'#04be9d',baseColor:'#effefa',fontSize:5.2,boxOpacity:.4,
      })[0];
      expect(result).toMatchObject({
        id:'stable',text:example.text,startTime:2.15,endTime:3.6,
        wordTimings:example.wordTimings,positionYPercent:85,
        channelPreset:preset.id,accentColor:'#04be9d',color:'#effefa',
        fontSizePercent:5.2,fontSize:5.2,boxOpacity:.4,
      });
      expect(result.backgroundColor === 'transparent' || result.backgroundColor?.includes('0.4')).toBe(true);
    }
  });
  it('derives uppercase outlined impact and subtle documentary styles', () => {
    const impact=applyChannelSubtitleSettings([example],{...DEFAULT_CHANNEL_SUBTITLES,preset:'impact'})[0];
    expect(impact).toMatchObject({fontWeight:900,textTransform:'uppercase',borderWidth:2.5,backgroundColor:'transparent'});
    const documentary=applyChannelSubtitleSettings([example],{...DEFAULT_CHANNEL_SUBTITLES,preset:'documentary'})[0];
    expect(documentary).toMatchObject({fontWeight:600,textTransform:'none'});
  });
  it('rejects unsafe localStorage values and clamps size/opacity', () => {
    const value=normalizeChannelSubtitles({preset:'unknown',accentColor:'red',
      baseColor:'url(javascript:0)',fontSize:500,boxOpacity:-2});
    expect(value).toMatchObject({preset:'highlight',accentColor:'#a5b4fc',
      baseColor:'#ffffff',fontSize:12,boxOpacity:0});
    expect(contrastOnAccent('#ffff00')).toBe('#111827');
    expect(contrastOnAccent('#000000')).toBe('#ffffff');
    expect(rgbaFromHex('#112233',.68)).toBe('rgba(17,34,51,0.68)');
  });
  it('round-trips saved channel defaults in real browser storage shape', () => {
    const channel = {...DEFAULT_CHANNEL_SUBTITLES,preset:'pop-box' as const,
      accentColor:'#10ff10',baseColor:'#fafafa',fontSize:7,boxOpacity:.55};
    localStorage.clear();
    saveChannelSubtitleDefault(localStorage,channel);
    expect(JSON.parse(localStorage.getItem(CHANNEL_SUBTITLE_DEFAULT_KEY)!)).toMatchObject(channel);
    const restored=readChannelSubtitleDefault(localStorage);
    expect(restored).toEqual(channel);
    localStorage.setItem(CHANNEL_SUBTITLE_DEFAULT_KEY,'not json');
    expect(readChannelSubtitleDefault(localStorage)).toBeNull();
    localStorage.clear();
    expect(DEFAULT_CHANNEL_SUBTITLES.preset).toBe('highlight');
  });
});

describe('Phase 2 Stage 4 — final approval checklist', () => {
  const draft=()=>draftFromScript('Video','First narration.\n\nSecond narration.');
  it('counts total scenes, matched pictures, voice readiness and durations', () => {
    const source=draft().scenes.map((scene,i) => ({
      ...scene,duration:i?3.25:2.5,imageUrl:i? '':'/uploads/image/one.png',
      audioUrl:i? '':'/uploads/audio/one.wav',
    }));
    const assets=[{name:'one.png',url:'/uploads/image/one.png'}];
    const info=calculateStudioApproval(source,sceneToClips(source,assets),assets);
    expect(info).toMatchObject({totalScenes:2,matchedScenes:1,voicedScenes:1,
      missingVisuals:1,missingVoices:1,missingVariationSlots:0,totalAssets:1,
      durationSeconds:5.75,canExport:false});
    expect(info.durationLabel).toBe('5.75 sec');
  });
  it('reports missing recommendations independently from base clip readiness', () => {
    const source=draft().scenes.map((scene,i)=>({
      ...scene,imageUrl:'/uploads/image/base.png',audioUrl:'/uploads/audio/scene.wav',
      duration:80,
      pendingAssets:i?[{id:'v',kind:'variation' as const,prompt:'change only face',why:'action',
        expectedIndex:2,referenceAssetIndex:0}]:[],
    }));
    const info=calculateStudioApproval(source,sceneToClips(source,[{name:'base',url:'/uploads/image/base.png'}]),[]);
    expect(info).toMatchObject({matchedScenes:2,voicedScenes:2,missingVariationSlots:1,canExport:true});
    expect(info.durationLabel).toBe('2 min 40.00 sec');
  });
  it('does not allow exporting empty storyboards or unvoiced scenes', () => {
    expect(calculateStudioApproval([],[],[]).canExport).toBe(false);
    const scene=draft().scenes[0];
    expect(calculateStudioApproval([scene],sceneToClips([scene],[]),[]).canExport).toBe(false);
  });
});
