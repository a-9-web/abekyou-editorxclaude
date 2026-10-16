import { describe, expect, it } from 'vitest';
import { applyNarrationResult, estimatedWordTimings, wavDurationSeconds, voiceRouteForEngine, KOKORO_VOICES } from '@/lib/studio/production-voice';
import { draftFromScript } from '@/lib/studio/plan';

export function fixtureWav(seconds = 2) {
  const sampleRate = 24000;
  const pcm = Buffer.alloc(Math.round(seconds * sampleRate) * 2);
  const b = Buffer.alloc(44 + pcm.length);
  b.write('RIFF',0,'ascii'); b.writeUInt32LE(b.length - 8,4); b.write('WAVE',8,'ascii');
  b.write('fmt ',12,'ascii'); b.writeUInt32LE(16,16); b.writeUInt16LE(1,20);
  b.writeUInt16LE(1,22); b.writeUInt32LE(sampleRate,24);
  b.writeUInt32LE(sampleRate * 2,28); b.writeUInt16LE(2,32); b.writeUInt16LE(16,34);
  b.write('data',36,'ascii'); b.writeUInt32LE(pcm.length,40);
  pcm.copy(b,44);
  return b;
}

describe('Stage 3 — production voice metadata and PCM WAV extraction', () => {
  it('extracts accurate audio length from actual WAV PCM data', () => {
    expect(wavDurationSeconds(fixtureWav(2))).toBe(2);
    expect(wavDurationSeconds(fixtureWav(.5))).toBe(.5);
  });
  it('rejects truncated, non-PCM and invalid WAV headers', () => {
    expect(() => wavDurationSeconds(Buffer.from('broken'))).toThrow(/WAV header/);
    const truncated = fixtureWav(1).subarray(0,64);
    expect(() => wavDurationSeconds(truncated)).toThrow(/Truncated/);
    const notPcm = fixtureWav(1); notPcm.writeUInt16LE(8,20);
    expect(() => wavDurationSeconds(notPcm)).toThrow(/Unsupported/);
  });
  it('binds new audio URL and true duration to only regenerated scene, keeping all visual metadata', () => {
    const plan = draftFromScript('Demo','One scene.\n\nOther scene.');
    const original = plan.scenes[0];
    const rich = { ...original, id:'stable-id', imageUrl:'/uploads/image/bg.png',
      visualIndex:3, transition:'slideLeft' as const, effect:'zoom' as const,
      visualPrompt:'Locked style and subject',
      visualCues:[{kind:'zoom' as const,focus:'left' as const,color:'red' as const,start:.2,end:.8}],
      pendingAssets:[{id:'slot-id',kind:'variation' as const,prompt:'Switch off phone',why:'Action',
        expectedIndex:5,referenceAssetIndex:3}] };
    const current = [rich, plan.scenes[1]];
    const result = applyNarrationResult(rich, {
      url:'/uploads/audio/gemini-production-sample.wav',durationSeconds:4.75,
      words:[],wordTimingStatus:'estimated',
    });
    const updated=[result, current[1]];
    expect(updated[1]).toBe(current[1]);
    expect(result).toMatchObject({
      id:'stable-id',visualIndex:3,imageUrl:'/uploads/image/bg.png',
      transition:'slideLeft',effect:'zoom',visualPrompt:'Locked style and subject',
      visualCues:rich.visualCues,pendingAssets:rich.pendingAssets,
      audioUrl:'/uploads/audio/gemini-production-sample.wav',duration:4.75, audioStartTime:0, narrationPlaybackRate:1,
      wordTimingSource:'estimated',
    });
    expect(result.wordTimings).toHaveLength(2);
    expect(result.wordTimingsAudioUrl).toBe(result.audioUrl);
    expect(rich.audioUrl).toBe('');
  });
  it('keeps Edge acoustic boundaries aligned and does not replace them with estimates', () => {
    const scene = draftFromScript('A','Hello world.').scenes[0];
    const words=[{word:'Hello',startMs:0,endMs:400},{word:'world.',startMs:440,endMs:900}];
    const result=applyNarrationResult(scene, {
      url:'/uploads/audio/edge-clip.mp3', durationSeconds:1,
      words, wordTimingStatus:'aligned',
    });
    expect(result.wordTimings).toEqual(words);
    expect(result.wordTimingSource).toBe('aligned');
  });
  it('calculates non-uniform, explicitly estimated word timing where provider lacks alignment', () => {
    const words=estimatedWordTimings('Go to the mountains today.',3.5);
    expect(words).toHaveLength(5);
    expect(words[0].startMs).toBe(0);
    expect(words[4].endMs).toBe(3500);
    expect(words[4].startMs).toBeGreaterThan(words[3].startMs);
    expect(words[0].endMs-words[0].startMs).toBeLessThan(words[4].endMs-words[4].startMs);
  });
  it('rejects unsafe URL or invalid provider durations', () => {
    const scene=draftFromScript('A','Hello world.').scenes[0];
    expect(()=>applyNarrationResult(scene,{url:'https://evil.example/pwn.wav',durationSeconds:2})).toThrow(/URL/);
    expect(()=>applyNarrationResult(scene,{url:'/uploads/audio/safe.wav',durationSeconds:Infinity})).toThrow(/duration/);
  });
  it('routes each provider correctly with exactly the four requested Kokoro voices', () => {
    expect(voiceRouteForEngine('gemini')).toBe('/api/studio/voice-gemini-production');
    expect(voiceRouteForEngine('kokoro')).toBe('/api/studio/voice-kokoro');
    expect(voiceRouteForEngine('edge')).toBe('/api/studio/voice');
    expect(KOKORO_VOICES).toEqual(['af_heart','am_adam','am_michael','bf_emma']);
  });
});
