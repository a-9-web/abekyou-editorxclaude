import { describe, expect, it } from 'vitest';
import {
  draftFromScript, parseDirectorPlan, sceneToClips, scenesToSubtitles,
  durationForNarrationFile, directorPrompt, splitNarrationForEdgeTts,
  splitStudioScenesForEdgeTts, EDGE_TTS_MAX_SEGMENT_CHARS,
} from '@/lib/studio/plan';

describe('Studio storyboard workflow', () => {
  const sample = '{"title":"Comfort Brain","scenes":[{"title":"Hook","narration":"Alex woke up.","visualPrompt":"Alex walks in.","visualIndex":0,"duration":5,"effect":"kenBurns","transition":"fade","sfx":"whoosh"},{"title":"Decision","narration":"He made a choice.","visualIndex":1,"duration":4}]}';

  it('creates ordered draft scenes from script paragraphs', () => {
    const result = draftFromScript('Our title', 'First paragraph. It has two lines.\n\nSecond paragraph.');
    expect(result.title).toBe('Our title');
    expect(result.scenes).toHaveLength(2);
    expect(result.scenes[0].visualIndex).toBe(0);
    expect(result.scenes[1].visualIndex).toBe(1);
    expect(result.scenes.every(s => s.duration >= 2)).toBe(true);
  });

  it('rejects missing script and excess scenes', () => {
    expect(() => draftFromScript('', '  ')).toThrow(/script/i);
    expect(() => parseDirectorPlan(JSON.stringify({ scenes: Array(81).fill({ narration: 'hi' }) }))).toThrow(/80/);
  });

  it('imports fenced AI JSON and chooses safe effect enums', () => {
    const result = parseDirectorPlan('' + String.fromCharCode(96).repeat(3) + 'json\n' + sample + '\n' + String.fromCharCode(96).repeat(3));
    expect(result.title).toBe('Comfort Brain');
    expect(result.scenes).toHaveLength(2);
    expect(result.scenes[0].effect).toBe('kenBurns');
    expect(result.scenes[1].transition).toBe('fade');
    expect(() => parseDirectorPlan('not JSON')).toThrow(/Invalid JSON/);
    expect(() => parseDirectorPlan('{"scenes":[{"title":"x"}]}')).toThrow(/narration/);
  });

  it('ignores injected media URLs from model JSON', () => {
    const result = parseDirectorPlan('{"scenes":[{"narration":"Hi.","audioUrl":"https://evil.example/x.mp3","imageUrl":"https://evil.example/i.jpg","effect":"arbitrary"}]}');
    expect(result.scenes[0].imageUrl).toBe('');
    expect(result.scenes[0].audioUrl).toBe('');
    expect(result.scenes[0].effect).toBe('kenBurns');
  });

  it('maps uploaded PDF pages to clips without flattening the editable scene plan', () => {
    const plan = parseDirectorPlan(sample);
    const assets = [{ name: 'page1.png', url: '/uploads/image/page1.png' }, { name: 'page2.png', url: '/uploads/image/page2.png' }];
    const clips = sceneToClips(plan.scenes, assets);
    expect(clips).toHaveLength(2);
    expect(clips[0].imageUrl).toBe(assets[0].url);
    expect(clips[1].imageUrl).toBe(assets[1].url);
    expect(clips[0].imageEffect).toBe('kenBurns');
    expect(clips[0].narrationPlaybackRate).toBe(1.0);
    expect(clips[0].sfxUrl).toBe('');
    expect(clips[0].text).toBe('');
  });

  it('creates chronologically ordered six-word subtitle cues', () => {
    const plan = parseDirectorPlan(sample);
    const subtitles = scenesToSubtitles(plan.scenes);
    expect(subtitles.length).toBe(2);
    expect(subtitles[0].startTime).toBe(0);
    expect(subtitles[1].startTime).toBe(5);
    expect(subtitles[1].endTime).toBe(9);
  });

  it('keeps Studio narration at its original voice speed and reserves short breathing room', () => {
    expect(durationForNarrationFile(12)).toBeCloseTo(12.25);
  });

  it('produces a ChatGPT/Gemini prompt with exact scene schema', () => {
    const prompt = directorPrompt('Title', 'Alex needs to act.', 5);
    expect(prompt).toContain('visualIndex');
    expect(prompt).toContain('visualIndex');
    expect(prompt).toContain('Alex needs to act.');
  });
});


