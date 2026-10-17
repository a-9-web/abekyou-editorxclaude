import { describe,expect,it } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';
const page=readFileSync(path.join(process.cwd(),'app/studio/page.tsx'),'utf8');
const voice=page.split('{activeTab === 3 &&')[1]?.split('{activeTab === 4 &&')[0]??'';
describe('Voiceover Studio unified workspace',()=>{
  it('displays the three production audio cards and scene controls',()=>{
    expect(voice).toContain('Voiceover Studio');
    expect(voice).toContain('Storyboard Assembly & Scene Director Deck');
    expect(voice).toContain('Soundtrack & Audio Ambiance');
    expect(voice).toContain('🎙 Generate All Voiceover');
    expect(voice).toContain('regenerateSceneVoice(index)');
    expect(voice).toContain('Upload Voice');
    expect(voice).toContain('Continue to Preview & Export');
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
