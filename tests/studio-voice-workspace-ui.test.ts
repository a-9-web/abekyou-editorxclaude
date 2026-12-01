import { describe,expect,it } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';
const page=readFileSync(path.join(process.cwd(),'app/studio/page.tsx'),'utf8');
const voice=page.split('{activeTab === 3 &&')[1]?.split('{activeTab === 4 &&')[0]??'';
describe('Voiceover Studio unified workspace',()=>{
  it('displays the three production audio cards and scene controls',()=>{
    expect(voice).toContain('Storyboard');
    expect(voice).toContain('Storyboard Canvas');
    expect(voice).toContain('Add music');
    expect(voice).toContain('🎙 Generate All Voiceover');
    expect(voice).toContain('regenerateSceneVoice(index)');
    expect(voice).toContain('Add narrator');
    expect(voice).toContain('Open full Preview & Export');
  });
  it('switches provider-specific settings and auditions',()=>{
    expect(page).toContain("voiceEngine==='kokoro'");
    expect(page).toContain("voiceEngine==='gemini'");
    expect(page).toContain('voiceRouteForEngine(engine)');
    expect(page).toContain('auditionKokoroVoice');
    expect(page).toContain('auditionGeminiVoice');
    expect(page).toContain('testVoice');
  });
  it('connects persisted background-music trim to player and final render',()=>{
    expect(page.replace(/\s+/g,'')).toContain('bgmStartTime,bgmEndTime,resolution:exportResolution');
    expect(page.replace(/\s+/g,'')).toContain('bgmVolume,bgmStartTime,bgmEndTime');
    expect(voice).toContain('BGM trim start');
    expect(voice).toContain('Audio elements & sound effects');
  });
});