describe('Task 1 — safe Edge TTS narration splitting', () => {
  it('retains every spoken word while keeping all segments at or below 3000 characters', () => {
    const script = ('Break the loop today. Close the phone and take the first step. ').repeat(160).trim();
    const chunks = splitNarrationForEdgeTts(script);
    expect(chunks.length).toBeGreaterThan(1);
    expect(chunks.every(s => s.length > 0 && s.length <= EDGE_TTS_MAX_SEGMENT_CHARS)).toBe(true);
    expect(chunks.join(' ').replace(/\s+/g, ' ')).toBe(script.replace(/\s+/g, ' '));
  });

  it('handles a long word without splitting Unicode surrogate pairs', () => {
    const script = ('🧠').repeat(1700); // 3400 UTF-16 code units, with no whitespace
    const chunks = splitNarrationForEdgeTts(script);
    expect(chunks.join('')).toBe(script);
    expect(chunks.every(s => s.length <= 3000)).toBe(true);
    expect(chunks.every(s => !/[\uD800-\uDBFF]$/.test(s) && !/^[\uDC00-\uDFFF]/.test(s))).toBe(true);
    expect(splitNarrationForEdgeTts('   ')).toEqual([]);
  });

  it('splits imported oversized narration into scenes sharing the existing asset', () => {
    const narration = ('This is a long sentence about continuity. ').repeat(130).trim();
    const plan = parseDirectorPlan(JSON.stringify({ title: 'History', scenes: [{
      title: 'Camera stays on the same image', narration, visualIndex: 7,
      effect: 'zoom', transition: 'fade', sfx: 'whoosh',
    }] }));
    expect(plan.scenes.length).toBeGreaterThan(1);
    expect(plan.scenes.every(scene => scene.narration.length <= 3000 && scene.visualIndex === 7)).toBe(true);
    expect(plan.scenes.map(s => s.narration).join(' ')).toBe(narration);
    expect(plan.scenes[0].sfx).toBe('whoosh');
    expect(plan.scenes[1].sfx).toBe('');
    expect(plan.scenes[1].transition).toBe('none');
    expect(new Set(plan.scenes.map(s => s.id)).size).toBe(plan.scenes.length);
  });

  it('splits a manually edited scene before it reaches the voice endpoint', () => {
    const scene = parseDirectorPlan('{"scenes":[{"narration":"Short text."}]}').scenes[0];
    const edited = { ...scene, narration: 'long '.repeat(1200).trim(), imageUrl: '/uploads/image/img.png', audioUrl: '/uploads/audio/old.mp3' };
    const normalized = splitStudioScenesForEdgeTts([edited]);
    expect(normalized.length).toBeGreaterThan(1);
    expect(normalized.every(s => s.narration.length <= 3000 && s.imageUrl === edited.imageUrl && s.audioUrl === '')).toBe(true);
    expect(normalized.map(s => s.narration).join(' ')).toBe(edited.narration);
    expect(edited.audioUrl).toBe('/uploads/audio/old.mp3');
  });

  it('also handles an unbroken 4500-character word in the local draft path', () => {
    const draft = draftFromScript('Big word', 'x'.repeat(4500));
    expect(draft.scenes.length).toBe(2);
    expect(draft.scenes.map(s => s.narration).join('')).toBe('x'.repeat(4500));
    expect(draft.scenes.every(s => s.narration.length <= 3000)).toBe(true);
  });

  it('rejects an import if splitting would exceed the 80-scene project ceiling', () => {
    const scenes = Array.from({ length: 80 }, (_, index) => ({
      narration: index === 0 ? 'word '.repeat(850) : 'Brief.',
    }));
    expect(() => parseDirectorPlan(JSON.stringify({ scenes }))).toThrow(/80-scene/);
  });
});
