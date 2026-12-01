'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Player, type PlayerRef, type CallbackListener } from '@remotion/player';
import { ProductVideo } from '@/src/ProductVideo';
import { computeTotalFrames } from '@/src/timeline';
import { useAppStore } from '@/lib/store';
import type { Subtitle, VideoResolution } from '@/src/types';
import { CHANNEL_SUBTITLE_PRESETS, DEFAULT_CHANNEL_SUBTITLES,
  normalizeChannelSubtitles, applyChannelSubtitleSettings, readChannelSubtitleDefault,
  saveChannelSubtitleDefault, type ChannelSubtitleSettings } from '@/lib/subtitlePresets';
import { calculateStudioApproval } from '@/lib/studio/approval-checklist';
import type { StudioExportRecord } from '@/lib/studio/export-target';
import { createProjectSaveQueue } from '@/lib/studio/project-persistence';
import { lockDirectionScenes } from '@/lib/studio/scene-lock';
import { adoptProjectMedia, uploadProjectMedia } from '@/lib/studio/project-client';
import { StudioPipelineNav } from '@/components/studio/StudioPipelineNav';
import { STUDIO_STEPS, normalizeStudioTab, migrateLegacyStudioTab, studioStepCompletion, studioSpeakingTime, studioWordCount,
  type StudioTab } from '@/lib/studio/navigation';
import { CopyPromptButton } from '@/components/studio/CopyPromptButton';
import { DEFAULT_CHANNEL_STYLES,styleById,normalizeChannelStyles,type ChannelStyle } from '@/lib/studio/channel-styles';
import {loadVoiceProfiles,saveVoiceProfiles,type VoiceProfile} from '@/lib/studio/voice-profiles';
import {assignSequentialAssets,splitStoryboardBeat} from '@/lib/studio/storyboard';
import {insertStoryboardScene,deleteStoryboardScene,moveStoryboardScene,updateStoryboardNarration} from '@/lib/studio/storyboard-ops';
import { applyNarrationResult, applySingleSceneNarration, voiceRouteForEngine, KOKORO_VOICES,
  type VoiceEngine, type KokoroVoice, type NarrationResponse } from '@/lib/studio/production-voice';
import { PendingAssetDropZone } from '@/components/studio/PendingAssetDropZone';
import { reconcilePendingAssetIndices, resolvePendingAsset, type DirectionMode, type DirectionReviewResult } from '@/lib/studio/dual-direction';
import { buildAssetGenerationPrompt, buildProDirectionPrompt, buildStoryboardBreakdownPrompt, normalizeVisualStyle, normalizeBatchSize,
  type SceneBatchSize, type PromptBuildInput } from '@/lib/studio/prompts';
import { type AppliedVisualPlan, type VisualSuggestion } from '@/lib/studio/vision';
import { type VisionDirection } from '@/lib/studio/direction';
import { expandVisualFiles } from '@/lib/utils/expandVisualFiles';

import {
  draftFromScript, durationForNarrationFile, parseDirectorPlan,
  sceneToClips, scenesToSubtitles, splitStudioScenesForEdgeTts,
  type StudioAsset, type StudioScene, type SceneEffect, type SceneTransition,
} from '@/lib/studio/plan';

const VOICES = [
  ['en-US-GuyNeural', 'Guy · US male'],
  ['en-US-AriaNeural', 'Aria · US female'],
  ['en-US-ChristopherNeural', 'Christopher · US male'],
  ['en-US-JennyNeural', 'Jenny · US female'],
  ['en-GB-RyanNeural', 'Ryan · UK male'],
  ['en-GB-SoniaNeural', 'Sonia · UK female'],
];


