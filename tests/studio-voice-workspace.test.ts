import { describe,expect,it } from 'vitest';
import { applyNarrationResult,voiceRouteForEngine } from '@/lib/studio/production-voice';
import { parseDirectorPlan } from '@/lib/studio/plan';
const scene=()=>parseDirectorPlan(JSON.stringify({title:'T',scenes:[{narration:'Hello world.',visualIndex:2,transition:'none'}]})).scenes[0];
describe('Voiceover Studio project audio binding',()=>{
  it('binds project-scoped audio to the scene with measured duration, preserving direction',()=>{
    const original=scene();
    const url='/projects/my-project/audio/scene-01-kokoro.wav';
    const actual=applyNarrationResult(original,{url,durationSeconds:4.35,wordTimingStatus:'estimated'});
    expect(actual).toMatchObject({audioUrl:url,duration:4.35,visualIndex:2,transition:'none',wordTimingsAudioUrl:url,wordTimingSource:'estimated'});
    expect(actual.visualPrompt).toBe(original.visualPrompt);
  });
  it('keeps precise Edge boundaries when supplied',()=>{
    const words=[{word:'Hello',startMs:0,endMs:300},{word:'world.',startMs:320,endMs:850}];
    const result=applyNarrationResult(scene(),{url:'/projects/film/audio/scene-01-edge.mp3',durationSeconds:2,wordTimingStatus:'aligned',words});
    expect(result.wordTimingSource).toBe('aligned');
    expect(result.wordTimings).toEqual(words);
  });
  it('rejects another project media category and web URLs',()=>{
    expect(()=>applyNarrationResult(scene(),{url:'/projects/film/assets/photo.png',durationSeconds:2})).toThrow();
    expect(()=>applyNarrationResult(scene(),{url:'https://example.com/voice.mp3',durationSeconds:2})).toThrow();
  });
  it('selects appropriate synthesis endpoint for each configured provider',()=>{
    expect(voiceRouteForEngine('kokoro')).toContain('voice-kokoro');
    expect(voiceRouteForEngine('gemini')).toContain('voice-gemini-production');
    expect(voiceRouteForEngine('edge')).toBe('/api/studio/voice');
  });
});
