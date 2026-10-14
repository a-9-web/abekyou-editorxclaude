import { describe, expect, it } from 'vitest';
import {
  draftFromScript, parseDirectorPlan, sceneToClips, scenesToSubtitles,
  durationForNarrationFile, directorPrompt,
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
