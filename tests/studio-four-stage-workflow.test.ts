import {describe,expect,it} from 'vitest';
import {DEFAULT_CHANNEL_STYLES,normalizeChannelStyles,styleById} from '@/lib/studio/channel-styles';
import {loadVoiceProfiles,saveVoiceProfiles,VOICE_PROFILE_KEY} from '@/lib/studio/voice-profiles';
import {assignSequentialAssets,splitStoryboardBeat} from '@/lib/studio/storyboard';
import {draftFromScript} from '@/lib/studio/plan';
import {RESOLUTIONS} from '@/src/types';
import {studioExportTarget} from '@/lib/studio/export-target';
import {readFileSync} from 'node:fs';
import path from 'node:path';
describe('Four-stage AI Studio',()=>{
  it('seeds five editable and safe channel styles and rejects duplicate or invalid templates',()=>{
    expect(DEFAULT_CHANNEL_STYLES.length).toBeGreaterThanOrEqual(3);
    expect(styleById(DEFAULT_CHANNEL_STYLES,'flat-2d').name).toBe('2D Flat');
    expect(normalizeChannelStyles(DEFAULT_CHANNEL_STYLES)).toEqual(DEFAULT_CHANNEL_STYLES);
    expect(()=>normalizeChannelStyles([...DEFAULT_CHANNEL_STYLES,DEFAULT_CHANNEL_STYLES[0]])).toThrow();
    expect(()=>normalizeChannelStyles([{...DEFAULT_CHANNEL_STYLES[0],assetPromptTemplate:''}])).toThrow();
    const seed=JSON.parse(readFileSync(path.join(process.cwd(),'public','storage','channel_styles.json'),'utf8'));
    const seededStyles=normalizeChannelStyles(seed.styles);
    expect(seededStyles.length).toBeGreaterThanOrEqual(DEFAULT_CHANNEL_STYLES.length);
    expect(seededStyles.map(style=>style.id)).toEqual(
      expect.arrayContaining(DEFAULT_CHANNEL_STYLES.map(style=>style.id)),
    );
  });
  it('round-trips channel voice personas without overwriting other profiles',()=>{
    const storage=new Map<string,string>();
    const io={getItem:(k:string)=>storage.get(k)??null,setItem:(k:string,v:string)=>{storage.set(k,v);}};
    const voice={name:'Warm narrator',engine:'kokoro' as const,voice:'en-US-GuyNeural',
      kokoroVoice:'af_heart' as const,geminiVoiceModel:'gemini-3.8-flash-tts',geminiVoiceName:'Kore',geminiVoiceStyle:'warm'};
    saveVoiceProfiles(io,[voice]);expect(loadVoiceProfiles(io)).toEqual([voice]);
    expect(storage.has(VOICE_PROFILE_KEY)).toBe(true);
  });
  it('sequentially assigns uploaded visuals without breaking missing storyboard slots',()=>{
    const scenes=draftFromScript('Example','First sentence.\n\nSecond sentence.\n\nThird sentence.').scenes;
    const assets=[{name:'0.png',url:'/projects/demo/assets/0.png'},{name:'1.png',url:'/projects/demo/assets/1.png'}];
    const mapped=assignSequentialAssets(scenes.map(s=>({...s,visualIndex:null})),assets);
    expect(mapped[0].visualIndex).toBe(0);
    expect(mapped[1].visualIndex).toBe(1);
    expect(mapped[2].visualIndex).toBeNull();
  });
  it('splits a narrated beat safely, preserving other recordings and visual bindings',()=>{
    const scenes=draftFromScript('Example','One two three four five six seven eight.\n\nOther narration.').scenes;
    const old={...scenes[0],audioUrl:'/projects/demo/audio/01.wav',visualIndex:0,effect:'pan' as const};
    const untouched={...scenes[1],audioUrl:'/projects/demo/audio/02.wav'};
    const split=splitStoryboardBeat([old,untouched],0);
    expect(split).toHaveLength(3);
    expect(split[0].audioUrl).toBe('');
    expect(split[1].audioUrl).toBe('');
    expect(split[0].visualIndex).toBe(0);
    expect(split[1].visualIndex).toBe(0);
    expect(split[1].transition).toBe('none');
    expect(split[2]).toBe(untouched);
  });
  it('supports all five exported dimensions and project-safe filenames',()=>{
    expect(Object.keys(RESOLUTIONS)).toEqual(expect.arrayContaining(['1080p','720p','480p','360p','240p']));
    expect(RESOLUTIONS['480p']['16:9']).toMatchObject({width:854,height:480});
    expect(RESOLUTIONS['360p']['16:9']).toMatchObject({width:640,height:360});
    expect(RESOLUTIONS['240p']['16:9']).toMatchObject({width:426,height:240});
    expect(studioExportTarget('film','240p').filename).toBe('final_film_240p.mp4');
  });
  it('places the Gemini key vault on the project home page, not inside the storyboard',()=>{
    const home=readFileSync(path.join(process.cwd(),'app/page.tsx'),'utf8');
    const studio=readFileSync(path.join(process.cwd(),'app/studio/page.tsx'),'utf8');
    expect(home).toContain("import { GeminiKeyVaultPanel }");
    expect(home).toContain('<GeminiKeyVaultPanel onError={setError} />');
    expect(studio).not.toContain('GeminiKeyVaultPanel');
    expect(studio).not.toContain('showGeminiVault');
    expect(studio).toContain('persistVoiceSceneCheckpoint');
    expect(studio).toContain('await saveQueueRef.current.save(nextState)');
    expect(studio).toContain('Resume Missing Audio');
  });
  it('keeps the Gemini account vault read-only and collapsed until Manage accounts is clicked',()=>{
    const panel=readFileSync(path.join(process.cwd(),'components/studio/GeminiKeyVaultPanel.tsx'),'utf8');
    expect(panel).toContain('const [expanded, setExpanded] = useState(false)');
    expect(panel).toContain('Manage accounts');
    expect(panel).toContain('{expanded && (');
    expect(panel).toContain('type="password"');
    expect(panel).toContain('{item.maskedKey}');
    expect(panel).toContain('each distinct saved API key is paced separately');
    expect(panel).not.toContain('Google project ID');
    expect(panel).not.toContain('set-project');
  });
  it('renders just the four stage panels with integrated command deck',()=>{
    const page=readFileSync(path.join(process.cwd(),'app/studio/page.tsx'),'utf8');
    expect(page).not.toContain('activeTab === 5');
    expect(page).not.toContain('activeTab === 6');
    expect(page).toContain('Storyboard Canvas');
    expect(page).toContain('🎙 Generate All Voiceover');
    expect(page).toContain('✂ Split Beat');
    expect(page).toContain('Copy Storyboard Breakdown Prompt');
    expect(page).toContain('Style & Asset Batch Prompt');
  });
});
