import { describe,expect,it } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';
const page=readFileSync(path.join(process.cwd(),'app/studio/page.tsx'),'utf8');
const voice=page.split('{activeTab === 4 &&')[1]?.split('{activeTab === 5 &&')[0]??'';
describe('Voiceover Studio unified workspace',()=>{
  it('displays the three production audio cards and scene controls',()=>{
    expect(voice).toContain('Voiceover Studio');
    expect(voice).toContain('Scene Narration & Audio Deck');
    expect(voice).toContain('Soundtrack & Audio Ambiance');
    expect(voice).toContain('Generate All Scenes Voiceover');
    expect(voice).toContain('Regenerate Voice');
    expect(voice).toContain('Upload Custom Audio');
    expect(voice).toContain('Continue to Step 5: Timeline & Subtitles');
  });
  it('switches provider-specific settings and auditions',()=>{
    expect(voice).toContain("voiceEngine==='kokoro'");
    expect(voice).toContain("voiceEngine==='gemini'");
    expect(voice).toContain("voiceEngine==='edge'");
    expect(voice).toContain('auditionKokoroVoice()');
    expect(voice).toContain('auditionGeminiVoice()');
    expect(voice).toContain('testVoice()');
  });
  it('connects persisted background-music trim to player and final render',()=>{
    expect(page.replace(/\s+/g,'')).toContain('bgmStartTime,bgmEndTime,resolution:exportResolution');
    expect(page.replace(/\s+/g,'')).toContain('bgmVolume,bgmStartTime,bgmEndTime');
    expect(voice).toContain('Reset BGM Trim');
    expect(voice).toContain('Upload SFX');
  });
});