function mediaDuration(url: string): Promise<number> {
  return new Promise((resolve, reject) => {
    const audio = new Audio();
    const timeout = window.setTimeout(() => { audio.src = ''; reject(new Error('Audio metadata timed out.')); }, 15000);
    audio.onloadedmetadata = () => {
      window.clearTimeout(timeout);
      const seconds = audio.duration;
      audio.src = '';
      if(Number.isFinite(seconds) && seconds > 0) resolve(seconds);
      else reject(new Error('Invalid audio duration.'));
    };
    audio.onerror = () => { window.clearTimeout(timeout); reject(new Error('Could not read the audio file.')); };
    audio.preload = 'metadata';
    audio.src = url;
  });
}
function soundKey(name: string) { return name.replace(/\.[^.]+$/, '').toLowerCase().replace(/[^a-z0-9]/g, ''); }
export default function StudioPage() {
  const [title, setTitle] = useState('My YouTube Story');
  const [projectSlug,setProjectSlug] = useState('');
  const [projectChoices,setProjectChoices] = useState<Array<{slug:string;title:string}>>([]);
  const saveQueueRef = useRef<ReturnType<typeof createProjectSaveQueue> | null>(null);
  const skipInitialSaveRef=useRef(true);
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latestProjectStateRef = useRef<Record<string,unknown>>({});
  const lastCheckpointScenesRef = useRef<StudioScene[] | null>(null);
  const [saveState,setSaveState] = useState<'loading'|'saved'|'saving'|'error'>('loading');
  const [activeTab, setActiveTab] = useState<StudioTab>(1);
  const [visualStyle, setVisualStyle] = useState('stickman');
  const [customStyle, setCustomStyle] = useState('');
  const [channelStyles,setChannelStyles] = useState<ChannelStyle[]>(DEFAULT_CHANNEL_STYLES);
  const [channelStyleId,setChannelStyleId] = useState('stickman');
  const [styleSaving,setStyleSaving] = useState(false);
  const [styleDraft,setStyleDraft] = useState<ChannelStyle|null>(null);
  const [styleDeleteConfirmation,setStyleDeleteConfirmation] = useState<string|null>(null);
  const [storyboardZoom,setStoryboardZoom] = useState(100);
  const [narratorScene,setNarratorScene] = useState<number|null>(null);
  const [narratorPanel,setNarratorPanel] = useState<'voiceover'|'avatar'>('voiceover');
  const [narratorApplyAll,setNarratorApplyAll] = useState(false);
  const [selectedVoiceChoice,setSelectedVoiceChoice] = useState('');
  const [assetDragOver,setAssetDragOver] = useState(false);
  const [musicPanel,setMusicPanel] = useState(false);
  const [elementsPanel,setElementsPanel] = useState(false);
  const [voiceProfiles,setVoiceProfiles] = useState<VoiceProfile[]>([]);
  const [personaName,setPersonaName] = useState('');
  const [personaSelection,setPersonaSelection] = useState('');
  const [batchSize, setBatchSize] = useState<SceneBatchSize>(20);
  const [customBatchInput, setCustomBatchInput] = useState('21');
  const [hydrated, setHydrated] = useState(false);
  const [script, setScript] = useState('');
  const [scenes, setScenes] = useState<StudioScene[]>([]);
  const [assets, setAssets] = useState<StudioAsset[]>([]);
  const [subtitleOverrides, setSubtitleOverrides] = useState<Subtitle[] | null>(null);
  const [visionMatches, setVisionMatches] = useState<VisualSuggestion[]>([]);
  const [visionDirection, setVisionDirection] = useState<VisionDirection>({ cues: [], needs: [], cuts: [] });
  const [lastAppliedVision, setLastAppliedVision] = useState<AppliedVisualPlan['details']>([]);
  const [sfxLibrary, setSfxLibrary] = useState<StudioAsset[]>([]);
  const [bgmUrl, setBgmUrl] = useState('');
  const [bgmVolume, setBgmVolume] = useState(0.22);
  const [bgmStartTime,setBgmStartTime] = useState(0);
  const [bgmEndTime,setBgmEndTime] = useState<number|null>(null);
  const [bgmDuration,setBgmDuration] = useState(0);
  const [audioProgress,setAudioProgress] = useState('');
  const [subtitleSettings, setSubtitleSettings] = useState<ChannelSubtitleSettings>(() => ({...DEFAULT_CHANNEL_SUBTITLES}));
  const subtitleAccentColor = subtitleSettings.accentColor;
  const [exportResolution, setExportResolution] = useState<VideoResolution>('1080p');
  const [lastExport, setLastExport] = useState<StudioExportRecord | null>(null);
  const [renderProgress,setRenderProgress] = useState<number|null>(null);
  const [renderPhase,setRenderPhase] = useState('');
  const cinemaPlayerRef=useRef<PlayerRef>(null);
  const [cinemaFrame,setCinemaFrame]=useState(0);
  const [voice, setVoice] = useState('en-US-GuyNeural');
  const [voiceEngine, setVoiceEngine] = useState<VoiceEngine>('gemini');
  const [kokoroVoice, setKokoroVoice] = useState<KokoroVoice>('af_heart');
  const [voiceSampleUrl, setVoiceSampleUrl] = useState('');
  const [geminiVoiceSampleUrl, setGeminiVoiceSampleUrl] = useState('');
  const [geminiVoiceModel, setGeminiVoiceModel] = useState('gemini-3.8-flash-tts');
  const [geminiVoiceName, setGeminiVoiceName] = useState('Kore');
  const [geminiVoiceStyle, setGeminiVoiceStyle] = useState('Calm, warm, conversational storyteller. Thoughtful pauses; natural breath and subtle emotional emphasis, not an announcer.');
  const [voiceTestText, setVoiceTestText] = useState('');
  const [directorJson, setDirectorJson] = useState('');
  const [directionMode, setDirectionMode] = useState<DirectionMode>('reviewer');
  const [directionReport, setDirectionReport] = useState<DirectionReviewResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const [approved, setApproved] = useState(false);

  // Disk project is the sole source of truth; the old singleton localStorage
  // draft can only be imported from the project hub with explicit confirmation.
  useEffect(()=>{
    let cancelled=false;
    const initialize=async()=>{
      const slug=new URLSearchParams(window.location.search).get('project');
      if(!slug){window.location.replace('/');return;}
      try {
        const res=await fetch('/api/studio/projects/'+encodeURIComponent(slug),{cache:'no-store'});
        const body=await res.json().catch(()=>({}));
        if(!res.ok || !body.project) throw new Error(body.error||'Project not found.');
        if(cancelled)return;
        const data=body.project as Record<string,unknown>;
        saveQueueRef.current=createProjectSaveQueue(slug,Number(data.revision));
        setProjectSlug(slug);
        setVoiceProfiles(loadVoiceProfiles(window.localStorage));
        void fetch('/api/studio/channel-styles',{cache:'no-store'}).then(r=>r.json()).then(payload=>{
          if(!cancelled && Array.isArray(payload.styles))setChannelStyles(normalizeChannelStyles(payload.styles));
        }).catch(()=>{ /* Use bundled defaults if catalog unavailable. */ });
        const channelDefault=readChannelSubtitleDefault(window.localStorage);
        if(channelDefault)setSubtitleSettings(channelDefault);
        if(typeof data.title==='string')setTitle(data.title);
        setActiveTab(data.pipelineVersion===4?normalizeStudioTab(data.activeTab):migrateLegacyStudioTab(data.activeTab));
        if(['gemini','kokoro','edge'].includes(String(data.voiceEngine)))setVoiceEngine(data.voiceEngine as VoiceEngine);
        if(typeof data.voice==='string' && VOICES.some(([id])=>id===data.voice))setVoice(data.voice);
        if(KOKORO_VOICES.includes(data.kokoroVoice as KokoroVoice))setKokoroVoice(data.kokoroVoice as KokoroVoice);
        if(typeof data.geminiVoiceModel==='string' && ['gemini-3.8-flash-tts','gemini-3.8-flash-lite-tts'].includes(data.geminiVoiceModel))setGeminiVoiceModel(data.geminiVoiceModel);
        if(typeof data.geminiVoiceName==='string' && ['Kore','Puck','Charon','Zephyr','Fenrir'].includes(data.geminiVoiceName))setGeminiVoiceName(data.geminiVoiceName);
        if(typeof data.geminiVoiceStyle==='string')setGeminiVoiceStyle(data.geminiVoiceStyle.slice(0,400));
        if(typeof data.visualStyle==='string')setVisualStyle(normalizeVisualStyle(data.visualStyle));
        if(typeof data.channelStyleId==='string')setChannelStyleId(data.channelStyleId);
        if(data.batchSize!==undefined){
          const value=normalizeBatchSize(data.batchSize);
          setBatchSize(value);if(value!=='all')setCustomBatchInput(String(value));
        }
        if(typeof data.customStyle==='string')setCustomStyle(data.customStyle);
        if(typeof data.script==='string')setScript(data.script);
        if(Array.isArray(data.scenes)){setScenes(data.scenes as StudioScene[]);}
        if(Array.isArray(data.assets))setAssets(data.assets as StudioAsset[]);
        if(Array.isArray(data.subtitleOverrides))setSubtitleOverrides(data.subtitleOverrides as Subtitle[]);
        if(Array.isArray(data.sfxLibrary))setSfxLibrary(data.sfxLibrary as StudioAsset[]);
        if(typeof data.bgmUrl==='string')setBgmUrl(data.bgmUrl);
        if(typeof data.bgmStartTime==='number')setBgmStartTime(data.bgmStartTime);
        if(typeof data.bgmEndTime==='number'||data.bgmEndTime===null)setBgmEndTime(data.bgmEndTime as number|null);
        if(data.subtitleSettings)setSubtitleSettings(normalizeChannelSubtitles(data.subtitleSettings));
        if(['240p','360p','480p','720p','1080p'].includes(String(data.exportResolution)))setExportResolution(data.exportResolution as VideoResolution);
        if(typeof data.bgmVolume==='number'&&Number.isFinite(data.bgmVolume))setBgmVolume(Math.max(0,Math.min(1,data.bgmVolume)));
        if(typeof data.directorJson==='string')setDirectorJson(data.directorJson);
        if(Array.isArray(data.visionMatches))setVisionMatches(data.visionMatches as VisualSuggestion[]);
        if(data.visionDirection&&typeof data.visionDirection==='object')setVisionDirection(data.visionDirection as VisionDirection);
        if(Array.isArray(data.lastAppliedVision))setLastAppliedVision(data.lastAppliedVision as AppliedVisualPlan['details']);
        if(data.directionReport&&typeof data.directionReport==='object')setDirectionReport(data.directionReport as DirectionReviewResult);
        if(typeof data.customBatchInput==='string')setCustomBatchInput(data.customBatchInput);
        if(typeof data.voiceSampleUrl==='string')setVoiceSampleUrl(data.voiceSampleUrl);
        if(typeof data.geminiVoiceSampleUrl==='string')setGeminiVoiceSampleUrl(data.geminiVoiceSampleUrl);
        if(typeof data.voiceTestText==='string')setVoiceTestText(data.voiceTestText);
        if(data.directionMode==='reviewer'||data.directionMode==='generator')setDirectionMode(data.directionMode);
        if(data.lastExport && typeof data.lastExport==='object' &&
          typeof (data.lastExport as {url?:unknown}).url==='string' &&
          typeof (data.lastExport as {filename?:unknown}).filename==='string')
          setLastExport({
            url: (data.lastExport as {url:string}).url,
            filename: (data.lastExport as {filename:string}).filename,
            resolution: ['240p','360p','480p','720p','1080p'].includes(String((data.lastExport as {resolution?:string}).resolution)) ? (data.lastExport as {resolution:VideoResolution}).resolution : '1080p',
            timestamp: typeof (data.lastExport as {timestamp?:unknown}).timestamp === 'string'
              ? (data.lastExport as {timestamp:string}).timestamp
              : typeof data.updatedAt === 'string' ? data.updatedAt : new Date().toISOString(),
          });
        setHydrated(true);setSaveState('saved');
      }catch(err){if(!cancelled){setError(err instanceof Error?err.message:String(err));setSaveState('error');}}
    };
    void initialize();
    return()=>{cancelled=true;};
  },[]);

  // Debounced, revision-safe disk autosave, serialized in original edit order.
  // In-progress writes cannot be overtaken by a later React render.
  const projectSnapshot=useMemo<Record<string,unknown>>(()=>({
    title,activeTab,pipelineVersion:4,visualStyle,channelStyleId,customStyle,batchSize,script,scenes,assets,
    sfxLibrary,bgmUrl,bgmVolume,bgmStartTime,bgmEndTime,voice,voiceEngine,kokoroVoice,
    geminiVoiceModel,geminiVoiceName,geminiVoiceStyle,
    subtitleAccentColor,subtitleSettings,exportResolution,subtitleOverrides,
    directorJson,directionMode,directionReport,visionMatches,visionDirection,lastAppliedVision,
    voiceSampleUrl,geminiVoiceSampleUrl,voiceTestText,customBatchInput,
    lastExport,assetPrompt:undefined,proPrompt:undefined,
  }),[title,activeTab,visualStyle,channelStyleId,customStyle,batchSize,script,scenes,assets,
    sfxLibrary,bgmUrl,bgmVolume,bgmStartTime,bgmEndTime,voice,voiceEngine,kokoroVoice,
    geminiVoiceModel,geminiVoiceName,geminiVoiceStyle,
    subtitleAccentColor,subtitleSettings,exportResolution,subtitleOverrides,directorJson,directionMode,
    directionReport,visionMatches,visionDirection,lastAppliedVision,
    voiceSampleUrl,geminiVoiceSampleUrl,voiceTestText,customBatchInput,lastExport]);
  // Prompt sidecars are set below, after memoized prompt generation.
  const flushProject=useCallback(async()=>{
    if(!hydrated||!projectSlug||!saveQueueRef.current)return;
    if(saveTimerRef.current){clearTimeout(saveTimerRef.current);saveTimerRef.current=null;}
    setSaveState('saving');
    try {
      await saveQueueRef.current.save(latestProjectStateRef.current);
      setSaveState('saved');
    }catch(err){
      setSaveState('error');
      const msg=err instanceof Error?err.message:String(err);
      setError('Project autosave failed: '+msg);
      throw err;
    }
  },[hydrated,projectSlug]);
  useEffect(()=>{
    if(!hydrated||!projectSlug)return;
    // Loading a project is not an edit: don't increment its revision merely
    // by opening a browser tab, or simultaneous readers would conflict.
    if(skipInitialSaveRef.current){skipInitialSaveRef.current=false;return;}
    if (lastCheckpointScenesRef.current && projectSnapshot.scenes === lastCheckpointScenesRef.current) {
      lastCheckpointScenesRef.current = null;
      return;
    }
    if(saveTimerRef.current)clearTimeout(saveTimerRef.current);
    saveTimerRef.current=setTimeout(()=>{void flushProject().catch(()=>{});},650);
    return()=>{if(saveTimerRef.current)clearTimeout(saveTimerRef.current);};
  },[hydrated,projectSlug,projectSnapshot,flushProject]);
  useEffect(()=>{
    if(!hydrated || !projectSlug)return;
    let live=true;
    void fetch('/api/studio/projects',{cache:'no-store'})
      .then(r=>r.json())
      .then(result=>{if(live && Array.isArray(result.projects))
        setProjectChoices(result.projects.map((p:{slug:string;title:string})=>({slug:p.slug,title:p.title})));})
      .catch(()=>{ /* project still works when library listing is unavailable */ });
    return()=>{live=false;};
  },[hydrated,projectSlug]);
  const navigateToProject=async(slug?:string)=>{
    if(busy)return;
    try {
      await flushProject();
      window.location.assign(slug?'/studio?project='+encodeURIComponent(slug):'/');
    }catch{ /* stay here so unsaved changes are visible */ }
  };

  const setScene = useCallback((index: number, change: Partial<StudioScene>) => {
    if ('duration' in change || 'narration' in change || 'audioUrl' in change) setSubtitleOverrides(null);
    setApproved(false);
    if ('visualIndex' in change || 'visualPrompt' in change || 'narration' in change) {
      setVisionMatches([]);
      setLastAppliedVision([]);
    }
    setScenes(previous => previous.map((item, i) => i === index
      ? { ...item, ...(('narration' in change || 'audioUrl' in change) ? {
          wordTimings: undefined, wordTimingsAudioUrl: undefined,
        } : {}), ...change }
      : item));
  }, []);
  const preparedScenes = useMemo(() => scenes.map(scene => {
    if (scene.sfxUrl || !scene.sfx) return scene;
    const key = soundKey(scene.sfx);
    const found = sfxLibrary.find(asset => soundKey(asset.name) === key || soundKey(asset.name).includes(key));
    return found ? { ...scene, sfxUrl: found.url } : scene;
  }), [scenes, sfxLibrary]);
  const clips = useMemo(() => sceneToClips(preparedScenes, assets), [preparedScenes, assets]);
  const subtitles = useMemo(() => applyChannelSubtitleSettings(
    subtitleOverrides ?? scenesToSubtitles(preparedScenes, { accentColor: subtitleAccentColor }), subtitleSettings),
    [preparedScenes, subtitleOverrides, subtitleAccentColor, subtitleSettings]);
  const frames = Math.max(30, computeTotalFrames(clips));
  // Use the same Remotion composition in the cinema player and export.
  // Throttled player time updates avoid re-rendering the full UI on every frame.
  useEffect(()=>{
    if((activeTab!==3 && activeTab!==4) || !clips.length || !cinemaPlayerRef.current)return;
    const player=cinemaPlayerRef.current;
    const onTimeUpdate:CallbackListener<'timeupdate'>=event=>setCinemaFrame(event.detail.frame);
    const onSeeked:CallbackListener<'seeked'>=event=>setCinemaFrame(event.detail.frame);
    player.addEventListener('timeupdate',onTimeUpdate);
    player.addEventListener('seeked',onSeeked);
    return()=>{
      player.removeEventListener('timeupdate',onTimeUpdate);
      player.removeEventListener('seeked',onSeeked);
    };
  },[activeTab,clips.length,frames]);

  const unmatched = clips.filter(c => !c.imageUrl).length;
  const unvoiced = clips.filter(c => !c.audioUrl).length;
  const missingSfx = preparedScenes.filter(s => s.sfx && !s.sfxUrl).length;
  const seconds = clips.reduce((sum, clip) => sum + clip.duration, 0);
  const approvalChecklist = useMemo(() => calculateStudioApproval(preparedScenes, clips, assets), [preparedScenes, clips, assets]);
  const wordCount = useMemo(() => studioWordCount(script), [script]);
  const stepCompletion = useMemo(() => studioStepCompletion({
    script, assetCount: assets.length, sceneCount: scenes.length,
    voicedScenes: scenes.filter(scene => !!scene.audioUrl).length,
    matchedScenes: approvalChecklist.matchedScenes, hasSubtitles: subtitles.length > 0, approved,
  }), [script, assets.length, scenes, approvalChecklist.matchedScenes, subtitles.length, approved]);
  const currentChannelStyle=styleById(channelStyles,channelStyleId);
  const editingStyle=styleDraft??currentChannelStyle;
  const styleDescription=channelStyleId==='custom'?customStyle:editingStyle.assetPromptTemplate;
  const promptOptions = useMemo<PromptBuildInput>(() => ({
    title, script, visualStyle:'custom', customStyle:styleDescription, batchSize,
    existingVisuals: assets.map((asset, index) => ({ index, name: asset.name })),
    existingScenes: scenes.map(scene => ({ title: scene.title, narration: scene.narration,
      visualPrompt: scene.visualPrompt, visualIndex: scene.visualIndex })),
  }), [title, script, styleDescription, batchSize, assets, scenes]);
  const assetPrompt = useMemo(() => buildAssetGenerationPrompt(promptOptions), [promptOptions]);
  const proPrompt = useMemo(() => buildProDirectionPrompt({
    ...promptOptions,customStyle:channelStyleId==='custom'?customStyle:currentChannelStyle.storyboardPromptTemplate,
  }), [promptOptions,channelStyleId,customStyle,currentChannelStyle.storyboardPromptTemplate]);
  const storyboardPrompt=useMemo(()=>buildStoryboardBreakdownPrompt(promptOptions,editingStyle.storyboardPromptTemplate),[promptOptions,editingStyle.storyboardPromptTemplate]);
  useEffect(()=>{
    latestProjectStateRef.current={...projectSnapshot,assetPrompt,proPrompt};
  },[projectSnapshot,assetPrompt,proPrompt]);

  const resetProject = () => {
    if (busy) return;
    if (!window.confirm('Reset this Studio project? This removes the saved script, scene plan, image assignments, voices, captions, music and preview from Studio. You cannot undo this action. Uploaded media files on disk will not be deleted by this reset. Optional retention cleanup applies only if configured.')) return;
    // Clear ONLY this project's persisted state. Other project folders and
    // independently saved channel defaults remain untouched.
    useAppStore.getState().reset();
    setTitle('My YouTube Story');
    setActiveTab(1);
    setVisualStyle('stickman');setChannelStyleId('stickman');
    try {
      const currentDefault = readChannelSubtitleDefault(window.localStorage);
      setSubtitleSettings(currentDefault ?? {...DEFAULT_CHANNEL_SUBTITLES});
    } catch { setSubtitleSettings({...DEFAULT_CHANNEL_SUBTITLES}); }
    setLastExport(null);
    setExportResolution('1080p');
    setCustomStyle('');
    setBatchSize(20);
    setCustomBatchInput('21');
    setScript('');
    setScenes([]);
    setAssets([]);
    setSubtitleOverrides(null);
    setVisionMatches([]);
    setVisionDirection({ cues: [], needs: [], cuts: [] });
    setLastAppliedVision([]);
    setSfxLibrary([]);
    setBgmUrl('');
    setBgmVolume(0.22);setBgmStartTime(0);setBgmEndTime(null);setBgmDuration(0);
    setVoice('en-US-GuyNeural');
    setVoiceEngine('gemini');
    setKokoroVoice('af_heart');
    setGeminiVoiceModel('gemini-3.8-flash-tts');
    setGeminiVoiceName('Kore');
    setGeminiVoiceStyle('Calm, warm, conversational storyteller. Thoughtful pauses; natural breath and subtle emotional emphasis, not an announcer.');
    setVoiceSampleUrl('');
    setGeminiVoiceSampleUrl('');
    setVoiceTestText('');
    setDirectorJson('');
    setDirectionMode('reviewer');
    setDirectionReport(null);
    
    setApproved(false);
    setError('');
    setStatus('New blank Studio project ready. Uploaded media files remain on disk; delete them separately if needed.');
  };

  const editChannelStyle=(key:'name'|'assetPromptTemplate'|'storyboardPromptTemplate',value:string)=>{
    setStyleDraft(current=>current?{...current,[key]:value}:null);
  };
  const addChannelStyle=()=>{
    if(channelStyles.length>=40)return;
    const id='my-style-'+crypto.randomUUID().slice(0,12);
    setStyleDraft({...currentChannelStyle,id,name:'New Channel Style'});
    setStyleDeleteConfirmation(null);
  };
  const persistChannelStyles=async(next:ChannelStyle[])=>{
    if(styleSaving)return false;
    setStyleSaving(true);setError('');
    try{
      const response=await fetch('/api/studio/channel-styles',{method:'PUT',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({styles:next})});
      const body=await response.json().catch(()=>({}));
      if(!response.ok)throw new Error(String(body.error||'Style save failed.'));
      setChannelStyles(normalizeChannelStyles(body.styles));
      setStatus('Channel style templates saved to public/storage/channel_styles.json.');
      return true;
    }catch(err){setError(err instanceof Error?err.message:String(err));return false;}
    finally{setStyleSaving(false);}
  };
  const saveStyleDraft=async()=>{
    if(!styleDraft)return;
    const next=channelStyles.some(style=>style.id===styleDraft.id)?
      channelStyles.map(style=>style.id===styleDraft.id?styleDraft:style):[...channelStyles,styleDraft];
    if(await persistChannelStyles(next)){setChannelStyleId(styleDraft.id);setStyleDraft(null);setStyleDeleteConfirmation(null);}
  };
  const deleteChannelStyle=async(id:string)=>{
    if(DEFAULT_CHANNEL_STYLES.some(style=>style.id===id))return;
    if(styleDeleteConfirmation!==id){setStyleDeleteConfirmation(id);return;}
    if(await persistChannelStyles(channelStyles.filter(style=>style.id!==id))){
      setStyleDeleteConfirmation(null);setStyleDraft(null);setChannelStyleId('stickman');
    }
  };
  const saveVoicePersona=()=>{
    const name=personaName.trim();
    if(!name||name.length>60){setError('Give the voice profile a name (1–60 characters).');return;}
    const profile:VoiceProfile={name,engine:voiceEngine,voice,kokoroVoice,
      geminiVoiceModel,geminiVoiceName,geminiVoiceStyle};
    const next=[...voiceProfiles.filter(item=>item.name!==name),profile];
    saveVoiceProfiles(window.localStorage,next);setVoiceProfiles(next);setPersonaSelection(name);
    setStatus('Voice persona saved: '+name);
  };
  const loadVoicePersona=(name:string)=>{
    setPersonaSelection(name);
    const chosen=voiceProfiles.find(item=>item.name===name);
    if(!chosen)return;
    setVoiceEngine(chosen.engine);setVoice(chosen.voice);setKokoroVoice(chosen.kokoroVoice);
    setGeminiVoiceModel(chosen.geminiVoiceModel);setGeminiVoiceName(chosen.geminiVoiceName);
    setGeminiVoiceStyle(chosen.geminiVoiceStyle);setApproved(false);
  };
  const insertScene=(index:number)=>{
    try{
      setScenes(current=>insertStoryboardScene(current,index,crypto.randomUUID()));
      setApproved(false);setLastExport(null);setSubtitleOverrides(null);
    }catch(err){setError(err instanceof Error?err.message:String(err));}
  };
  const deleteScene=(id:string)=>{
    setScenes(current=>deleteStoryboardScene(current,id));
    setApproved(false);setLastExport(null);setSubtitleOverrides(null);
  };
  const reorderScene=(from:number,to:number)=>{
    setScenes(current=>moveStoryboardScene(current,from,to));
    setApproved(false);setLastExport(null);setSubtitleOverrides(null);
  };
  const applyNarratorChoice=()=>{
    if(narratorScene===null)return;
    if(narratorPanel!=='voiceover')return;
    let profile=voiceProfiles.find(x=>x.name===selectedVoiceChoice);
    if(!profile){
      const [engine,voiceChoice]=selectedVoiceChoice.split(':');
      profile={name:engine==='gemini'?voiceChoice+' · Gemini':voiceChoice+' · Kokoro',
        engine:engine==='gemini'?'gemini':'kokoro',voice,
        kokoroVoice:engine==='kokoro'?voiceChoice as KokoroVoice:kokoroVoice,
        geminiVoiceModel,geminiVoiceName:engine==='gemini'?voiceChoice:geminiVoiceName,
        geminiVoiceStyle};
    }
    const chosen=profile;
    setScenes(current=>current.map((scene,i)=>(narratorApplyAll||i===narratorScene)
      ?{...scene,voicePersona:chosen}:scene));
    setNarratorScene(null);setApproved(false);
    setStatus('Voice assigned. Regenerate narration to hear the selected persona.');
  };
  const splitBeat=(index:number)=>{
    try{
      if(scenes[index].audioUrl&&!window.confirm('Splitting this beat invalidates its recorded audio. Continue?'))return;
      setScenes(current=>splitStoryboardBeat(current,index));
      setSubtitleOverrides(null);setApproved(false);setLastExport(null);
      setStatus('Beat split. Regenerate narration for the two new segments.');
    }catch(err){setError(err instanceof Error?err.message:String(err));}
  };
  const addStoryboardArt=async(index:number,files:FileList|null)=>{
    if(!files?.length||busy)return;
    setBusy(true);setError('');
    try{
      const expanded=await expandVisualFiles(Array.from(files),setStatus);
      const saved:StudioAsset[]=[];
      for(const file of expanded){
        const uploaded=await uploadProjectMedia(projectSlug,file,'assets');
        saved.push({name:file.name,url:uploaded.url});
      }
      const first=assets.length;
      setAssets(current=>[...current,...saved]);
      setScene(index,{visualIndex:first,imageUrl:''});
      setStatus('Artwork assigned to storyboard beat '+(index+1)+'.');
    }catch(err){setError(err instanceof Error?err.message:String(err));}finally{setBusy(false);}
  };

  const createDraft = () => {
    try {
      const plan = draftFromScript(title, script);
      setScenes(plan.scenes);  setSubtitleOverrides(null); setApproved(false); setError(''); setStatus('Draft prepared. For more expressive direction, copy the prompt into ChatGPT or Gemini.');
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
  };
  const importDirectorPlan = (): boolean => {
    try {
      const plan = parseDirectorPlan(directorJson);
      const next = lockDirectionScenes(scenes,plan.scenes);
      if (scenes.some(s=>s.audioUrl) && next.some(s=>!s.audioUrl) &&
        !window.confirm('Changed narration requires new voice generation for affected scenes. Continue?')) return false;
      setTitle(plan.title);setScenes(assignSequentialAssets(next,assets));
      if(next.length!==scenes.length || next.some((s,i)=>s.narration!==scenes[i]?.narration)) setSubtitleOverrides(null);
      setApproved(false);setError('');setDirectionReport(null);
      
      setStatus('Populated '+next.length+' storyboard beats. Review narration and record voice in Stage 3.');
       return true;
    }catch(e){setError(e instanceof Error?e.message:String(e));return false;}
  };
    const moveAsset = (from: number, to: number) => {
    if (from === to || from < 0 || to < 0 || from >= assets.length || to >= assets.length) return;
    const next = [...assets];
    const [item] = next.splice(from, 1);
    next.splice(to, 0, item);
    setAssets(next);
    setDirectionReport(null);
    // AI-reviewed explicit image URLs are stable across asset reordering.
    // Keep their visualIndex coherent with the actual asset order.
    setScenes(current => reconcilePendingAssetIndices(current.map(scene => scene.imageUrl
      ? { ...scene, visualIndex: Math.max(0, next.findIndex(asset => asset.url === scene.imageUrl)) }
      : scene), next));
    // Scenes using placeholder indices still follow the visual order.
    setVisionMatches([]);
    setLastAppliedVision([]);
    setApproved(false);
  };

  const removeAsset = (index: number) => {
    setDirectionReport(null);
    setVisionMatches([]);
    setLastAppliedVision([]);
    setAssets(current => current.filter((_, i) => i !== index));
    const removedUrl = assets[index]?.url || '';
    const remaining = assets.filter((_, i) => i !== index);
    setScenes(current => reconcilePendingAssetIndices(current.map(scene => {
      if (scene.imageUrl) {
        if (scene.imageUrl === removedUrl) return { ...scene, imageUrl: '', visualIndex: null };
        const position = remaining.findIndex(a => a.url === scene.imageUrl);
        return { ...scene, visualIndex: position >= 0 ? position : null };
      }
      return {
        ...scene,
        visualIndex: scene.visualIndex === index ? null
          : scene.visualIndex !== null && scene.visualIndex > index ? scene.visualIndex - 1
          : scene.visualIndex,
      };
    }), remaining));
    setApproved(false);
  };

  const addVisuals = async (incoming: FileList | null) => {
    if (!incoming?.length || busy) return;
    setDirectionReport(null);
    setBusy(true); setApproved(false); setError('');
    try {
      const expanded = await expandVisualFiles(Array.from(incoming), setStatus);
      const next: StudioAsset[] = [];
      for (let i = 0; i < expanded.length; i++) {
        setStatus('Uploading visual ' + (i + 1) + ' of ' + expanded.length + '…');
        const result = await uploadProjectMedia(projectSlug,expanded[i],'assets');
        next.push({ name: expanded[i].name, url: result.url });
      }
      setVisionMatches([]);
      setLastAppliedVision([]);
      setAssets(prev=>[...prev,...next]);
      setScenes(current=>assignSequentialAssets(current,[...assets,...next]));
      setStatus('Imported ' + next.length + ' visual(s). PDF pages stay in their original order.');
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
    finally { setBusy(false); }
  };
  const uploadPendingVariation = async (sceneId: string, slotId: string, file: File) => {
    if (busy) return;
    if (!/^image\/(png|jpeg|webp)$/.test(file.type)) {
      setError('Upload a PNG, JPEG or WebP image to this variation slot.');
      return;
    }
    setBusy(true); setApproved(false); setError('');
    try {
      const uploaded = await uploadProjectMedia(projectSlug,file,'assets');
      const resolved = resolvePendingAsset(scenes, assets, sceneId, slotId, { name: file.name, url: uploaded.url });
      setAssets(resolved.assets);
      setScenes(resolved.scenes);
      setVisionMatches([]);
      setLastAppliedVision([]);
      setStatus('Asset uploaded into its scene variation slot (actual index #' + resolved.assetIndex +
        '). Existing asset indices and scene narration were not modified.');
    } catch (err) { setError(err instanceof Error ? err.message : String(err)); }
    finally { setBusy(false); }
  };

  const addSounds = async (incoming: FileList | null, kind: 'bgm' | 'sfx') => {
    if (!incoming?.length || busy) return;
    setBusy(true); setApproved(false); setError('');
    try {
      const next: StudioAsset[] = [];
      for (const file of Array.from(incoming)) {
        const result = await uploadProjectMedia(projectSlug,file,'audio');
        next.push({ name: file.name, url: result.url });
      }
      if (kind === 'bgm') {setBgmUrl(next[0]?.url || '');setBgmStartTime(0);setBgmEndTime(null);setBgmDuration(0);}
      else setSfxLibrary(prev => [...prev, ...next]);
      setStatus('Audio imported.');
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
    finally { setBusy(false); }
  };
  const addNarration = async (index: number, file: File | undefined) => {
    if (!file || busy) return;
    setBusy(true); setApproved(false); setError('');
    try {
      const { url } = await uploadProjectMedia(projectSlug,file,'audio');
      const measured = await mediaDuration(url);
      setScene(index, { audioUrl: url, duration: durationForNarrationFile(measured), wordTimings:undefined,wordTimingsAudioUrl:undefined,wordTimingSource:undefined });
      setStatus('Narration imported and scene ' + (index + 1) + ' synchronized.');
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
    finally { setBusy(false); }
  };

  const testVoice = async () => {
    if (busy) return;
    setBusy(true); setError(''); setStatus('Testing Edge TTS with a short sample…');
    try {
      const response = await fetch('/api/studio/voice', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: (voiceTestText.trim() || scenes[0]?.narration || script || 'Hello. This is a short narration test.').slice(0, 400), voice }),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok || !result.url) {
        throw new Error(String(result.error || 'Voice test failed. HTTP ' + response.status));
      }
      setVoiceSampleUrl((await adoptProjectMedia(projectSlug,result.url,'audio')).url);
      setStatus('Voice test succeeded. Play the sample below, then generate all narration.');
    } catch (err) {
      setVoiceSampleUrl('');
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const auditionGeminiVoice = async () => {
    if (busy) return;
    setBusy(true); setError(''); setGeminiVoiceSampleUrl('');
    setStatus('Requesting a short expressive TTS audition (uses your Gemini API free-tier quota)…');
    try {
      const text = (voiceTestText.trim() || scenes[0]?.narration || script ||
        'One day, everything changed. It was a small decision, but it mattered.').slice(0, 400);
      const response = await fetch('/api/studio/voice-gemini', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text, style: geminiVoiceStyle, voice: geminiVoiceName, model: geminiVoiceModel }),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok || !result.url) throw new Error(String(result.error || 'Expressive voice sample failed.'));
      setGeminiVoiceSampleUrl((await adoptProjectMedia(projectSlug,result.url,'audio')).url);
      setStatus('Gemini sample ready. Audition both on the SAME sentence and compare with headphones before selecting a provider.');
    } catch (err) { setError(err instanceof Error ? err.message : String(err)); }
    finally { setBusy(false); }
  };

  const auditionKokoroVoice=async()=>{
    if(busy)return;setBusy(true);setError('');setStatus('Synthesizing Kokoro sample…');
    try {
      const text=(voiceTestText.trim()||scenes[0]?.narration||'Hello. This is a sample.').slice(0,400);
      const response=await fetch('/api/studio/voice-kokoro',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({text,voice:kokoroVoice})});
      const data=await response.json().catch(()=>({}));
      if(!response.ok||!data.url)throw new Error(String(data.error||'Kokoro sample failed'));
      setVoiceSampleUrl((await adoptProjectMedia(projectSlug,data.url,'audio')).url);
      setStatus('Kokoro sample ready.');
    }catch(err){setError(err instanceof Error?err.message:String(err));}finally{setBusy(false);}
  };

  const requestProductionVoice = async (text: string, sceneNumber: number, persona?:VoiceProfile): Promise<NarrationResponse> => {
    const engine=persona?.engine??voiceEngine;
    const parameters = engine === 'gemini'
      ? { text, voice: persona?.geminiVoiceName??geminiVoiceName, model: persona?.geminiVoiceModel??geminiVoiceModel, style: persona?.geminiVoiceStyle??geminiVoiceStyle }
      : engine === 'kokoro' ? { text, voice: persona?.kokoroVoice??kokoroVoice } : { text, voice: persona?.voice??voice };
    const call = () => fetch(voiceRouteForEngine(engine), {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(parameters),
    });
    let response:Response;
    let data:Record<string,unknown>={};
    const start=Date.now();
    let attempts=0;
    for(;;){
      response=await call();
      data=await response.json().catch(()=>({}));
      if(response.status!==429||engine!=='gemini'||
        data.code==='DAILY_QUOTA_EXHAUSTED'||data.code==='INVALID_GEMINI_KEYS')break;
      // A key may be resting while another becomes available. Respect the
      // server's retry delay instead of imposing fixed waits between scenes.
      const retry=typeof data.retryAfterMs==='number'&&Number.isFinite(data.retryAfterMs)
        ?Math.min(300_000,Math.max(1_000,data.retryAfterMs)):8_000;
      if(++attempts>=50||Date.now()-start>20*60_000)
        throw new Error('Gemini voice keys remained unavailable for too long. '+String(data.error||'Try again later.'));
      setStatus('Gemini vault: waiting '+Math.ceil(retry/1000)+'s for the next eligible key…');
      await new Promise(resolve=>setTimeout(resolve,retry));
    }
    if (!response.ok || typeof data.url !== 'string' || !data.url)
      throw new Error(String(data.error || 'Voice synthesis failed (HTTP ' + response.status + ')'));
    const audioUrl=data.url;
    return {
      url: (await adoptProjectMedia(projectSlug,audioUrl,'audio',
        'scene-'+String(sceneNumber).padStart(2,'0')+'-'+engine+(audioUrl.endsWith('.wav')?'.wav':'.mp3'))).url,
      durationSeconds: typeof data.durationSeconds === 'number' && Number.isFinite(data.durationSeconds)
        ? data.durationSeconds : await mediaDuration(audioUrl),
      words: Array.isArray(data.words)?data.words as NarrationResponse['words']:undefined,
      wordTimingStatus:data.wordTimingStatus==='aligned'||data.wordTimingStatus==='estimated'?data.wordTimingStatus:undefined,
    };
  };

  const persistVoiceSceneCheckpoint = async (updatedScenes: StudioScene[]) => {
    const checkpoint = [...updatedScenes];
    lastCheckpointScenesRef.current = checkpoint;
    setScenes(checkpoint);
    setSubtitleOverrides(null);
    const nextState = {
      ...latestProjectStateRef.current,
      scenes: checkpoint,
      subtitleOverrides: null,
    };
    latestProjectStateRef.current = nextState;
    if (saveTimerRef.current) {
      clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    if (!saveQueueRef.current) throw new Error('Project save queue is unavailable.');
    setSaveState('saving');
    try {
      await saveQueueRef.current.save(nextState);
      setSaveState('saved');
    } catch (error) {
      lastCheckpointScenesRef.current = null;
      setSaveState('error');
      throw error;
    }
  };

  const regenerateSceneVoice = async (index: number) => {
    if (busy || !scenes[index]) return;
    setBusy(true); setApproved(false); setError('');
    let completed = 0;
    let total = 1;
    try {
      await flushProject();
      // Split ONLY the chosen scene. Preserve unrelated scene audio, IDs and visual direction.
      const target = scenes[index];
      const parts = splitStudioScenesForEdgeTts([target]);
      total = parts.length;
      if (!target.narration.trim()) throw new Error('Scene has no narration.');
      if (scenes.length + parts.length - 1 > 80) throw new Error('Scene split would exceed 80 scenes.');
      const working = [...scenes.slice(0,index), ...parts, ...scenes.slice(index+1)];
      if (parts.length > 1) await persistVoiceSceneCheckpoint(working);
      for (let part=0;part<parts.length;part++) {
        const sceneIndex = index+part;
        setStatus('Generating scene ' + (index+1) + ', part ' + (part+1) + '/' + parts.length + '…');
        const response = await requestProductionVoice(working[sceneIndex].narration,sceneIndex+1,working[sceneIndex].voicePersona);
        working.splice(0, working.length, ...applySingleSceneNarration(working, sceneIndex, response));
        await persistVoiceSceneCheckpoint(working);
        completed += 1;
        setAudioProgress('Saved scene ' + completed + ' of ' + total + '.');
      }
      setStatus('Scene ' + (index+1) + ' narration regenerated. Each completed audio file is saved to this project.');
    } catch (err) {
      if (completed > 0) setAudioProgress('Saved ' + completed + ' of ' + total + ' scene parts. Completed audio is preserved.');
      setError(err instanceof Error ? err.message : String(err));
    } finally { setBusy(false); }
  };

  const generateVoices = async (resumeExisting = false) => {
    if (!scenes.length || busy) return;
    setBusy(true); setApproved(false); setError('');
    let completed = resumeExisting ? scenes.filter(scene => Boolean(scene.audioUrl)).length : 0;
    let total = scenes.length;
    let workingSavedSceneCount = () => scenes.filter(scene => Boolean(scene.audioUrl)).length;
    try {
      // Flush edits before generation starts; each new result is then committed immediately.
      await flushProject();
      const working = splitStudioScenesForEdgeTts(scenes);
      total = working.length;
      workingSavedSceneCount = () => working.filter(scene => Boolean(scene.audioUrl)).length;
      completed = resumeExisting ? workingSavedSceneCount() : 0;
      if (working.length !== scenes.length) await persistVoiceSceneCheckpoint(working);
      for (let i=0;i<working.length;i++) {
        if (resumeExisting && working[i].audioUrl) {
          setAudioProgress('Scene ' + (i+1) + ' already has saved audio. Skipping it.');
          continue;
        }
        setAudioProgress('Generating scene ' + (i+1) + ' of ' + total + '…');
        setStatus('Generating scene audio ' + (i+1) + '/' + total + '…');
        const response = await requestProductionVoice(working[i].narration,i+1,working[i].voicePersona);
        working[i] = applyNarrationResult(working[i], response);
        await persistVoiceSceneCheckpoint(working);
        completed += 1;
        setAudioProgress('Saved ' + completed + ' of ' + total + ' scenes.');
      }
      const savedCount = working.filter(scene => Boolean(scene.audioUrl)).length;
      setAudioProgress('Voiceover generation complete. ' + savedCount + '/' + total + ' scenes have saved audio.');
      setStatus('Audio generation complete. Every completed scene is saved to this project.');
    } catch (err) {
      setAudioProgress('Stopped at ' + workingSavedSceneCount() + '/' + total + '. Completed scene audio has been saved and is ready to resume.');
      setError(err instanceof Error ? err.message : String(err));
    } finally { setBusy(false); }
  };

  const exportVideo = async () => {
    if (busy || !approved || !approvalChecklist.canExport || !projectSlug) return;
    setBusy(true);setError('');setRenderProgress(0);setRenderPhase('Preparing render…');
    setStatus('Preparing ' + exportResolution + ' MP4 render…');
    try {
      // The scene plan and channel preset must be safely on disk before rendering.
      await flushProject();
      const res=await fetch('/api/render',{
        method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({
          projectSlug,clips,subtitles,bgmUrl:bgmUrl||null,bgmVolume,
          bgmStartTime,bgmEndTime,resolution:exportResolution,
          aspectRatio:'16:9',productName:title,audioEnabled:true,
        }),
      });
      if(!res.ok){
        const body=await res.json().catch(()=>({}));
        throw new Error(String(body.error||'Render HTTP '+res.status));
      }
      const reader=res.body?.getReader();
      if(!reader)throw new Error('Browser cannot read render stream.');
      const decoder=new TextDecoder();
      let buffer='',output='',filename='';
      const event=(record:Record<string,unknown>)=>{
        if(record.type==='progress'){
          const progress=typeof record.progress==='number'&&Number.isFinite(record.progress)
            ? Math.max(0,Math.min(100,record.progress)):0;
          const message=String(record.message||record.phase||'Rendering video…');
          setRenderProgress(progress);
          setRenderPhase(message);
          setStatus('Rendering: '+message+' · '+progress+'%');
        }
        if(record.type==='error')throw new Error(String(record.error||'Render failed'));
        if(record.type==='done'){
          output=typeof record.videoUrl==='string'?record.videoUrl:'';
          filename=typeof record.filename==='string'?record.filename:'';
        }
      };
      while(true){
        const {done,value}=await reader.read();
        if(done)break;
        buffer+=decoder.decode(value,{stream:true});
        const lines=buffer.split('\n');
        buffer=lines.pop()||'';
        for(const line of lines){
          if(!line.trim())continue;
          let parsed:Record<string,unknown>;
          try{parsed=JSON.parse(line);}catch{continue;}
          event(parsed);
        }
      }
      buffer+=decoder.decode();
      if(buffer.trim()){
        try{event(JSON.parse(buffer));}catch(e){if(e instanceof SyntaxError)throw new Error('Incomplete render progress response.');throw e;}
      }
      const expectedFilename='final_'+projectSlug+'_'+exportResolution+'.mp4';
      const expectedUrl='/projects/'+projectSlug+'/exports/'+expectedFilename;
      if(output!==expectedUrl||filename!==expectedFilename)throw new Error('Render returned an unexpected project MP4 path.');
      const record:StudioExportRecord={url:output,filename,timestamp:new Date().toISOString(),resolution:exportResolution};
      setLastExport(record);
      setRenderProgress(100);setRenderPhase('MP4 ready');
      // Use the existing revision-aware client queue so a server-side export
      // update cannot put an open Studio tab into permanent 409 conflict.
      latestProjectStateRef.current={...latestProjectStateRef.current,lastExport:record};
      try{
        if(!saveQueueRef.current)throw new Error('Project save queue unavailable.');
        setSaveState('saving');
        await saveQueueRef.current.save(latestProjectStateRef.current);
        setSaveState('saved');
        setStatus(exportResolution+' MP4 ready and project manifest updated.');
      }catch(err){
        setSaveState('error');
        setError('MP4 rendered successfully but project manifest was not saved: '+(err instanceof Error?err.message:String(err)));
        setStatus('MP4 ready. Download it below; the project manifest needs attention.');
      }
    }catch(e){setRenderPhase('Render failed');setError(e instanceof Error?e.message:String(e));}
    finally{setBusy(false);}
  };

  return (
    <main className="studio-ui min-h-screen pb-20 text-slate-100">
      <StudioPipelineNav
        activeTab={activeTab}
        completion={stepCompletion}
        title={title}
        wordCount={wordCount}
        sceneCount={scenes.length}
        busy={busy || !hydrated || saveState === 'saving' || saveState === 'error'}
        projectSlug={projectSlug}
        projectChoices={projectChoices}
        onNavigateProject={navigateToProject}
        onTabChange={setActiveTab}
        onTitleChange={next => { setTitle(next); setApproved(false); }}
        onReset={resetProject}
      />
      <div className="mx-auto max-w-[1500px] px-4 py-7 sm:px-6 lg:px-8">
        <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.2em] text-indigo-300">AI video production pipeline</p>
            <h2 className="mt-1 text-lg font-medium text-white">
              Step {activeTab} of {STUDIO_STEPS.length} <span className="text-slate-500">/</span> {STUDIO_STEPS[activeTab-1].title}
            </h2>
          </div>
          <span className="liquid-glass-card rounded-full px-4 py-2 text-xs text-slate-400">
            {assets.length} visuals · {scenes.length} scenes · {wordCount} words
          </span>
        </div>
        {projectSlug && <div aria-live="polite" role="status" className="mb-3 text-right text-xs text-slate-400">
          {saveState === 'saved' ? '✓ Saved to project folder' :
            saveState === 'saving' ? 'Saving project to disk…' :
            saveState === 'error' ? 'Project not saved · resolve the error below or reload' :
            'Loading project from disk…'}
        </div>}
        {error && <div role="alert" className="mb-5 rounded-2xl border border-rose-500/30 bg-rose-500/10 p-4 text-sm text-rose-200">
          {error}<button onClick={() => setError('')} className="ml-4 underline">Dismiss</button>
        </div>}
        {status && <div aria-live="polite" className="mb-5 rounded-2xl border border-indigo-500/30 bg-indigo-500/[0.08] p-3 text-sm text-indigo-200">
          {busy ? 'Working · ' : ''}{status}
        </div>}
        <div className="min-h-[480px]">
          {activeTab === 1 && <div role="tabpanel" id="studio-step-panel-1" aria-labelledby="studio-step-tab-1">
            <section className="liquid-glass-panel mx-auto max-w-5xl p-5 sm:p-8">
              <p className="text-xs font-semibold uppercase tracking-[0.18em] text-indigo-300">Stage 01 · Story foundation</p>
              <h1 className="mt-2 text-3xl font-bold text-white">Script & Style</h1>
              <p className="mt-2 text-sm text-slate-400">Begin with raw narration. No forced sentence splitting, image mapping, or style selectors here; the production look is configured in Stage 2.</p>
              <label className="mt-7 block text-sm font-medium text-slate-200">Project Title
                <input aria-label="Project Title" value={title} maxLength={150} onChange={e=>{setTitle(e.target.value);setApproved(false);}}
                  className="studio-step-input mt-2 block w-full p-4 text-base" placeholder="Untitled story"/>
              </label>
              <label className="mt-6 block text-sm font-medium text-slate-200">Full Narration Script
                <textarea id="studio-script" value={script} rows={21} maxLength={50000} spellCheck
                  onChange={e=>{setScript(e.target.value);setApproved(false);}}
                  className="studio-step-input mt-2 block min-h-[400px] w-full resize-y p-5 text-sm leading-7"
                  placeholder="Paste your full narration script. The storyboard will be planned later…"/>
              </label>
              <div className="mt-5 flex flex-wrap items-center justify-between gap-4">
                <p className="text-xs text-slate-400">{wordCount} words · ~{studioSpeakingTime(wordCount)} speaking time · {script.length} characters</p>
                <button disabled={!script.trim()||busy} onClick={()=>setActiveTab(2)} className="liquid-btn-primary px-6 py-3 text-sm">Continue to Assets & Prompts →</button>
              </div>
            </section>
          </div>}
          {activeTab === 2 && <div role="tabpanel" id="studio-step-panel-2" aria-labelledby="studio-step-tab-2" className="space-y-5">
            <header className="px-1">
              <p className="text-xs font-semibold uppercase tracking-widest text-indigo-300">Stage 02 · Creator toolkit</p>
              <h1 className="mt-2 text-3xl font-bold text-white">Assets & Prompts</h1>
              <p className="mt-2 text-sm text-slate-400">Choose a visual identity, create image batches, upload them in order, and import a compact storyboard breakdown.</p>
            </header>
            <section className="liquid-glass-panel p-5 sm:p-7" aria-label="Style & Asset Batch Prompt">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div><p className="text-xs font-semibold uppercase tracking-widest text-indigo-300">01 · Define visual identity</p>
                  <h2 className="mt-2 text-xl font-semibold">Style & Asset Batch Prompt</h2></div>
                <CopyPromptButton value={assetPrompt} label="Copy Asset Batch Prompt" disabled={!script.trim()} onError={setError}/>
              </div>
              <div className="mt-5 grid gap-4 md:grid-cols-[minmax(0,1fr)_auto_auto] md:items-end">
                <label className="text-xs text-slate-300">Channel Style
                  <select aria-label="Active Channel Style" value={channelStyleId}
                    onChange={e=>{setChannelStyleId(e.target.value);setStyleDraft(null);setStyleDeleteConfirmation(null);setApproved(false);}}
                    className="studio-step-input mt-2 block w-full p-3">
                    {channelStyles.map(x=><option key={x.id} value={x.id}>{x.name}</option>)}
                  </select>
                </label>
                <button type="button" disabled={styleSaving||channelStyles.length>=40} onClick={addChannelStyle}
                  className="rounded-xl border border-indigo-400/25 px-4 py-3 text-xs text-indigo-200">Add New Channel Style</button>
                <button type="button" disabled={styleSaving} onClick={()=>{setStyleDraft({...currentChannelStyle});setStyleDeleteConfirmation(null);}}
                  className="rounded-xl border border-white/20 px-4 py-3 text-xs text-slate-200">Edit Style</button>
              </div>
              {styleDraft && <div className="mt-5 rounded-2xl border border-violet-400/25 bg-violet-500/[0.05] p-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <h3 className="font-semibold text-violet-200">Unsaved style draft</h3>
                  <span className="text-xs text-slate-400">Changes exist only in memory until saved</span>
                </div>
                <label className="mt-4 block text-xs text-slate-300">Style name
                  <input aria-label="Draft style name" value={styleDraft.name} maxLength={80} onChange={e=>editChannelStyle('name',e.target.value)}
                    className="studio-step-input mt-2 block w-full p-3"/>
                </label>
                <label className="mt-4 block text-xs text-slate-300">Asset Batch Master Prompt Template
                  <textarea aria-label="Draft asset prompt template" value={styleDraft.assetPromptTemplate} onChange={e=>editChannelStyle('assetPromptTemplate',e.target.value)}
                    rows={5} maxLength={6000} className="studio-step-input mt-2 w-full p-3 text-xs"/>
                </label>
                <label className="mt-4 block text-xs text-slate-300">Storyboard Instructions · Scene cuts and sub-scenes
                  <textarea aria-label="Draft storyboard prompt template" value={styleDraft.storyboardPromptTemplate} onChange={e=>editChannelStyle('storyboardPromptTemplate',e.target.value)}
                    rows={5} maxLength={6000} className="studio-step-input mt-2 w-full p-3 text-xs"/>
                </label>
                <div className="mt-4 flex flex-wrap gap-3">
                  <button type="button" disabled={styleSaving||!styleDraft.name.trim()||!styleDraft.assetPromptTemplate.trim()||!styleDraft.storyboardPromptTemplate.trim()}
                    onClick={()=>void saveStyleDraft()} className="liquid-btn-primary px-5 py-3 text-xs">Save Style</button>
                  <button type="button" disabled={styleSaving} onClick={()=>void saveStyleDraft()}
                    className="rounded-xl border border-indigo-400/30 px-4 py-3 text-xs text-indigo-200">Save Template as Style Default</button>
                  <button type="button" onClick={()=>setStyleDraft(null)} className="rounded-xl border border-white/20 px-4 py-3 text-xs text-slate-300">Cancel Draft</button>
                </div>
              </div>}
              {!DEFAULT_CHANNEL_STYLES.some(style=>style.id===channelStyleId) && <div className="mt-4 flex flex-wrap items-center gap-3">
                <button type="button" disabled={styleSaving} onClick={()=>void deleteChannelStyle(channelStyleId)}
                  className="rounded-xl border border-rose-400/30 px-4 py-2 text-xs text-rose-300">
                  {styleDeleteConfirmation===channelStyleId?'Confirm Delete?':'Trash · Delete Custom Style'}
                </button>
                {styleDeleteConfirmation===channelStyleId && <button type="button" onClick={()=>setStyleDeleteConfirmation(null)} className="text-xs text-slate-300 underline">Cancel deletion</button>}
              </div>}
              <label className="mt-5 block text-xs text-slate-300">Images per batch
                <select aria-label="Asset generation batch size" value={batchSize==='all'?'all':String(batchSize)}
                  onChange={e=>setBatchSize(normalizeBatchSize(e.target.value))} className="studio-step-input mt-2 block w-full p-3">
                  {[10,20,25,30,40].map(n=><option value={n} key={n}>{n} visuals</option>)}
                  {typeof batchSize==='number'&&![10,20,25,30,40].includes(batchSize)&&<option value={String(batchSize)}>{batchSize} custom</option>}
                  <option value="all">All required images</option>
                </select>
              </label>
              <details className="mt-4 rounded-xl border border-white/10 p-3">
                <summary className="cursor-pointer text-sm text-indigo-200">Preview asset generation prompt</summary>
                <textarea readOnly value={assetPrompt} aria-label="Master asset prompt preview" rows={9} className="studio-step-input mt-3 w-full p-3 font-mono text-xs"/>
              </details>
            </section>
            <section className="liquid-glass-panel p-5 sm:p-7" aria-label="Sequential Asset Uploader">
              <p className="text-xs font-semibold uppercase tracking-widest text-cyan-300">02 · Ingest visuals</p>
              <h2 className="mt-2 text-xl font-semibold">Sequential Asset Uploader</h2>
              <p className="mt-2 text-xs text-slate-400">Images and expanded PDF pages are stored in public/projects/{projectSlug||'<slug>'}/assets/. Visual indices begin at #0.</p>
              <label onDragOver={e=>{e.preventDefault();setAssetDragOver(true);}}
                onDragLeave={e=>{e.preventDefault();setAssetDragOver(false);}}
                onDrop={e=>{e.preventDefault();setAssetDragOver(false);void addVisuals(e.dataTransfer.files);}}
                className={'mt-5 flex min-h-32 cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed p-5 text-center text-sm '+(assetDragOver?'border-indigo-300 bg-indigo-500/20':'border-indigo-500/35 bg-indigo-500/[0.04]')}>
                <span className="text-lg">＋</span>
                <span className="mt-2 font-semibold text-indigo-200">Drop visual files or click to upload</span>
                <span className="mt-1 text-xs text-slate-400">PNG · JPEG · WebP · PDF (pages imported sequentially)</span>
                <input aria-label="Upload sequential assets" type="file" multiple accept=".pdf,image/png,image/jpeg,image/webp" disabled={busy}
                  className="sr-only" onChange={e=>{void addVisuals(e.target.files);e.currentTarget.value='';}}/>
              </label>
              <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-5">
                {assets.map((asset,i)=><div key={asset.url+i} className="liquid-glass-card min-w-0 overflow-hidden">
                  <div className="relative">
                    <img src={asset.url} alt={asset.name} className="aspect-video w-full object-cover"/>
                    <span className="absolute left-2 top-2 rounded-lg bg-black/75 px-2 py-1 text-xs font-semibold">#{i}</span>
                  </div>
                  <p className="truncate px-3 pt-3 text-xs text-slate-300">{asset.name}</p>
                  <div className="mt-3 flex justify-between border-t border-white/10 p-2">
                    <button type="button" disabled={busy||i===0} onClick={()=>moveAsset(i,i-1)} aria-label={'Move '+asset.name+' earlier'} className="text-xs disabled:opacity-30">←</button>
                    <button type="button" disabled={busy||i===assets.length-1} onClick={()=>moveAsset(i,i+1)} aria-label={'Move '+asset.name+' later'} className="text-xs disabled:opacity-30">→</button>
                    <button type="button" disabled={busy} onClick={()=>removeAsset(i)} aria-label={'Remove '+asset.name} className="text-xs text-rose-300">Trash</button>
                  </div>
                </div>)}
              </div>
            </section>
            <section className="liquid-glass-panel p-5 sm:p-7" aria-label="Storyboard Breakdown Prompt & Ingestion">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="text-xs font-semibold uppercase tracking-widest text-violet-300">03 · Assemble narrated beats</p>
                  <h2 className="mt-2 text-xl font-semibold">Storyboard Breakdown Prompt & Ingestion</h2>
                </div>
                <CopyPromptButton value={storyboardPrompt} label="Copy Storyboard Breakdown Prompt" disabled={!script.trim()} onError={setError}/>
              </div>
              <p className="mt-3 text-xs text-slate-400">Paste the compact breakdown JSON returned in the same AI chat. Empty visual indices are allowed; the storyboard will display upload slots.</p>
              <details className="mt-4 rounded-xl border border-white/10 p-3">
                <summary className="cursor-pointer text-xs text-indigo-200">Preview compact JSON breakdown instructions</summary>
                <textarea readOnly value={storyboardPrompt} rows={9} className="studio-step-input mt-3 w-full p-3 font-mono text-xs"/>
              </details>
              <textarea aria-label="Paste storyboard breakdown JSON" value={directorJson} rows={8}
                onChange={e=>{setDirectorJson(e.target.value);setDirectionReport(null);}}
                placeholder='{"title":"My story","scenes":[{"title":"Scene 1","narration":"...","visualIndex":0}]}'
                className="studio-step-input mt-5 block w-full p-4 font-mono text-xs"/>
              <div className="mt-4 flex flex-wrap gap-3">
                <button type="button" disabled={!directorJson.trim()||busy}
                  onClick={()=>{if(importDirectorPlan())setActiveTab(3);}} className="liquid-btn-primary px-6 py-3 text-sm">Populate Storyboard →</button>
                <button type="button" disabled={!script.trim()||busy} onClick={()=>{createDraft();setActiveTab(3);}}
                  className="rounded-xl border border-white/20 px-5 py-3 text-sm text-indigo-200">Draft From Script Instead</button>
              </div>
            </section>
          </div>}
          {activeTab === 3 && <div role="tabpanel" id="studio-step-panel-3" aria-labelledby="studio-step-tab-3" className="space-y-4">
            <header className="liquid-glass-panel flex flex-wrap items-center justify-between gap-3 p-4">
              <div><p className="text-xs font-semibold uppercase tracking-widest text-indigo-300">Stage 03 · Creator Studio</p>
                <h1 className="mt-1 text-xl font-bold text-white">Storyboard</h1></div>
              <div className="flex flex-wrap items-center gap-3">
                <button type="button" disabled={busy||!scenes.length} onClick={()=>void generateVoices(false)}
                  className="liquid-btn-primary px-5 py-3 text-xs">🎙 Generate All Voiceover</button>
                {scenes.some(scene=>Boolean(scene.audioUrl)) && scenes.some(scene=>!scene.audioUrl) &&
                  <button type="button" disabled={busy} onClick={()=>void generateVoices(true)}
                    className="rounded-xl border border-emerald-400/30 px-4 py-3 text-xs text-emerald-200">
                    Resume Missing Audio
                  </button>}
                <label className="text-xs text-slate-300">Subtitle
                  <select aria-label="Storyboard subtitle style" value={subtitleSettings.preset}
                    onChange={e=>{setSubtitleSettings(v=>normalizeChannelSubtitles({...v,preset:e.target.value}));setApproved(false);}}
                    className="studio-step-input ml-2 rounded-lg px-3 py-2 text-xs">
                    {CHANNEL_SUBTITLE_PRESETS.map(x=><option value={x.id} key={x.id}>{x.label}</option>)}
                  </select>
                </label>
                <label className="flex items-center gap-2 text-xs text-slate-300">Active color
                  <input aria-label="Storyboard accent color" type="color" value={subtitleSettings.accentColor}
                    onChange={e=>setSubtitleSettings(v=>({...v,accentColor:e.target.value}))} className="size-8"/></label>
                <button type="button" onClick={()=>{try{saveChannelSubtitleDefault(window.localStorage,subtitleSettings);setStatus('Saved channel caption defaults.');}
                  catch{setError('Could not save channel caption defaults.');}}}
                  className="rounded-xl border border-white/15 px-3 py-2 text-xs text-slate-300">Save caption default</button>
              </div>
              {audioProgress && <p role="status" className="basis-full text-xs text-indigo-200">{audioProgress}</p>}
            </header>
            <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1.1fr)_minmax(0,0.9fr)]">
              <section className="liquid-glass-panel min-w-0 p-3 sm:p-5" aria-label="CapCut Storyboard Canvas">
                <div className="flex flex-wrap items-center justify-between gap-3 px-1">
                  <h2 className="text-base font-semibold text-white">Storyboard Canvas</h2>
                  <span className="text-xs text-slate-400">{scenes.length} beats · {scenes.filter(s=>s.audioUrl).length} voiced</span>
                </div>
                <div className="relative mt-4 max-h-[900px] min-h-[420px] overflow-auto rounded-2xl border border-white/10 bg-[#111622] p-3">
                  <div id="storyboard-cards-container"
                    style={{transform:'scale('+storyboardZoom/100+')',transformOrigin:'top left',width:(10000/storyboardZoom)+'%'}}
                    className="space-y-1 pb-16">
                    {scenes.map((scene,index)=>{
                      const visual=scene.imageUrl||assets[scene.visualIndex??-1]?.url||'';
                      const time=scenes.slice(0,index).reduce((total,item)=>total+item.duration,0);
                      const timecode=String(Math.floor(time/60)).padStart(2,'0')+':'+String(Math.floor(time%60)).padStart(2,'0');
                      return <div key={scene.id} className="group/beat">
                        <div className="group/add relative flex h-10 items-center justify-center">
                          <div className="absolute inset-x-2 border-t border-dashed border-indigo-400/35 opacity-0 transition-opacity group-hover/add:opacity-100 group-focus-within/add:opacity-100"/>
                          <button type="button" aria-label={'Add scene before '+(index+1)} disabled={busy}
                            onClick={()=>insertScene(index)}
                            className="relative z-10 rounded-full border border-indigo-400/30 bg-[#1e263c] px-4 py-1 text-xs text-indigo-200 opacity-50 transition-opacity hover:opacity-100 group-hover/add:opacity-100 focus:opacity-100">＋ Add scene</button>
                        </div>
                        <article className="liquid-glass-card relative border border-white/10 p-4">
                          <header className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-3">
                            <div><span className="font-mono text-sm font-semibold text-violet-200">{timecode}</span>
                              <span className="ml-3 text-xs text-slate-400">{scene.title} · {scene.duration.toFixed(1)}s</span></div>
                            <div className="flex flex-wrap items-center gap-2">
                              <button type="button" disabled={busy||index===0} aria-label={'Move scene '+(index+1)+' earlier'}
                                onClick={()=>reorderScene(index,index-1)} className="rounded-lg px-2 py-1 text-xs text-slate-300 disabled:opacity-30">↑</button>
                              <button type="button" disabled={busy||index===scenes.length-1} aria-label={'Move scene '+(index+1)+' later'}
                                onClick={()=>reorderScene(index,index+1)} className="rounded-lg px-2 py-1 text-xs text-slate-300 disabled:opacity-30">↓</button>
                              <button type="button" onClick={()=>{setNarratorScene(narratorScene===index?null:index);setSelectedVoiceChoice(scene.voicePersona?.name||'');setNarratorPanel('voiceover');}}
                                className="rounded-lg border border-indigo-400/30 px-3 py-1.5 text-xs text-indigo-200">+ Add narrator</button>
                            </div>
                          </header>
                          {narratorScene===index && <div role="dialog" aria-label={'Select narrator for scene '+(index+1)} className="absolute right-3 top-12 z-40 w-[min(340px,94%)] rounded-2xl border border-indigo-400/30 bg-[#1b2032] p-4 shadow-2xl">
                            <div className="flex justify-between gap-2"><strong className="text-sm">Add Narrator</strong>
                              <button type="button" aria-label="Close narrator" onClick={()=>setNarratorScene(null)} className="text-slate-300">×</button></div>
                            <div className="mt-3 flex gap-2">
                              {(['voiceover','avatar'] as const).map(tab=><button type="button" key={tab} onClick={()=>setNarratorPanel(tab)}
                                className={'rounded-lg px-3 py-2 text-xs '+(narratorPanel===tab?'bg-indigo-500/25 text-white':'text-slate-400')}>{tab==='voiceover'?'Voiceover':'Avatar'}</button>)}
                            </div>
                            {narratorPanel==='voiceover'?<>
                              <p className="mt-3 text-xs text-slate-400">My Voices</p>
                              <select aria-label="Narrator voice choice" value={selectedVoiceChoice} onChange={e=>{setSelectedVoiceChoice(e.target.value);if(voiceProfiles.some(p=>p.name===e.target.value))loadVoicePersona(e.target.value);}}
                                className="studio-step-input mt-2 w-full p-2 text-xs">
                                <option value="">Choose narrator…</option>
                                {voiceProfiles.map(profile=><option key={profile.name} value={profile.name}>{profile.name}</option>)}
                                <optgroup label="Gemini 3.8 Flash TTS">
                                  {['Charon','Puck','Kore'].map(actor=><option key={actor} value={'gemini:'+actor}>{actor}</option>)}
                                </optgroup>
                                <optgroup label="Kokoro local CPU">
                                  <option value="kokoro:am_adam">Adam</option><option value="kokoro:bf_emma">Emma</option>
                                </optgroup>
                              </select>
                              <details className="mt-3 rounded-xl border border-white/10 p-3">
                                <summary className="cursor-pointer text-xs text-indigo-200">Voice engine & save my voice</summary>
                                <div className="mt-3 space-y-2">
                                  <label className="block text-xs">Engine
                                    <select aria-label="Narrator engine" value={voiceEngine} onChange={e=>setVoiceEngine(e.target.value as VoiceEngine)}
                                      className="studio-step-input mt-1 block w-full p-2 text-xs">
                                      <option value="gemini">Gemini 3.8 Flash TTS</option><option value="kokoro">Kokoro 82M</option><option value="edge">Edge-TTS</option>
                                    </select>
                                  </label>
                                  {voiceEngine==='gemini' && <>
                                    <label className="block text-xs">Model
                                      <select aria-label="Narrator Gemini model" value={geminiVoiceModel} onChange={e=>setGeminiVoiceModel(e.target.value)}
                                        className="studio-step-input mt-1 block w-full p-2 text-xs">
                                        <option value="gemini-3.8-flash-tts">Gemini 3.8 Flash TTS</option><option value="gemini-3.8-flash-lite-tts">Flash-Lite</option>
                                      </select></label>
                                    <label className="block text-xs">Actor
                                      <select aria-label="Narrator Gemini actor" value={geminiVoiceName} onChange={e=>setGeminiVoiceName(e.target.value)}
                                        className="studio-step-input mt-1 block w-full p-2 text-xs">
                                        {['Charon','Puck','Kore','Zephyr','Fenrir'].map(v=><option key={v} value={v}>{v}</option>)}
                                      </select></label>
                                    <label className="block text-xs">Delivery notes
                                      <textarea aria-label="Narrator delivery notes" rows={3} value={geminiVoiceStyle}
                                        onChange={e=>setGeminiVoiceStyle(e.target.value)} className="studio-step-input mt-1 w-full p-2 text-xs"/>
                                    </label>
                                  </>}
                                  {voiceEngine==='kokoro' && <label className="block text-xs">Kokoro voice
                                    <select aria-label="Narrator Kokoro voice" value={kokoroVoice} onChange={e=>setKokoroVoice(e.target.value as KokoroVoice)}
                                      className="studio-step-input mt-1 block w-full p-2 text-xs">
                                      <option value="am_adam">Adam</option><option value="bf_emma">Emma</option>
                                      <option value="af_heart">Heart</option><option value="am_michael">Michael</option>
                                    </select></label>}
                                  {voiceEngine==='edge' && <label className="block text-xs">Edge voice
                                    <select aria-label="Narrator Edge voice" value={voice} onChange={e=>setVoice(e.target.value)}
                                      className="studio-step-input mt-1 block w-full p-2 text-xs">
                                      {VOICES.map(([v,n])=><option key={v} value={v}>{n}</option>)}
                                    </select></label>}
                                  <label className="block text-xs">My Voice profile name
                                    <input aria-label="Name voice profile" value={personaName} maxLength={60} onChange={e=>setPersonaName(e.target.value)}
                                      className="studio-step-input mt-1 block w-full p-2 text-xs" placeholder="Warm storyteller"/>
                                  </label>
                                  <button type="button" onClick={saveVoicePersona} className="rounded-lg border border-indigo-400/30 px-3 py-2 text-xs text-indigo-200">Save Voice Persona</button>
                                </div>
                              </details>
                              <label className="mt-3 flex items-center gap-2 text-xs text-slate-300">
                                <input type="checkbox" checked={narratorApplyAll} onChange={e=>setNarratorApplyAll(e.target.checked)}/> Apply to all scenes
                              </label>
                              <div className="mt-3 flex flex-wrap gap-2">
                                <button type="button" disabled={busy} onClick={()=>void (voiceEngine==='gemini'?auditionGeminiVoice():voiceEngine==='kokoro'?auditionKokoroVoice():testVoice())}
                                  className="rounded-lg border border-white/20 px-3 py-2 text-xs text-indigo-200">Test Selected Voice</button>
                                {((voiceEngine==='gemini'&&geminiVoiceSampleUrl)||(voiceEngine!=='gemini'&&voiceSampleUrl)) &&
                                  <audio controls className="h-9 w-full" src={voiceEngine==='gemini'?geminiVoiceSampleUrl:voiceSampleUrl}/>}
                                {personaSelection && <p className="text-[11px] text-slate-400">Last loaded voice: {personaSelection}</p>}
                              </div>
                              <button type="button" disabled={!selectedVoiceChoice} onClick={applyNarratorChoice} className="liquid-btn-primary mt-3 w-full px-4 py-2 text-xs">Apply to selected</button>
                            </>:<p className="mt-4 text-xs text-amber-200">Avatar generation is not supported by the installed voice engines yet. Use Voiceover to assign a narrator.</p>}
                          </div>}
                          <div className="mt-4 grid min-w-0 gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(160px,0.85fr)]">
                            <div className="flex min-w-0 flex-col">
                              <textarea aria-label={'Storyboard beat '+(index+1)+' narration'} rows={5} value={scene.narration}
                                onChange={e=>{setScenes(current=>updateStoryboardNarration(current,scene.id,e.target.value));setSubtitleOverrides(null);setApproved(false);setLastExport(null);}}
                                placeholder="Enter narration for this beat…" className="studio-step-input min-h-32 w-full p-3 text-sm leading-6"/>
                              {scene.audioUrl?<audio aria-label={'Scene '+(index+1)+' inline narration'} controls preload="none" src={scene.audioUrl} className="mt-3 h-9 w-full"/>:<span className="mt-3 text-xs text-amber-300">○ Needs voiceover</span>}
                              <button type="button" disabled={busy||!scene.narration.trim()} onClick={()=>void regenerateSceneVoice(index)}
                                className="mt-2 w-fit text-xs text-indigo-200 underline">🎙 {scene.audioUrl?'Regenerate voice':'Generate voice'}</button>
                              <label className="mt-2 w-fit cursor-pointer text-xs text-slate-300 underline">Upload recorded voice
                                <input aria-label={'Upload voice for scene '+(index+1)} type="file" accept="audio/*" className="sr-only" disabled={busy}
                                  onChange={e=>{void addNarration(index,e.target.files?.[0]);e.currentTarget.value='';}}/>
                              </label>
                            </div>
                            <div className="min-w-0">
                              <label onDragOver={e=>e.preventDefault()} onDrop={e=>{e.preventDefault();void addStoryboardArt(index,e.dataTransfer.files);}}
                                className="relative flex aspect-video cursor-pointer items-center justify-center overflow-hidden rounded-xl border-2 border-dashed border-indigo-400/35 bg-[#171e30]">
                                {visual?<img src={visual} alt={'Scene '+(index+1)+' visual'} className="h-full w-full object-cover"/>:
                                  <span className="flex flex-col items-center gap-1 text-center text-xs text-indigo-200"><span className="text-3xl">▧</span>Upload image</span>}
                                <span className="absolute left-2 top-2 rounded bg-black/75 px-2 py-1 text-xs">#{scene.visualIndex??'—'}</span>
                                <input type="file" aria-label={'Upload scene '+(index+1)+' artwork'} accept=".pdf,image/png,image/jpeg,image/webp" disabled={busy}
                                  className="sr-only" onChange={e=>{void addStoryboardArt(index,e.target.files);e.currentTarget.value='';}}/>
                              </label>
                              <select aria-label={'Scene '+(index+1)+' visual'} value={scene.imageUrl?String(assets.findIndex(asset=>asset.url===scene.imageUrl)):String(scene.visualIndex??'none')}
                                onChange={e=>setScene(index,{visualIndex:e.target.value==='none'?null:Number(e.target.value),imageUrl:''})}
                                className="studio-step-input mt-2 w-full p-2 text-xs">
                                <option value="none">No image</option>{assets.map((asset,i)=><option key={asset.url+i} value={i}>#{i} · {asset.name}</option>)}
                              </select>
                            </div>
                          </div>
                          <footer className="mt-4 flex flex-wrap items-center gap-2 border-t border-white/10 pt-3">
                            <label className="text-[11px] text-slate-400">Camera Motion
                              <select aria-label={'Scene '+(index+1)+' camera'} value={scene.effect} onChange={e=>setScene(index,{effect:e.target.value as SceneEffect})}
                                className="ml-2 rounded-full border border-white/15 bg-[#23283b] px-2 py-1 text-xs text-white">
                                <option value="none">Hold</option><option value="zoom">Push In</option><option value="zoomOut">Pull Out</option><option value="pan">Pan</option><option value="kenBurns">Ken Burns</option>
                              </select>
                            </label>
                            <label className="text-[11px] text-slate-400">Transition
                              <select aria-label={'Scene '+(index+1)+' transition'} value={scene.transition} onChange={e=>setScene(index,{transition:e.target.value as SceneTransition})}
                                className="ml-2 rounded-full border border-white/15 bg-[#23283b] px-2 py-1 text-xs text-white">
                                <option value="none">Cut</option><option value="fade">Fade</option>
                              </select>
                            </label>
                            <button type="button" disabled={busy||!scene.narration.trim()} onClick={()=>splitBeat(index)} className="text-xs text-cyan-200">✂ Split Beat</button>
                            <button type="button" disabled={busy} aria-label={'Delete scene '+(index+1)} onClick={()=>deleteScene(scene.id)}
                              className="ml-auto rounded-lg border border-rose-400/15 px-3 py-1.5 text-xs text-rose-300">Trash</button>
                          </footer>
                          {!!scene.visualCues?.length && <p className="mt-2 text-xs text-cyan-200">Visual cues: {scene.visualCues.map(c=>c.kind+' '+c.focus).join(' · ')}</p>}
                          {!!scene.pendingAssets?.length && <div className="mt-3 space-y-2">{scene.pendingAssets.map(slot=><PendingAssetDropZone key={slot.id} slot={slot}
                            sceneLabel={scene.title} disabled={busy} onUpload={file=>uploadPendingVariation(scene.id,slot.id,file)}/>)}</div>}
                        </article>
                      </div>;
                    })}
                    <div className="group/add relative flex h-12 items-center justify-center">
                      <div className="absolute inset-x-2 border-t border-dashed border-indigo-400/35 opacity-0 group-hover/add:opacity-100 group-focus-within/add:opacity-100"/>
                      <button type="button" disabled={busy} onClick={()=>insertScene(scenes.length)}
                        className="relative z-10 rounded-full border border-indigo-400/30 bg-[#1e263c] px-4 py-1 text-xs text-indigo-200 hover:bg-indigo-500/20">＋ Add scene</button>
                    </div>
                  </div>
                  <div className="sticky bottom-2 left-2 z-30 mt-3 flex w-fit items-center gap-2 rounded-full border border-white/20 bg-[#1d2334]/95 px-3 py-2 shadow-xl" aria-label="Storyboard zoom controls">
                    <button type="button" aria-label="Zoom out storyboard" onClick={()=>setStoryboardZoom(v=>Math.max(60,v-10))} className="px-2 text-lg text-white">−</button>
                    <button type="button" aria-label="Reset storyboard zoom" onClick={()=>setStoryboardZoom(100)} className="text-xs font-semibold text-indigo-200">{storyboardZoom}%</button>
                    <button type="button" aria-label="Zoom in storyboard" onClick={()=>setStoryboardZoom(v=>Math.min(160,v+10))} className="px-2 text-lg text-white">+</button>
                  </div>
                </div>
              </section>
              <aside className="liquid-glass-panel sticky top-28 min-w-0 space-y-4 p-4 sm:p-5" aria-label="Pinned Cinema Player">
                <header className="flex flex-wrap items-center justify-between gap-3">
                  <h2 className="text-base font-semibold">Cinema Player</h2>
                  <div className="flex gap-2">
                    <button type="button" onClick={()=>setMusicPanel(v=>!v)} className="rounded-lg border border-white/20 px-3 py-2 text-xs text-indigo-200">Add music</button>
                    <button type="button" onClick={()=>setElementsPanel(v=>!v)} className="rounded-lg border border-white/20 px-3 py-2 text-xs text-indigo-200">Elements</button>
                  </div>
                </header>
                {musicPanel && <div className="liquid-glass-card p-3">
                  <label className="block text-xs text-slate-300">Background music
                    <input type="file" accept="audio/*" onChange={e=>{void addSounds(e.target.files,'bgm');e.currentTarget.value='';}} className="mt-2 block w-full text-xs"/>
                  </label>
                  {bgmUrl && <audio controls src={bgmUrl} className="mt-2 w-full" onLoadedMetadata={e=>setBgmDuration(e.currentTarget.duration||0)}/>}
                  <label className="mt-2 block text-xs">Volume · {Math.round(bgmVolume*100)}%
                    <input type="range" min={0} max={0.6} step={0.01} value={bgmVolume} onChange={e=>setBgmVolume(Number(e.target.value))} className="w-full"/>
                  </label>
                  <label className="mt-2 block text-xs">Trim start · {bgmStartTime.toFixed(1)}s
                    <input aria-label="BGM trim start" type="range" min={0} max={Math.max(1,bgmDuration)} step={0.1} value={bgmStartTime} onChange={e=>setBgmStartTime(Number(e.target.value))} className="w-full"/>
                  </label>
                  <label className="mt-2 block text-xs">Trim end · {bgmEndTime===null?'End of track':bgmEndTime.toFixed(1)+'s'}
                    <input aria-label="BGM trim end" type="range" min={0} max={Math.max(1,bgmDuration)} step={0.1} value={bgmEndTime??Math.max(1,bgmDuration)} onChange={e=>setBgmEndTime(Number(e.target.value))} className="w-full"/>
                  </label>
                </div>}
                {elementsPanel && <div className="liquid-glass-card space-y-3 p-3">
                  <p className="text-xs text-slate-300">Audio elements & sound effects</p>
                  <input type="file" accept="audio/*" multiple onChange={e=>{void addSounds(e.target.files,'sfx');e.currentTarget.value='';}} className="block w-full text-xs"/>
                  {scenes.map((scene,i)=><label key={scene.id} className="block text-xs text-slate-400">{scene.title} SFX
                    <select value={scene.sfxUrl} onChange={e=>setScene(i,{sfxUrl:e.target.value})} className="studio-step-input mt-1 block w-full p-2 text-xs">
                      <option value="">None / auto cue</option>{sfxLibrary.map(sound=><option key={sound.url} value={sound.url}>{sound.name}</option>)}
                    </select>
                  </label>)}
                </div>}
                {clips.length>0?<div className="overflow-hidden rounded-2xl border border-white/20 bg-black p-1">
                  <Player ref={cinemaPlayerRef} component={ProductVideo} inputProps={{
                    clips,productName:title,resolution:'720p' as const,aspectRatio:'16:9' as const,
                    audioEnabled:true,subtitles,bgmUrl:bgmUrl||null,bgmVolume,bgmStartTime,bgmEndTime,
                  }} durationInFrames={frames} fps={30} compositionWidth={1280} compositionHeight={720}
                    controls allowFullscreen style={{width:'100%',aspectRatio:'16 / 9'}}/>
                </div>:<div className="grid aspect-video place-items-center rounded-2xl bg-black/70 text-xs text-slate-400">Add a scene to preview the video</div>}
                <div className="flex flex-wrap items-center gap-2">
                  <button type="button" onClick={()=>cinemaPlayerRef.current?.toggle()} className="rounded-lg border border-white/20 px-3 py-2 text-xs">Play / Pause</button>
                  <input aria-label="Scrub pinned cinema" type="range" min={0} max={Math.max(1,frames-1)} value={Math.min(cinemaFrame,frames-1)} step={1}
                    onChange={e=>{cinemaPlayerRef.current?.seekTo(Number(e.target.value));setCinemaFrame(Number(e.target.value));}} className="min-w-24 flex-1"/>
                  <span className="font-mono text-[11px] text-slate-300">{new Date(Math.floor(cinemaFrame/30)*1000).toISOString().slice(11,19)} / {new Date(Math.floor(frames/30)*1000).toISOString().slice(11,19)}</span>
                  <span className="rounded-full border border-white/20 px-2 py-1 text-[11px]">16:9</span>
                  <button type="button" onClick={()=>cinemaPlayerRef.current?.requestFullscreen()} className="text-xs text-indigo-200">Fullscreen</button>
                </div>
                <div className="space-y-2 border-t border-white/10 pt-4" aria-label="Pre-flight checklist">
                  <p className="text-xs font-semibold text-white">Pre-flight readiness</p>
                  <p className={'text-xs '+(unmatched?'text-amber-300':'text-emerald-300')}>{approvalChecklist.matchedScenes}/{scenes.length} scenes with visuals</p>
                  <p className={'text-xs '+(unvoiced?'text-amber-300':'text-emerald-300')}>{approvalChecklist.voicedScenes}/{scenes.length} scenes voiced</p>
                  <p className="text-xs text-slate-400">{approvalChecklist.missingVariationSlots} optional variation slots pending · {missingSfx} unmatched SFX cues · {seconds.toFixed(1)}s total</p>
                  <label className="block text-xs text-slate-300">Export resolution
                    <select aria-label="Storyboard export resolution" value={exportResolution} onChange={e=>{setExportResolution(e.target.value as VideoResolution);setApproved(false);}}
                      className="studio-step-input mt-2 block w-full p-2 text-xs">
                      {['1080p','720p','480p','360p','240p'].map(res=><option key={res} value={res}>{res}</option>)}
                    </select>
                  </label>
                  <label className="flex items-start gap-2 text-xs text-slate-300">
                    <input type="checkbox" checked={approved} onChange={e=>setApproved(e.target.checked)}/>
                    Reviewed visuals, narration, audio levels and captions
                  </label>
                  <button type="button" disabled={busy||!approved||!approvalChecklist.canExport}
                    onClick={()=>void exportVideo()} className="liquid-btn-primary w-full px-4 py-3 text-xs">
                    {busy?'Rendering…':'Render Approved '+exportResolution+' MP4'}
                  </button>
                  {renderProgress!==null && <div className="h-2 overflow-hidden rounded bg-slate-700">
                    <div role="progressbar" aria-valuenow={renderProgress} aria-valuemin={0} aria-valuemax={100}
                      className="h-full bg-indigo-400 transition-all" style={{width:renderProgress+'%'}}/>
                  </div>}
                  {lastExport && <a href={lastExport.url} download={lastExport.filename} className="block text-xs text-emerald-300 underline">Download MP4 · {lastExport.filename}</a>}
                </div>
                <button type="button" onClick={()=>setActiveTab(4)} className="w-full rounded-xl border border-indigo-400/30 px-4 py-3 text-xs text-indigo-200">Open full Preview & Export →</button>
              </aside>
            </div>
          </div>}
          {activeTab === 4 && <div role="tabpanel" id="studio-step-panel-4" aria-labelledby="studio-step-tab-4" className="space-y-6">
            <section className="liquid-glass-panel p-5 sm:p-7" aria-labelledby="master-cinema-player">
              <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
                <div>
                  <p className="text-xs font-semibold uppercase tracking-[0.18em] text-indigo-300">Stage 04 · Cinema Review</p>
                  <h1 id="master-cinema-player" className="mt-2 text-2xl font-bold tracking-tight text-white sm:text-3xl">Master Cinema Player</h1>
                  <p className="mt-2 text-sm text-slate-400">Exact project timeline, cinematic transitions, SFX, music trim and channel subtitles in one final composition.</p>
                </div>
                <span className="liquid-glass-card rounded-full px-3 py-2 text-xs text-indigo-100">16:9 · Remotion · 30 fps</span>
              </div>
              {clips.length>0 ? <>
                <div className="mx-auto max-w-5xl overflow-hidden rounded-2xl border border-indigo-200/25 bg-black p-1 shadow-[0_12px_55px_rgba(0,0,0,0.5),inset_0_1px_0_rgba(255,255,255,0.18)]">
                  <Player ref={cinemaPlayerRef} component={ProductVideo} inputProps={{
                    clips, productName:title,resolution:'720p' as const,aspectRatio:'16:9' as const,
                    audioEnabled:true,subtitles,bgmUrl:bgmUrl||null,bgmVolume,bgmStartTime,bgmEndTime,
                  }} durationInFrames={frames} fps={30} compositionWidth={1280} compositionHeight={720}
                    controls allowFullscreen style={{width:'100%',aspectRatio:'16 / 9'}}/>
                </div>
                <div className="mx-auto mt-4 flex max-w-5xl flex-wrap items-center gap-3 text-sm">
                  <button type="button" aria-label="Play or pause preview" onClick={()=>cinemaPlayerRef.current?.toggle()} className="rounded-xl border border-white/20 px-4 py-2.5 text-indigo-200 hover:bg-white/10">Play / Pause</button>
                  <label className="min-w-[180px] flex-1 text-xs text-slate-400">Scrub timeline
                    <input aria-label="Scrub cinema preview" type="range" min="0" max={Math.max(1,frames-1)} step="1"
                      value={Math.min(cinemaFrame,Math.max(0,frames-1))}
                      onChange={e=>{const frame=Number(e.target.value);cinemaPlayerRef.current?.seekTo(frame);setCinemaFrame(frame);}}
                      className="mt-2 block w-full"/>
                  </label>
                  <span aria-live="off" className="font-mono text-xs text-slate-300">Frame {cinemaFrame} / {frames} · {(cinemaFrame/30).toFixed(2)}s / {(frames/30).toFixed(2)}s</span>
                  <button type="button" onClick={()=>{try{cinemaPlayerRef.current?.requestFullscreen();}catch{setError('Fullscreen is unavailable in this browser.');}}}
                    className="rounded-xl border border-white/20 px-4 py-2.5 text-slate-200 hover:bg-white/10">Fullscreen</button>
                </div>
                <p className="mx-auto mt-3 max-w-5xl text-xs text-slate-500">Channel captions suppress the original clip-level subtitle overlay; audio timing and soundtrack levels match the final export inputs.</p>
              </> : <p className="rounded-xl border border-white/10 bg-black/30 p-8 text-center text-slate-400">Create a scene plan in Direction to unlock the cinema preview.</p>}
            </section>
            <section className="liquid-glass-panel p-5 sm:p-7" aria-label="Pre-Flight Readiness Checklist and Render Console">
              <div>
                <p className="text-xs font-semibold uppercase tracking-[0.18em] text-emerald-300">Production Pre-Flight</p>
                <h2 className="mt-2 text-xl font-semibold text-white">Readiness Checklist & Render Command Bar</h2>
                <p className="mt-2 text-sm text-slate-400">Confirm the essential media coverage before spending CPU time. Optional visual variations remain editorial notes.</p>
              </div>
              <div className="mt-5 grid gap-3 sm:grid-cols-2" aria-label="Render readiness">
                <div className="liquid-glass-card flex items-start gap-3 p-4">
                  <span aria-hidden="true" className="text-lg text-emerald-300">✓</span>
                  <div><p className="text-sm font-semibold text-white">Total Duration</p>
                    <p className="mt-1 text-xs text-slate-300">{approvalChecklist.durationSeconds.toFixed(1)}s · {frames.toLocaleString()} frames @ 30fps</p>
                  </div>
                </div>
                <div className="liquid-glass-card flex items-start justify-between gap-3 p-4">
                  <div className="flex items-start gap-3">
                    <span aria-hidden="true" className={'text-lg '+(approvalChecklist.missingVisuals===0?'text-emerald-300':'text-amber-300')}>{approvalChecklist.missingVisuals===0?'✓':'!'}</span>
                    <div><p className="text-sm font-semibold text-white">Scene & Asset Coverage</p>
                      <p className="mt-1 text-xs text-slate-300">{approvalChecklist.matchedScenes} / {approvalChecklist.totalScenes} scenes matched to visuals</p></div>
                  </div>
                  {approvalChecklist.missingVisuals>0 && <button type="button" onClick={()=>setActiveTab(3)} className="shrink-0 text-xs text-indigo-200 underline">Fix in Timeline →</button>}
                </div>
                <div className="liquid-glass-card flex items-start justify-between gap-3 p-4">
                  <div className="flex items-start gap-3">
                    <span aria-hidden="true" className={'text-lg '+(approvalChecklist.missingVoices===0?'text-emerald-300':'text-amber-300')}>{approvalChecklist.missingVoices===0?'✓':'!'}</span>
                    <div><p className="text-sm font-semibold text-white">Narration Status</p>
                      <p className="mt-1 text-xs text-slate-300">{approvalChecklist.voicedScenes} / {approvalChecklist.totalScenes} scenes voiced</p></div>
                  </div>
                  {approvalChecklist.missingVoices>0 && <button type="button" onClick={()=>setActiveTab(3)} className="shrink-0 text-xs text-indigo-200 underline">Fix in Voiceover →</button>}
                </div>
                <div className="liquid-glass-card flex items-start justify-between gap-3 p-4">
                  <div className="flex items-start gap-3">
                    <span aria-hidden="true" className={'text-lg '+(approvalChecklist.missingVariationSlots===0?'text-emerald-300':'text-amber-300')}>{approvalChecklist.missingVariationSlots===0?'✓':'!'}</span>
                    <div><p className="text-sm font-semibold text-white">Unresolved Variation Slots</p>
                      <p className="mt-1 text-xs text-slate-300">{approvalChecklist.missingVariationSlots} pending · optional editorial note, not an export blocker</p></div>
                  </div>
                  {approvalChecklist.missingVariationSlots>0 && <button type="button" onClick={()=>setActiveTab(3)} className="shrink-0 text-xs text-indigo-200 underline">Review Direction →</button>}
                </div>
              </div>
              {!approvalChecklist.canExport && <p role="alert" className="mt-4 rounded-xl border border-amber-400/20 bg-amber-500/10 p-3 text-sm text-amber-200">Rendering requires an assigned visual and recorded narration for every scene.</p>}
              <div className="mt-6 grid gap-4 rounded-2xl border border-white/10 bg-black/20 p-5 md:grid-cols-[minmax(220px,0.5fr)_minmax(0,1.5fr)]">
                <label className="text-sm font-medium text-slate-200">Export Resolution
                  <select aria-label="Export Resolution" value={exportResolution} onChange={e=>{setExportResolution(e.target.value as VideoResolution);setApproved(false);}}
                    className="studio-step-input mt-2 block w-full p-3 text-sm">
                    <option value="1080p">1080p Full HD (1920×1080)</option>
                    <option value="720p">720p HD (1280×720)</option>
                    <option value="480p">480p (854×480)</option>
                    <option value="360p">360p (640×360)</option>
                    <option value="240p">240p (426×240)</option>
                  </select>
                </label>
                <label className="flex cursor-pointer items-start gap-3 text-sm text-slate-200">
                  <input type="checkbox" checked={approved} onChange={e=>setApproved(e.target.checked)}
                    className="mt-1 h-4 w-4 shrink-0 accent-indigo-400"/>
                  <span>I have reviewed the visuals, narration, audio levels, and captions. I approve this video for final rendering.</span>
                </label>
                <div className="md:col-span-2 flex flex-wrap items-center justify-between gap-4 border-t border-white/10 pt-4">
                  <p className="text-xs text-slate-400">Rendering uses the selected resolution and saves inside this project’s exports folder.</p>
                  <button type="button" disabled={busy||!approved||!approvalChecklist.canExport||!projectSlug}
                    onClick={()=>void exportVideo()} className="liquid-btn-primary px-7 py-3.5 text-sm disabled:cursor-not-allowed disabled:opacity-35">
                    {busy?'Rendering '+exportResolution+' MP4…':'Render Approved '+exportResolution+' MP4'}
                  </button>
                </div>
              </div>
              {renderProgress!==null && <div className="mt-6 rounded-2xl border border-indigo-400/20 bg-indigo-500/[0.06] p-4" aria-live="polite">
                <div className="flex items-center justify-between gap-3 text-xs text-indigo-100">
                  <span>{renderPhase||'Preparing renderer…'}</span><span className="font-mono">{Math.round(renderProgress)}%</span>
                </div>
                <div className="mt-3 h-2.5 overflow-hidden rounded-full bg-black/50">
                  <div role="progressbar" aria-label="MP4 render progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(renderProgress)}
                    className="h-full rounded-full bg-indigo-400 shadow-[0_0_15px_rgba(129,140,248,0.75)] transition-[width] duration-300"
                    style={{width:renderProgress+'%'}}/>
                </div>
              </div>}
              {lastExport && <div className="mt-6 rounded-2xl border border-emerald-400/25 bg-emerald-500/[0.06] p-5" role="status">
                <h3 className="text-lg font-semibold text-emerald-200">Final MP4 Ready</h3>
                <p className="mt-1 text-xs text-slate-300">Rendered {lastExport.resolution} · {new Date(lastExport.timestamp).toLocaleString()}</p>
                <video src={lastExport.url} controls playsInline preload="metadata" className="mt-4 aspect-video w-full max-w-2xl rounded-xl bg-black" aria-label="Rendered final MP4 preview"/>
                <div className="mt-4 flex flex-wrap items-center gap-4">
                  <a href={lastExport.url} download={lastExport.filename} className="liquid-btn-primary inline-flex px-5 py-3 text-sm">Download MP4</a>
                  <span className="break-all font-mono text-xs text-slate-400">public/projects/{projectSlug}/exports/{lastExport.filename}</span>
                </div>
              </div>}
            </section>
          </div>}
        </div>
        <p className="mt-10 text-center text-xs text-slate-500">
          Local-first Studio · AI-assisted direction · Remotion export · Original upstream MIT attribution preserved
        </p>
      </div>
    </main>
  );
}
