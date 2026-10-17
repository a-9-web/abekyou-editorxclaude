'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Player, type PlayerRef, type CallbackListener } from '@remotion/player';
import { ProductVideo } from '@/src/ProductVideo';
import { TimeBasedSubtitle } from '@/src/TimeBasedSubtitle';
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
import { attachPendingAssets, reconcilePendingAssetIndices, resolvePendingAsset,
  parseDirectionReviewerInput, parseGeneratedDirection, EMPTY_DIRECTION_WARNING,
  type DirectionMode, type DirectionReviewResult } from '@/lib/studio/dual-direction';
import { buildAssetGenerationPrompt, buildProDirectionPrompt, normalizeVisualStyle, normalizeBatchSize,
  VISUAL_STYLE_OPTIONS, type VisualStyleId, type SceneBatchSize, type PromptBuildInput } from '@/lib/studio/prompts';
import { applyVisualSuggestions, type AppliedVisualPlan, type VisualSuggestion } from '@/lib/studio/vision';
import { applyVisualCues, type VisionDirection } from '@/lib/studio/direction';
import { makeContactSheets } from '@/lib/studio/contact-sheet';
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
const MOTIONS: SceneEffect[] = ['kenBurns', 'zoom', 'pan', 'zoomOut', 'pulse', 'none'];
const TRANSITIONS: SceneTransition[] = ['none', 'fade', 'crossfade', 'slideLeft', 'slideRight', 'zoomIn', 'zoomOut'];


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
  const [draggedAsset, setDraggedAsset] = useState<number | null>(null);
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
  const [directionWarning, setDirectionWarning] = useState('');
  const [lockedDirection, setLockedDirection] = useState(false);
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
        if(Array.isArray(data.scenes)){setScenes(data.scenes as StudioScene[]);setLockedDirection(data.scenes.length>0);}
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
    if(activeTab!==4 || !clips.length || !cinemaPlayerRef.current)return;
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
  const styleDescription=channelStyleId==='custom'?customStyle:currentChannelStyle.assetPromptTemplate;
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
    setDraggedAsset(null);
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
    setDirectionWarning('');
    setDirectionReport(null);
    setLockedDirection(false);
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
      setScenes(plan.scenes); setLockedDirection(true); setSubtitleOverrides(null); setApproved(false); setError(''); setStatus('Draft prepared. For more expressive direction, copy the prompt into ChatGPT or Gemini.');
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
  };
  const importDirectorPlan = () => {
    try {
      const plan = parseDirectorPlan(directorJson);
      const next = lockDirectionScenes(scenes,plan.scenes);
      if (scenes.some(s=>s.audioUrl) && next.some(s=>!s.audioUrl) &&
        !window.confirm('Changed narration requires new voice generation for affected scenes. Continue?')) return;
      setTitle(plan.title);setScenes(assignSequentialAssets(next,assets));
      if(next.length!==scenes.length || next.some((s,i)=>s.narration!==scenes[i]?.narration)) setSubtitleOverrides(null);
      setApproved(false);setError('');setDirectionWarning('');setDirectionReport(null);
      setLockedDirection(true);
      setStatus('Applied '+next.length+' scenes from pasted Direction JSON. Ready for Step 4: Voiceover.');
    }catch(e){setError(e instanceof Error?e.message:String(e));}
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
  const runDirectionEngine = async (mode: DirectionMode) => {
    if (busy) return;
    setDirectionWarning('');
    setError('');
    // Reject before preparing images or contacting the provider.
    const reviewerInput = mode === 'reviewer' ? parseDirectionReviewerInput(directorJson) : null;
    if (reviewerInput && !reviewerInput.valid) {
      setDirectionWarning(EMPTY_DIRECTION_WARNING);
      return;
    }
    if (!script.trim()) {
      setDirectionWarning('Paste a script in Section 1 before running the Direction Engine.');
      return;
    }
    if (mode === 'reviewer' && !assets.length) {
      setDirectionWarning('Import the visuals in Section 3 first. Direction Reviewer needs actual images to verify visualIndex assignments.');
      return;
    }
    setBusy(true); setApproved(false); setDirectionReport(null); setStatus('Preparing Direction ' + mode + '…');
    try {
      if (assets.length > 40) throw new Error('The current vision API supports a maximum of 40 uploaded images per analysis.');
      const sheets = assets.length ? await makeContactSheets(assets, setStatus) : [];
      const reviewerPlan = reviewerInput && reviewerInput.valid ? reviewerInput.plan : null;
      const response = await fetch('/api/studio/analyze-visuals', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode, script, style: styleDescription,
          batchSize, plan: reviewerPlan,
          scenes: (reviewerPlan?.scenes ?? scenes).map(s => ({
            title: s.title, narration: s.narration, visualPrompt: s.visualPrompt,
            visualIndex: s.visualIndex, duration: s.duration, transition: s.transition,
          })),
          assets: assets.map((asset, index) => ({ index, name: asset.name })),
          sheets,
        }),
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(String(body.error || 'Direction analysis failed.'));
      if (!body.plan) throw new Error('Direction engine did not return a valid scene plan.');
      const plan = parseGeneratedDirection(body.plan);
      if (mode === 'generator') setDirectorJson(JSON.stringify(body.plan, null, 2));
      const report: DirectionReviewResult = {
        mode, plan,
        matches: Array.isArray(body.matches) ? body.matches : [],
        direction: {
          cues: Array.isArray(body.cues) ? body.cues : [],
          needs: Array.isArray(body.needs) ? body.needs : [],
          cuts: Array.isArray(body.cuts) ? body.cuts : [],
        },
        findings: Array.isArray(body.findings) ? body.findings : [],
        transitionFixes: Array.isArray(body.transitionFixes) ? body.transitionFixes : [],
        model: body.model, cached: Boolean(body.cached),
      };
      setDirectionReport(report);
      setVisionMatches(report.matches);
      setVisionDirection(report.direction);
      setStatus((body.cached ? 'Cached result. ' : '') + 'Direction ' + mode +
        ' ready for approval: ' + plan.scenes.length + ' scenes, ' +
        report.direction.needs.length + ' missing visuals, ' +
        report.findings.length + ' review findings. Nothing was automatically applied.');
    } catch (err) { setError(err instanceof Error ? err.message : String(err)); }
    finally { setBusy(false); }
  };

  const applyDirectionImprovements = () => {
    if (!directionReport || busy) return;
    const report = directionReport;
    const proposed = lockDirectionScenes(scenes,report.plan.scenes);
    if (scenes.some(s => s.audioUrl) && proposed.some(s => !s.audioUrl) &&
        !window.confirm('Some generated/revised narration differs from your recorded audio. Applying will require new voice generation for those scenes. Continue?')) return;

    let merged = proposed.map((scene, i) =>
      report.transitionFixes?.some(fix => fix.sceneIndex === i)
        ? { ...scene, transition: 'none' as const } : scene);
    const matches = applyVisualSuggestions(merged, assets, report.matches);
    merged = applyVisualCues(matches.scenes, report.direction.cues);
    const pending = attachPendingAssets(merged, report.direction.needs, assets.length);
    setScenes(assignSequentialAssets(pending.scenes,assets));
    if (merged.length !== scenes.length || merged.some((s, i) => s.narration !== scenes[i]?.narration)) {
      setSubtitleOverrides(null);
    }
    setTitle(report.plan.title || title);
    setVisionMatches([]);
    setLastAppliedVision(matches.details);
    setApproved(false);
    setError('');
    setDirectionReport(null);
    setLockedDirection(true);
    setStatus('Reviewed improvements applied: ' + matches.assigned + ' image matches, ' +
      report.direction.cues.length + ' timed visual actions, ' +
      pending.added + ' pending asset slots. Ready slots are staged, not silent new video cuts.');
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
    let response = await call();
    if (response.status === 429 && engine === 'gemini') {
      setStatus('Waiting for Gemini TTS quota cooldown…');
      await new Promise(resolve => setTimeout(resolve, 8500));
      response = await call();
    }
    const data = await response.json().catch(() => ({}));
    if (!response.ok || !data.url) throw new Error(String(data.error || 'Voice synthesis failed (HTTP ' + response.status + ')'));
    return {
      url: (await adoptProjectMedia(projectSlug,data.url,'audio',
        'scene-'+String(sceneNumber).padStart(2,'0')+'-'+engine+(data.url.endsWith('.wav')?'.wav':'.mp3'))).url,
      durationSeconds: typeof data.durationSeconds === 'number' && Number.isFinite(data.durationSeconds)
        ? data.durationSeconds : await mediaDuration(data.url),
      words: data.words, wordTimingStatus: data.wordTimingStatus,
    };
  };

  const regenerateSceneVoice = async (index: number) => {
    if (busy || !scenes[index]) return;
    setBusy(true); setApproved(false); setError('');
    try {
      // Split ONLY the chosen scene. Preserve unrelated scene audio, IDs and visual direction.
      const target = scenes[index];
      const parts = splitStudioScenesForEdgeTts([target]);
      if (!target.narration.trim()) throw new Error('Scene has no narration.');
      if (scenes.length + parts.length - 1 > 80) throw new Error('Scene split would exceed 80 scenes.');
      const working = [...scenes.slice(0,index), ...parts, ...scenes.slice(index+1)];
      if (parts.length > 1) { setScenes([...working]); setSubtitleOverrides(null); }
      for (let part=0;part<parts.length;part++) {
        const sceneIndex = index+part;
        setStatus('Generating scene ' + (index+1) + ', part ' + (part+1) + '/' + parts.length + ' via ' + voiceEngine + '…');
        const response = await requestProductionVoice(working[sceneIndex].narration,sceneIndex+1,working[sceneIndex].voicePersona);
        working.splice(0, working.length, ...applySingleSceneNarration(working, sceneIndex, response));
        setScenes([...working]);
        setSubtitleOverrides(null);
      }
      setStatus('Scene ' + (index+1) + ' narration regenerated. All other audio and visual metadata retained.');
    } catch (err) { setError(err instanceof Error ? err.message : String(err)); }
    finally { setBusy(false); }
  };

  const generateVoices = async () => {
    if (!scenes.length || busy) return;
    setBusy(true); setApproved(false); setError('');
    try {
      const working = splitStudioScenesForEdgeTts(scenes);
      if (working.length !== scenes.length) { setScenes([...working]); setSubtitleOverrides(null); }
      for (let i=0;i<working.length;i++) {
        setAudioProgress('Voicing scene '+(i+1)+' of '+working.length+' via '+(voiceEngine==='kokoro'?'Kokoro 82M':voiceEngine==='gemini'?'Gemini 3.8':'Edge-TTS')+'…');
        setStatus('Generating scene audio ' + (i+1) + '/' + working.length + ' (' + voiceEngine + ')…');
        const response = await requestProductionVoice(working[i].narration,i+1,working[i].voicePersona);
        working[i] = applyNarrationResult(working[i], response);
        setScenes([...working]);
        setSubtitleOverrides(null);
        if ((working[i].voicePersona?.engine??voiceEngine) === 'gemini' && i < working.length-1) {
          setStatus('Gemini voice ready for scene ' + (i+1) + '. Waiting 8 seconds for the next request…');
          await new Promise(resolve => setTimeout(resolve, 8200));
        }
      }
      setAudioProgress('Voiceover generation complete.');
      setStatus('Audio generation complete. Durations measured from audio; Edge alignment is exact, Gemini/Kokoro word timing is estimated.');
    } catch (err) { setError(err instanceof Error ? err.message : String(err)); }
    finally { setBusy(false); }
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
          <section className="grid gap-5 lg:grid-cols-[minmax(0,1.65fr)_minmax(300px,1fr)]" aria-label="Script and visual style workspace">
            <div className="liquid-glass-panel flex min-w-0 flex-col p-5 sm:p-7">
              <div className="mb-6 flex items-start justify-between gap-4">
                <div>
                  <p className="text-xs font-semibold uppercase tracking-[0.18em] text-indigo-300">Step 01 · Foundation</p>
                  <h1 className="mt-2 text-2xl font-bold tracking-tight text-white sm:text-3xl">Your story begins here.</h1>
                  <p className="mt-2 text-sm text-slate-400">One source of truth for the full video narration.</p>
                </div>
                <span className="liquid-glass-card whitespace-nowrap rounded-full px-3 py-1.5 text-xs text-indigo-200">SCRIPT EDITOR</span>
              </div>
              <label htmlFor="studio-project-title" className="mb-2 text-sm font-medium text-slate-300">Project Title</label>
              <input id="studio-project-title" value={title}
                onChange={event => { setTitle(event.target.value); setApproved(false); }}
                maxLength={150} placeholder="Name this video..."
                className="studio-step-input mb-6 px-4 py-3.5 text-base font-medium" />
              <label htmlFor="studio-script" className="mb-2 text-sm font-medium text-slate-300">Full Narration Script</label>
              <textarea id="studio-script" value={script}
                onChange={event => { setScript(event.target.value); setDirectionReport(null); setApproved(false); }}
                rows={18} maxLength={50000} spellCheck
                placeholder="Paste your full script, or start writing here..."
                className="studio-step-input min-h-[350px] w-full flex-1 resize-y px-5 py-4 text-sm leading-7 placeholder:text-slate-600 sm:text-base" />
              <div className="mt-4 flex flex-wrap gap-2" aria-label="Live script metrics">
                <span className="liquid-glass-card rounded-full px-3 py-2 text-xs text-slate-200"><strong>{wordCount}</strong> words</span>
                <span className="liquid-glass-card rounded-full px-3 py-2 text-xs text-slate-200"><strong>~{studioSpeakingTime(wordCount)}</strong> speaking time · 150 WPM</span>
                <span className="liquid-glass-card rounded-full px-3 py-2 text-xs text-slate-200"><strong>{script.length}</strong> characters</span>
              </div>
              <p className="mt-5 rounded-xl border border-indigo-400/15 bg-indigo-500/[0.06] p-4 text-sm leading-relaxed text-indigo-100/85">
                Write or paste your full script here. Scene splitting and visual indexing happen in Stage 3 (Storyboard) before voice generation so your audio is never overwritten.
              </p>
            </div>
            <aside className="liquid-glass-panel flex h-fit flex-col gap-6 p-5 sm:p-7" aria-label="Global style and batch identity">
              <div>
                <p className="text-xs font-semibold uppercase tracking-[0.18em] text-cyan-300">Production identity</p>
                <h2 className="mt-2 text-xl font-semibold text-white">Style & Batch</h2>
                <p className="mt-2 text-sm leading-relaxed text-slate-400">Define the look before creating art. Changes update your prompt engine instantly.</p>
              </div>
              <label className="block text-sm font-medium text-slate-200" htmlFor="studio-visual-style">
                Visual Style
                <select id="studio-visual-style" value={normalizeVisualStyle(visualStyle)}
                  onChange={e => { setVisualStyle(e.target.value as VisualStyleId); if(e.target.value!=='custom')setChannelStyleId(e.target.value); setApproved(false); }}
                  className="studio-step-input mt-2 px-4 py-3.5 text-sm">
                  {VISUAL_STYLE_OPTIONS.map(option => <option key={option.id} value={option.id}>{option.label}</option>)}
                </select>
              </label>
              {normalizeVisualStyle(visualStyle) === 'custom' &&
                <label className="block text-sm font-medium text-slate-200" htmlFor="studio-custom-style">
                  Custom Style Bible
                  <textarea id="studio-custom-style" value={customStyle} rows={5}
                    onChange={e => { setCustomStyle(e.target.value); setApproved(false); }}
                    placeholder="Color palette, characters, backgrounds, lens, lighting, drawing rules and era..."
                    className="studio-step-input mt-2 p-3 text-sm leading-6" />
                </label>}
              <label className="block text-sm font-medium text-slate-200" htmlFor="studio-batch-size">
                Visual Batch Size
                <select id="studio-batch-size"
                  value={batchSize === 'all' ? 'all' : [10,20,25,30,40].includes(batchSize) ? String(batchSize) : 'custom'}
                  onChange={e => {
                    const next = e.target.value;
                    if (next === 'custom') {
                      const n = normalizeBatchSize(customBatchInput);
                      const custom = [10,20,25,30,40].includes(n as number) ? 21 : n;
                      setCustomBatchInput(String(custom));
                      setBatchSize(custom);
                    } else setBatchSize(normalizeBatchSize(next));
                  }}
                  className="studio-step-input mt-2 px-4 py-3.5 text-sm">
                  {[10,20,25,30,40].map(n => <option key={n} value={n}>{n} visuals per batch</option>)}
                  <option value="all">All required visuals</option>
                  <option value="custom">Custom integer…</option>
                </select>
              </label>
              {typeof batchSize === 'number' && ![10,20,25,30,40].includes(batchSize) &&
                <label className="block text-sm font-medium text-slate-200" htmlFor="studio-custom-batch">
                  Custom batch count (1–1000)
                  <input id="studio-custom-batch" inputMode="numeric" type="number" min="1" max="1000"
                    step="1" value={customBatchInput}
                    onChange={e => {
                      setCustomBatchInput(e.target.value);
                      if (/^[1-9]\d{0,3}$/.test(e.target.value) && Number(e.target.value) <= 1000)
                        setBatchSize(Number(e.target.value));
                    }}
                    className="studio-step-input mt-2 px-4 py-3.5 text-sm" />
                </label>}
              <div className="liquid-glass-card space-y-3 p-4">
                <p className="text-xs uppercase tracking-widest text-slate-400">Current setup</p>
                <div className="flex flex-wrap gap-2">
                  <span className="rounded-full border border-indigo-400/25 bg-indigo-500/10 px-3 py-1.5 text-xs font-semibold text-indigo-200">
                    {VISUAL_STYLE_OPTIONS.find(option => option.id === normalizeVisualStyle(visualStyle))?.label ?? 'Stickman (Minimalist)'}
                  </span>
                  <span className="rounded-full border border-cyan-400/25 bg-cyan-500/10 px-3 py-1.5 text-xs font-semibold text-cyan-200">
                    {batchSize === 'all' ? 'ALL visuals' : batchSize + ' visuals / batch'}
                  </span>
                </div>
                <p className="text-xs leading-relaxed text-slate-400">
                  Each batch counts base images and physical sub-scene variations, but not digital camera moves using existing images.
                </p>
              </div>
              <button type="button" onClick={() => setActiveTab(2)} disabled={busy || !hydrated}
                className="liquid-btn-primary mt-auto w-full px-5 py-3.5 text-sm">
                Continue to Assets & Prompts →
              </button>
            </aside>
          </section>
          </div>}
          {activeTab === 2 && <div role="tabpanel" id="studio-step-panel-2" aria-labelledby="studio-step-tab-2" className="space-y-5">
            <section className="liquid-glass-panel p-5 sm:p-7" aria-label="Dynamic Channel Style Manager">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div><p className="text-xs font-semibold uppercase tracking-widest text-cyan-300">Stage 02 · Your channel identity</p>
                  <h2 className="mt-2 text-xl font-semibold text-white">Dynamic Channel Style Manager</h2>
                  <p className="mt-2 text-xs text-slate-400">Edit reusable master image and storyboard instructions. Templates are saved to public/storage/channel_styles.json.</p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button type="button" disabled={styleSaving||channelStyles.length>=40} onClick={addChannelStyle}
                    className="rounded-xl border border-white/15 px-4 py-2.5 text-xs text-indigo-200">+ New Channel Style</button>
                  <button type="button" disabled={styleSaving} onClick={()=>void persistChannelStyles()}
                    className="liquid-btn-primary px-5 py-2.5 text-xs">{styleSaving?'Saving…':'Save Style Templates'}</button>
                </div>
              </div>
              <label className="mt-5 block text-sm text-slate-200">Active Channel Style
                <select aria-label="Active Channel Style" value={currentChannelStyle.id}
                  onChange={e=>{setChannelStyleId(e.target.value);setApproved(false);}} className="studio-step-input mt-2 w-full p-3">
                  {channelStyles.map(style=><option key={style.id} value={style.id}>{style.name}</option>)}
                </select>
              </label>
              <label className="mt-4 block text-xs text-slate-300">Style Name
                <input aria-label="Channel style name" maxLength={80} value={currentChannelStyle.name}
                  onChange={e=>editChannelStyle('name',e.target.value)} className="studio-step-input mt-2 w-full p-3"/>
              </label>
              <div className="mt-4 grid gap-4 lg:grid-cols-2">
                <label className="text-xs text-slate-300">Asset Batch Master Prompt Template
                  <textarea aria-label="Asset prompt template" rows={6} maxLength={6000} value={currentChannelStyle.assetPromptTemplate}
                    onChange={e=>editChannelStyle('assetPromptTemplate',e.target.value)}
                    className="studio-step-input mt-2 w-full p-3 text-xs leading-relaxed"/>
                </label>
                <label className="text-xs text-slate-300">Storyboard Breakdown Master Prompt Template
                  <textarea aria-label="Storyboard prompt template" rows={6} maxLength={6000} value={currentChannelStyle.storyboardPromptTemplate}
                    onChange={e=>editChannelStyle('storyboardPromptTemplate',e.target.value)}
                    className="studio-step-input mt-2 w-full p-3 text-xs leading-relaxed"/>
                </label>
              </div>
              <label className="mt-4 block text-xs text-slate-300">Visual batch size
                <select aria-label="Asset generation batch size" value={batchSize==='all'?'all':String(batchSize)}
                  onChange={e=>setBatchSize(normalizeBatchSize(e.target.value))} className="studio-step-input mt-2 w-full p-3">
                  {[10,20,25,30,40].map(n=><option key={n} value={n}>{n} visuals</option>)}
                  {typeof batchSize==='number'&&![10,20,25,30,40].includes(batchSize)&&<option value={String(batchSize)}>{batchSize} custom</option>}
                  <option value="all">All required visuals</option>
                </select>
              </label>
            </section>
            <section className="liquid-glass-panel p-5 sm:p-7" aria-label="Storyboard Breakdown Prompt">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div><p className="text-xs font-semibold uppercase tracking-widest text-violet-300">Prompt 2 · Same AI chat thread</p>
                  <h2 className="mt-2 text-xl font-semibold">Storyboard Breakdown Prompt</h2>
                  <p className="mt-2 text-xs text-slate-400">After generating asset batches, paste this into the same ChatGPT or Gemini thread. It reuses global image indices and requests an importable Director JSON plan.</p>
                </div>
                <CopyPromptButton value={proPrompt} label="Copy Storyboard Breakdown Prompt" disabled={!script.trim()} onError={setError}/>
              </div>
              <details className="mt-4 rounded-xl border border-white/10 p-3">
                <summary className="cursor-pointer text-xs text-indigo-200">Preview storyboard prompt JSON instructions</summary>
                <textarea readOnly value={proPrompt} aria-label="Storyboard Breakdown Prompt Preview" rows={10}
                  className="studio-step-input mt-3 w-full p-3 font-mono text-xs"/>
              </details>
            </section>

            <div className="liquid-glass-panel p-5 sm:p-7">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div>
                  <p className="text-xs font-semibold uppercase tracking-[0.18em] text-cyan-300">Step 02 · Visual library</p>
                  <h1 className="mt-2 text-2xl font-bold tracking-tight text-white sm:text-3xl">Build your visual world.</h1>
                  <p className="mt-2 max-w-2xl text-sm leading-relaxed text-slate-400">
                    Generate images using a consistent art direction, import your visuals, then organize the sequence before Direction.
                  </p>
                </div>
                <span className="liquid-glass-card rounded-full px-4 py-2 text-xs text-indigo-200">{assets.length} imported visuals</span>
              </div>
              <div className="mt-6 grid gap-3 sm:grid-cols-3" aria-label="Asset workflow status">
                <div className="liquid-glass-card p-4">
                  <p className="text-[11px] uppercase tracking-wider text-slate-400">Visual identity</p>
                  <p className="mt-2 text-sm font-semibold text-white">{VISUAL_STYLE_OPTIONS.find(option => option.id === normalizeVisualStyle(visualStyle))?.label ?? 'Custom'}</p>
                  <p className="mt-1 text-xs text-slate-400">Set in Script & Style</p>
                </div>
                <div className="liquid-glass-card p-4">
                  <p className="text-[11px] uppercase tracking-wider text-slate-400">Generation batch</p>
                  <p className="mt-2 text-sm font-semibold text-white">{batchSize === 'all' ? 'All required visuals' : batchSize + ' visuals'}</p>
                  <p className="mt-1 text-xs text-slate-400">Includes physical variations</p>
                </div>
                <div className="liquid-glass-card p-4">
                  <p className="text-[11px] uppercase tracking-wider text-slate-400">Awaiting variations</p>
                  <p className="mt-2 text-sm font-semibold text-white">{scenes.reduce((sum,scene) => sum + (scene.pendingAssets?.length ?? 0),0)} slots</p>
                  <p className="mt-1 text-xs text-slate-400">Reserved by Direction</p>
                </div>
              </div>
            </div>

            <section className="liquid-glass-panel p-5 sm:p-7" aria-labelledby="studio-asset-prompt-heading">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="max-w-2xl">
                  <p className="text-xs font-semibold uppercase tracking-[0.18em] text-indigo-300">01 / Generate</p>
                  <h2 id="studio-asset-prompt-heading" className="mt-2 text-xl font-semibold text-white">Prompt 1 — Asset Batch Prompt</h2>
                  <p className="mt-2 text-sm leading-relaxed text-slate-400">
                    Copy the locked style and character bible to ChatGPT, Gemini or another image tool. Keep the global image numbering consistent across batches and export 16:9 artwork.
                  </p>
                </div>
                <CopyPromptButton value={assetPrompt} label="Copy Asset Batch Prompt" disabled={!script.trim()} onError={setError} />
              </div>
              {!script.trim() && <p role="status" className="mt-4 rounded-xl border border-amber-400/25 bg-amber-500/[0.06] p-3 text-sm text-amber-100">Add a narration script in Step 1 to unlock the generation prompt.</p>}
              <details className="mt-5 rounded-xl border border-white/10 bg-white/[0.03] p-4 text-sm text-slate-300">
                <summary className="cursor-pointer font-medium text-indigo-200">Preview complete generation instructions</summary>
                <textarea readOnly value={assetPrompt} aria-label="Master asset prompt preview" rows={12}
                  className="mt-3 w-full rounded-lg border border-white/15 bg-black/20 p-3 font-mono text-xs text-slate-200" />
              </details>
              <p className="mt-3 text-xs leading-relaxed text-slate-500">External image tools can return fewer images than requested. Continue the numbering in the next batch; digital camera movement does not require extra artwork.</p>
            </section>

            <section className="liquid-glass-panel p-5 sm:p-7" aria-labelledby="studio-asset-import-heading">
              <div className="flex flex-wrap items-end justify-between gap-4">
                <div>
                  <p className="text-xs font-semibold uppercase tracking-[0.18em] text-cyan-300">02 / Import</p>
                  <h2 id="studio-asset-import-heading" className="mt-2 text-xl font-semibold text-white">Project media library</h2>
                  <p className="mt-2 text-sm text-slate-400">PDF slides are expanded into images. Files are saved inside this project’s asset folder.</p>
                </div>
                <span className="text-xs text-slate-400">{assets.length} file{assets.length===1?'':'s'} ready</span>
              </div>
              <label className={"mt-5 flex cursor-pointer flex-col items-center rounded-2xl border-2 border-dashed p-8 text-center transition-colors " +
                (busy ? 'cursor-not-allowed border-white/10 opacity-50' : 'border-indigo-400/30 bg-indigo-500/[0.06] hover:border-indigo-300/60 hover:bg-indigo-500/10')}>
                <span aria-hidden="true" className="mb-3 grid size-12 place-items-center rounded-2xl border border-indigo-400/30 bg-indigo-500/15 text-2xl text-indigo-200">+</span>
                <span className="text-base font-semibold text-indigo-100">Choose PDFs or images (multiple supported)</span>
                <span className="mt-2 text-xs text-slate-400">PNG, JPG, WebP, GIF or PDF · select multiple files in one batch</span>
                <input disabled={busy} type="file" multiple accept=".pdf,application/pdf,image/png,image/jpeg,image/webp,image/gif" className="sr-only"
                  onChange={e => { void addVisuals(e.target.files); e.currentTarget.value = ''; }} />
              </label>
              {assets.length === 0 ? <div className="mt-5 rounded-xl border border-white/10 bg-white/[0.02] px-5 py-8 text-center">
                <p className="text-sm font-medium text-slate-200">No artwork imported yet</p>
                <p className="mt-2 text-xs text-slate-400">Start with the master prompt above, then import your generated images or slides.</p>
              </div> : <div className="mt-6">
                <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h3 className="text-sm font-semibold text-white">Ordered visual sequence</h3>
                    <p className="mt-1 text-xs text-slate-400">Drag cards, use arrow buttons or choose an exact position. Scene mappings update when images move.</p>
                  </div>
                  <span className="text-xs text-slate-500">Sequence positions start at 1</span>
                </div>
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6">
                  {assets.map((asset, i) => <div key={asset.url + i}
                    draggable={!busy}
                    onDragStart={event => { event.dataTransfer.effectAllowed = 'move'; event.dataTransfer.setData('text/plain', String(i)); setDraggedAsset(i); }}
                    onDragOver={event => event.preventDefault()}
                    onDrop={event => { event.preventDefault(); const data = Number(event.dataTransfer.getData('text/plain')); const from = draggedAsset ?? (Number.isInteger(data) ? data : null); if (from !== null) moveAsset(from, i); setDraggedAsset(null); }}
                    onDragEnd={() => setDraggedAsset(null)}
                    className="group min-w-0 overflow-hidden rounded-2xl border border-white/10 bg-white/[0.04] transition-colors hover:border-indigo-400/35">
                    <div className="relative bg-black/30">
                      <img src={asset.url} alt={asset.name} loading="lazy" draggable={false} className="aspect-video w-full object-cover" />
                      <span className="absolute left-2 top-2 rounded-md border border-white/20 bg-black/75 px-2 py-1 text-xs font-semibold text-white">#{i+1}</span>
                    </div>
                    <p title={asset.name} className="truncate px-3 pt-3 text-xs font-medium text-slate-200">{asset.name}</p>
                    <div className="mt-2 flex items-center justify-between gap-1 border-t border-white/10 px-2 py-2">
                      <button type="button" disabled={busy || i===0} onClick={() => moveAsset(i,i-1)} className="rounded-md px-2 py-1 text-xs text-slate-200 hover:bg-white/10 disabled:opacity-30" aria-label={'Move ' + asset.name + ' earlier'}>←</button>
                      <button type="button" disabled={busy || i===assets.length-1} onClick={() => moveAsset(i,i+1)} className="rounded-md px-2 py-1 text-xs text-slate-200 hover:bg-white/10 disabled:opacity-30" aria-label={'Move ' + asset.name + ' later'}>→</button>
                      <label className="flex items-center gap-1 text-[10px] text-slate-400" title="Move image directly to any position">#
                        <select aria-label={'Move ' + asset.name + ' to position'} disabled={busy} value={i} onChange={e => moveAsset(i,Number(e.target.value))} className="w-11 rounded bg-[#252936] p-1 text-xs text-white">
                          {assets.map((_, p) => <option key={p} value={p}>{p+1}</option>)}
                        </select>
                      </label>
                      <button type="button" disabled={busy} onClick={() => removeAsset(i)} className="rounded-md px-2 py-1 text-xs text-rose-300 hover:bg-rose-500/10 disabled:opacity-30" aria-label={'Remove ' + asset.name}>×</button>
                    </div>
                  </div>)}
                </div>
              </div>}
            </section>

            {scenes.some(scene => scene.pendingAssets?.length) && <section className="liquid-glass-panel p-5 sm:p-7" aria-labelledby="studio-pending-assets-heading">
              <p className="text-xs font-semibold uppercase tracking-[0.18em] text-amber-300">03 / Complete</p>
              <h2 id="studio-pending-assets-heading" className="mt-2 text-xl font-semibold text-white">Pending recommended visual assets</h2>
              <p className="mt-2 text-sm text-slate-400">Upload each variation into its reserved scene slot. Expected global indices are labels, not empty positions inserted into your current library.</p>
              <div className="mt-5 grid gap-3 lg:grid-cols-2">
                {scenes.flatMap((scene,index) => (scene.pendingAssets ?? []).map(slot => (
                  <PendingAssetDropZone key={slot.id} slot={slot} sceneLabel={'Scene ' + (index+1)}
                    disabled={busy} onUpload={file => uploadPendingVariation(scene.id,slot.id,file)} />
                )))}
              </div>
            </section>}
            <div className="flex flex-wrap items-center justify-between gap-4 px-1">
              <p className="max-w-xl text-xs text-slate-400">Your library and asset order are saved with this project. The next step maps your visuals to narrated scenes; generating new timed cuts still requires Direction approval.</p>
              <button type="button" disabled={busy || !hydrated} onClick={() => setActiveTab(3)}
                className="liquid-btn-primary px-6 py-3 text-sm">Continue to Storyboard →</button>
            </div>
          </div>}

          {activeTab === 3 && <div role="tabpanel" id="studio-step-panel-3" aria-labelledby="studio-step-tab-3" className="space-y-5">
            <section className="liquid-glass-panel p-5 sm:p-7" aria-label="Storyboard and voice command bar">
              <p className="text-xs font-semibold uppercase tracking-widest text-violet-300">Stage 03 · CapCut AI Storyboard</p>
              <h1 className="mt-2 text-2xl font-bold">Storyboard & Voice</h1>
              <p className="mt-2 text-xs text-slate-400">Narration, visual beats, voice synthesis and subtitles in one workspace. Missing artwork is a safe placeholder.</p>
              {lockedDirection && <p role="status" className="mt-3 text-xs text-emerald-200">Scene direction is applied. Audio and visual edits save within this project.</p>}
              <div className="mt-5 grid gap-3 md:grid-cols-2 xl:grid-cols-4">
                <label className="text-xs text-slate-300">Voice persona
                  <select aria-label="Saved voice persona" value={personaSelection} onChange={e=>loadVoicePersona(e.target.value)}
                    className="studio-step-input mt-2 w-full p-3"><option value="">Select saved persona…</option>
                    {voiceProfiles.map(p=><option key={p.name} value={p.name}>{p.name}</option>)}</select>
                </label>
                <label className="text-xs text-slate-300">Name voice profile
                  <input aria-label="Voice profile name" value={personaName} maxLength={60} onChange={e=>setPersonaName(e.target.value)}
                    className="studio-step-input mt-2 w-full p-3" placeholder="Warm documentary narrator"/>
                </label>
                <button type="button" onClick={saveVoicePersona} className="mt-auto rounded-xl border border-white/15 px-4 py-3 text-xs text-indigo-200">Save Voice Persona</button>
                <button type="button" disabled={busy||!scenes.length} onClick={()=>void generateVoices()} className="liquid-btn-primary mt-auto px-4 py-3 text-sm">🎙 Generate All Voiceover</button>
                <label className="text-xs text-slate-300">Subtitle preset
                  <select aria-label="Storyboard subtitle style" value={subtitleSettings.preset}
                    onChange={e=>{setSubtitleSettings(v=>normalizeChannelSubtitles({...v,preset:e.target.value}));setApproved(false);}}
                    className="studio-step-input mt-2 w-full p-3">
                    {CHANNEL_SUBTITLE_PRESETS.map(x=><option key={x.id} value={x.id}>{x.label}</option>)}</select>
                </label>
                <label className="flex items-center justify-between gap-2 text-xs text-slate-300">Active Word Color
                  <input type="color" aria-label="Storyboard accent color" value={subtitleSettings.accentColor}
                    onChange={e=>setSubtitleSettings(v=>({...v,accentColor:e.target.value}))}/></label>
                <label className="flex items-center justify-between gap-2 text-xs text-slate-300">Text Color
                  <input type="color" aria-label="Storyboard text color" value={subtitleSettings.baseColor}
                    onChange={e=>setSubtitleSettings(v=>({...v,baseColor:e.target.value}))}/></label>
                <div className="flex flex-wrap items-center gap-2">
                  <button type="button" disabled={busy||!script.trim()} onClick={createDraft}
                    className="rounded-xl border border-white/20 px-4 py-3 text-xs text-slate-200">Draft Beats From Script</button>
                  <span className="text-xs text-slate-400">{scenes.length} beats · {scenes.filter(x=>x.audioUrl).length} voiced</span>
                </div>
              </div>
              {audioProgress && <p role="status" className="mt-3 text-xs text-indigo-200">{audioProgress}</p>}
            </section>
            <section className="liquid-glass-panel min-w-0 p-5 sm:p-6" aria-label="Storyboard Assembly & Scene Director Deck">
                <h2 className="text-xl font-semibold text-white">Storyboard Assembly & Scene Director Deck</h2>
                <p className="mt-2 text-xs text-slate-400">Reorder, swap artwork, and refine cinematic direction. Recorded audio remains attached to its scene.</p>
                {!scenes.length && <p className="mt-5 text-sm text-amber-200">Create a direction plan in Step 3 first.</p>}
                <div className="mt-5 max-h-[1000px] space-y-4 overflow-y-auto pr-1">
                  {scenes.map((scene,index)=>{
                    const visual=scene.imageUrl||assets[scene.visualIndex??-1]?.url||'';
                    const durationBefore=scenes.slice(0,index).reduce((n,item)=>n+item.duration,0);
                    return <article key={scene.id+'-'+index} className="liquid-glass-card p-4">
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div><p className="text-xs font-semibold text-indigo-200">Scene {index+1} · {scene.title}</p>
                          <p className="mt-1 text-xs text-slate-400">{scene.duration.toFixed(1)}s · {durationBefore.toFixed(1)}–{(durationBefore+scene.duration).toFixed(1)}s</p></div>
                        <div className="flex gap-2">
                          <button aria-label={'Move scene '+(index+1)+' earlier'} disabled={busy||index===0} onClick={()=>{setScenes(current=>{const next=[...current];[next[index-1],next[index]]=[next[index],next[index-1]];return next;});setApproved(false);setLastExport(null);}}
                            className="rounded-lg border border-white/10 px-3 py-2 text-sm disabled:opacity-30">↑</button>
                          <button aria-label={'Move scene '+(index+1)+' later'} disabled={busy||index===scenes.length-1} onClick={()=>{setScenes(current=>{const next=[...current];[next[index+1],next[index]]=[next[index],next[index+1]];return next;});setApproved(false);setLastExport(null);}}
                            className="rounded-lg border border-white/10 px-3 py-2 text-sm disabled:opacity-30">↓</button>
                        </div>
                      </div>
                      <div className="mt-4 flex flex-wrap gap-4">
                        <div className="relative h-24 w-44 shrink-0 overflow-hidden rounded-xl border border-white/10 bg-black/25">
                          {visual?<img src={visual} alt={scene.title} className="h-full w-full object-cover"/>:<label className="flex h-full cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed border-indigo-400/50 bg-indigo-500/10 px-2 text-center text-xs text-indigo-200">+ Upload Artwork
                            <input type="file" accept=".pdf,image/png,image/jpeg,image/webp,image/gif" className="sr-only" disabled={busy}
                              onChange={e=>{void addStoryboardArt(index,e.target.files);e.currentTarget.value='';}}/>
                          </label>}
                          <span className="absolute left-2 top-2 rounded bg-black/80 px-2 py-1 text-xs">#{scene.visualIndex??'—'}</span>
                        </div>
                        <div className="min-w-0 flex-1">
                          <textarea aria-label={'Storyboard beat '+(index+1)+' narration'} value={scene.narration} rows={3}
                            onChange={e=>{if(e.target.value===scene.narration)return;setScene(index,{narration:e.target.value,
                              audioUrl:'',wordTimings:undefined,wordTimingsAudioUrl:undefined,wordTimingSource:undefined,
                              duration:Math.max(2,e.target.value.trim().split(/\s+/).filter(Boolean).length/2.7)});}}
                            className="studio-step-input w-full p-3 text-xs leading-relaxed"/>
                          <p className="mt-2 text-xs text-slate-500">Subtitle span: {durationBefore.toFixed(1)}s – {(durationBefore+scene.duration).toFixed(1)}s · {scene.wordTimingSource==='aligned'?'Precise boundaries':'Estimated timing'}</p>
                          {scene.audioUrl?<audio controls preload="none" src={scene.audioUrl} aria-label={'Scene '+(index+1)+' inline narration'} className="mt-2 h-9 w-full"/>:<p className="mt-2 text-xs text-amber-300">Voiceover missing</p>}
                        </div>
                      </div>
                      <div className="mt-3 flex flex-wrap items-center gap-3">
                        <button type="button" onClick={()=>void regenerateSceneVoice(index)} disabled={busy||!scene.narration.trim()}
                          className="rounded-xl border border-indigo-400/30 px-4 py-2 text-xs text-indigo-200 disabled:opacity-40">🎙 {scene.audioUrl?'Regenerate':'Generate'} Voice</button>
                        <label className="cursor-pointer rounded-xl border border-white/15 px-4 py-2 text-xs text-slate-200">Upload Voice
                          <input type="file" className="sr-only" disabled={busy} accept="audio/*"
                            onChange={e=>{void addNarration(index,e.target.files?.[0]);e.currentTarget.value='';}}/>
                        </label>
                        <button type="button" onClick={()=>splitBeat(index)} disabled={busy||!scene.narration.trim()}
                          className="rounded-xl border border-white/15 px-4 py-2 text-xs text-cyan-200 disabled:opacity-40">✂ Split Beat</button>
                      </div>
                      <div className="mt-4 grid gap-3 sm:grid-cols-2">
                        <label className="text-xs text-slate-300">Visual Asset
                          <select aria-label={'Scene '+(index+1)+' visual'} value={scene.imageUrl?String(assets.findIndex(a=>a.url===scene.imageUrl)):String(scene.visualIndex??'none')}
                            onChange={e=>setScene(index,{visualIndex:e.target.value==='none'?null:Number(e.target.value),imageUrl:''})} className="studio-step-input mt-2 w-full p-2">
                            <option value="none">Unmapped</option>{assets.map((asset,i)=><option key={asset.url+i} value={i}>#{i} · {asset.name}</option>)}
                          </select>
                        </label>
                        <label className="text-xs text-slate-300">Camera Movement
                          <select aria-label={'Scene '+(index+1)+' camera'} value={scene.effect} onChange={e=>setScene(index,{effect:e.target.value as SceneEffect})} className="studio-step-input mt-2 w-full p-2">
                            {MOTIONS.map(m=><option key={m} value={m}>{m}</option>)}
                          </select>
                        </label>
                        <label className="text-xs text-slate-300">Transition
                          <select aria-label={'Scene '+(index+1)+' transition'} value={scene.transition} onChange={e=>setScene(index,{transition:e.target.value as SceneTransition})} className="studio-step-input mt-2 w-full p-2">
                            {TRANSITIONS.map(t=><option key={t} value={t}>{t}</option>)}
                          </select>
                        </label>
                        <label className="text-xs text-slate-300">Sound Effect Cue
                          <select aria-label={'Scene '+(index+1)+' sound effect'} value={scene.sfxUrl} onChange={e=>setScene(index,{sfxUrl:e.target.value,sfx:''})} className="studio-step-input mt-2 w-full p-2">
                            <option value="">None / Auto-match cue</option>{sfxLibrary.map(sound=><option key={sound.url} value={sound.url}>{sound.name}</option>)}
                          </select>
                        </label>
                      </div>
                      {!!scene.visualCues?.length && <div className="mt-4 flex flex-wrap gap-2">
                        {scene.visualCues.map((cue,i)=><span key={i} className="rounded-full border border-cyan-400/20 bg-cyan-500/10 px-3 py-1 text-[11px] text-cyan-200">
                          {cue.kind==='highlight'?'Tint':cue.kind==='zoom'?'Zoom':'Hold'}: {cue.focus} ({Math.round(cue.start*100)}%–{Math.round(cue.end*100)}%) {cue.kind==='highlight'?cue.color:''}
                        </span>)}
                      </div>}
                      {!!scene.pendingAssets?.length && <div className="mt-4 grid gap-3 border-t border-white/10 pt-4">
                        {scene.pendingAssets.map(slot=><PendingAssetDropZone key={slot.id} slot={slot} sceneLabel={'Scene '+(index+1)}
                          disabled={busy} onUpload={file=>uploadPendingVariation(scene.id,slot.id,file)}/>)}
                      </div>}
                    </article>;
                  })}
                </div>
              </section>

            <details className="liquid-glass-panel p-5 sm:p-7">
              <summary className="cursor-pointer text-base font-semibold text-violet-200">Voice Engine & Music / SFX Settings</summary>
              <div className="mt-4 space-y-4"><section className="liquid-glass-panel p-5 sm:p-7">
              <p className="text-xs font-semibold uppercase tracking-widest text-violet-300">Step 04 · Production Audio</p>
              <h1 className="mt-2 text-3xl font-bold">Voiceover Studio</h1>
              <p className="mt-2 text-sm text-slate-400">Configure your narrator, audition a sample, then produce scene audio sequentially.</p>
              <label className="mt-5 block text-sm">Voice Engine
                <select aria-label="Voice Engine Selector" value={voiceEngine} onChange={e=>setVoiceEngine(e.target.value as VoiceEngine)} className="studio-step-input mt-2 w-full p-3">
                  <option value="kokoro">Kokoro 82M (Local CPU / Zero Cost)</option>
                  <option value="gemini">Gemini 3.8 Flash TTS (Cloud Expressive)</option>
                  <option value="edge">Edge-TTS (Online Fallback)</option>
                </select>
              </label>
              {voiceEngine==='kokoro' && <label className="mt-4 block text-sm">Kokoro Voice
                <select aria-label="Kokoro Voice" value={kokoroVoice} onChange={e=>setKokoroVoice(e.target.value as KokoroVoice)} className="studio-step-input mt-2 w-full p-3">
                  <option value="af_heart">af_heart · Conversational female</option><option value="am_adam">am_adam · Grounded male</option>
                  <option value="am_michael">am_michael · Documentary male</option><option value="bf_emma">bf_emma · British female</option>
                </select>
                <span className="mt-2 block text-xs text-slate-400">Runs locally on CPU via ONNX; free after the initial model download, with no API keys or cloud quotas.</span>
              </label>}
              {voiceEngine==='gemini' && <div className="mt-4 grid gap-4 sm:grid-cols-2">
                <label className="text-sm">TTS Model
                  <select aria-label="Gemini TTS Model" value={geminiVoiceModel} onChange={e=>setGeminiVoiceModel(e.target.value)} className="studio-step-input mt-2 w-full p-3">
                    <option value="gemini-3.8-flash-tts">Gemini 3.8 Flash TTS</option><option value="gemini-3.8-flash-lite-tts">Gemini 3.8 Flash-Lite TTS</option>
                  </select>
                </label>
                <label className="text-sm">Actor
                  <select aria-label="Gemini Voice Actor" value={geminiVoiceName} onChange={e=>setGeminiVoiceName(e.target.value)} className="studio-step-input mt-2 w-full p-3">
                    {['Kore','Puck','Charon','Zephyr','Fenrir'].map(v=><option value={v} key={v}>{v}</option>)}
                  </select>
                </label>
                <label className="text-sm sm:col-span-2">Expressive delivery
                  <textarea aria-label="Expressive voice delivery" value={geminiVoiceStyle} maxLength={400} rows={3} onChange={e=>setGeminiVoiceStyle(e.target.value)}
                    className="studio-step-input mt-2 w-full p-3"/>
                </label>
              </div>}
              {voiceEngine==='edge' && <label className="mt-4 block text-sm">Edge narrator
                <select aria-label="Edge narrator" value={voice} onChange={e=>setVoice(e.target.value)} className="studio-step-input mt-2 w-full p-3">
                  {VOICES.map(([id,name])=><option key={id} value={id}>{name}</option>)}
                </select>
              </label>}
              <label className="mt-5 block text-sm">Audition sentence
                <textarea aria-label="Voice audition sentence" value={voiceTestText} maxLength={400} rows={2} onChange={e=>setVoiceTestText(e.target.value)}
                  placeholder={scenes[0]?.narration?.slice(0,160)||'Hello, this is a short narration sample.'} className="studio-step-input mt-2 w-full p-3"/>
              </label>
              <div className="mt-5 flex flex-wrap gap-3">
                
                <button disabled={busy} onClick={()=>void (voiceEngine==='gemini'?auditionGeminiVoice():voiceEngine==='edge'?testVoice():auditionKokoroVoice())}
                  className="rounded-xl border border-white/20 px-5 py-3 text-sm disabled:opacity-40">Test Selected Voice</button>
              </div>
              {audioProgress && <p role="status" className="mt-3 text-sm text-indigo-200">{audioProgress}</p>}
              {((voiceEngine==='gemini'&&geminiVoiceSampleUrl)||(voiceEngine!=='gemini'&&voiceSampleUrl)) &&
                <audio controls aria-label="Selected voice audition" className="mt-4 w-full max-w-lg" src={voiceEngine==='gemini'?geminiVoiceSampleUrl:voiceSampleUrl}/>}
            </section>
            <section className="liquid-glass-panel p-5 sm:p-7">
              <h2 className="text-xl font-semibold">Soundtrack & Audio Ambiance</h2>
              <div className="mt-5 grid gap-5 lg:grid-cols-2">
                <div className="liquid-glass-card p-4">
                  <h3 className="font-semibold text-indigo-100">Background Music</h3>
                  <input aria-label="Upload BGM" type="file" disabled={busy} accept="audio/mpeg,audio/wav,audio/ogg,audio/mp4"
                    onChange={e=>{void addSounds(e.target.files,'bgm');e.currentTarget.value='';}} className="mt-4 block w-full text-xs"/>
                  {bgmUrl && <audio controls src={bgmUrl} aria-label="BGM preview" onLoadedMetadata={e=>setBgmDuration(e.currentTarget.duration||0)} className="mt-4 w-full"/>}
                  <label className="mt-4 block text-xs text-slate-300">Music Level · {Math.round(bgmVolume*100)}%
                    <input type="range" min="0" max="0.6" step="0.01" value={bgmVolume} onChange={e=>setBgmVolume(Number(e.target.value))} className="mt-2 w-full"/>
                  </label>
                  <label className="mt-3 block text-xs text-slate-300">Trim Start · {bgmStartTime.toFixed(1)}s
                    <input aria-label="BGM trim start" type="range" min="0" max={Math.max(1,bgmDuration)} step="0.1" value={bgmStartTime}
                      onChange={e=>{const n=Number(e.target.value);setBgmStartTime(n);if(bgmEndTime!==null&&bgmEndTime<=n)setBgmEndTime(null);}} className="mt-2 w-full"/>
                  </label>
                  <label className="mt-3 block text-xs text-slate-300">Trim End · {bgmEndTime===null?'End of track':bgmEndTime.toFixed(1)+'s'}
                    <input aria-label="BGM trim end" type="range" min="0" max={Math.max(1,bgmDuration)} step="0.1"
                      value={bgmEndTime??Math.max(1,bgmDuration)} onChange={e=>setBgmEndTime(Math.max(bgmStartTime+0.1,Number(e.target.value)))} className="mt-2 w-full"/>
                  </label>
                  <button onClick={()=>{setBgmStartTime(0);setBgmEndTime(null);}} className="mt-3 text-xs text-indigo-200 underline">Reset BGM Trim</button>
                </div>
                <div className="liquid-glass-card p-4">
                  <h3 className="font-semibold text-indigo-100">Sound Effect Library</h3>
                  <input aria-label="Upload SFX" type="file" multiple disabled={busy} accept="audio/mpeg,audio/wav,audio/ogg,audio/mp4"
                    onChange={e=>{void addSounds(e.target.files,'sfx');e.currentTarget.value='';}} className="mt-4 block w-full text-xs"/>
                  <p className="mt-4 text-xs text-slate-300">{scenes.filter(scene=>scene.sfx&&sfxLibrary.some(sound=>soundKey(sound.name)===soundKey(scene.sfx))).length} of {scenes.filter(scene=>scene.sfx).length} scenes with SFX cues matched to audio files</p>
                  <p className="mt-2 text-xs text-slate-400">{sfxLibrary.length} sounds imported. Name files after the cue, such as whoosh.mp3.</p>
                </div>
              </div>
            </section>
            </div>
            </details>
            <details className="liquid-glass-panel p-5 sm:p-7">
              <summary className="cursor-pointer text-base font-semibold text-cyan-200">Import or Auto-Generate Director JSON (Advanced)</summary>
              <div className="mt-4 space-y-4"><section className="liquid-glass-panel p-5 sm:p-7" aria-labelledby="manual-direction-heading">
              <p className="text-xs font-semibold uppercase tracking-widest text-cyan-300">Path 1 · Manual External AI</p>
              <h2 id="manual-direction-heading" className="mt-2 text-xl font-semibold text-white">Pro Direction · ChatGPT / Gemini Web</h2>
              <p className="mt-2 text-sm text-slate-400">Copy the structured prompt, generate JSON externally, and apply or inspect it.</p>
              <div className="mt-5 flex flex-wrap gap-3">
                <CopyPromptButton value={proPrompt} label="Copy Pro Direction Prompt" disabled={!script.trim()} onError={setError}/>
                <a href="https://chatgpt.com/" target="_blank" rel="noopener noreferrer" className="rounded-xl border border-white/20 px-4 py-2.5 text-sm">Open ChatGPT ↗</a>
                <a href="https://gemini.google.com/app" target="_blank" rel="noopener noreferrer" className="rounded-xl border border-white/20 px-4 py-2.5 text-sm">Open Gemini ↗</a>
              </div>
              <details className="mt-4 rounded-xl border border-white/10 bg-white/[0.03] p-4 text-sm">
                <summary className="cursor-pointer text-indigo-200">Preview complete Pro Direction prompt</summary>
                <textarea readOnly value={proPrompt} aria-label="Pro Direction prompt preview" rows={12} className="mt-3 w-full rounded-xl border border-white/15 bg-black/20 p-3 font-mono text-xs text-slate-200"/>
              </details>
              <label htmlFor="studio-director-json" className="mt-5 block text-sm font-semibold text-slate-200">Direction JSON</label>
              <textarea id="studio-director-json" value={directorJson} onChange={e=>{setDirectorJson(e.target.value);setDirectionReport(null);setDirectionWarning('');setLockedDirection(false);}}
                rows={8} placeholder='Paste {"title":"...","scenes":[...]}' className="studio-step-input mt-2 w-full p-4 font-mono text-xs"/>
              <div className="mt-4 flex flex-wrap gap-3">
                <button type="button" disabled={!directorJson.trim()||busy} onClick={importDirectorPlan} className="liquid-btn-primary px-5 py-3 text-sm">Apply Pasted Direction JSON</button>
                <button type="button" disabled={!directorJson.trim()||!assets.length||busy} onClick={()=>void runDirectionEngine('reviewer')}
                  className="rounded-xl border border-cyan-400/30 px-5 py-3 text-sm font-semibold text-cyan-200 disabled:opacity-40">Review Pasted JSON with Vision AI</button>
              </div>
            </section>
            <section className="liquid-glass-panel p-5 sm:p-7" aria-labelledby="api-direction-heading">
              <p className="text-xs font-semibold uppercase tracking-widest text-violet-300">Path 2 · Automated Gemini API</p>
              <h2 id="api-direction-heading" className="mt-2 text-xl font-semibold text-white">Automatic Direction Generator</h2>
              <p className="mt-2 text-sm text-slate-400">Generate from the source script and uploaded asset contact sheets. Nothing applies without approval.</p>
              <div className="mt-5 grid gap-4 sm:grid-cols-2">
                <label className="text-sm text-slate-200">Visual Style
                  <select aria-label="Direction visual style" value={normalizeVisualStyle(visualStyle)} onChange={e=>setVisualStyle(e.target.value as VisualStyleId)} className="studio-step-input mt-2 w-full p-3">
                    {VISUAL_STYLE_OPTIONS.map(o=><option value={o.id} key={o.id}>{o.label}</option>)}
                  </select>
                </label>
                <label className="text-sm text-slate-200">Batch Size
                  <select aria-label="Direction batch size" value={batchSize==='all'?'all':[10,20,25,30,40].includes(batchSize)?String(batchSize):'custom'}
                    onChange={e=>setBatchSize(e.target.value==='custom'?normalizeBatchSize(customBatchInput):normalizeBatchSize(e.target.value))} className="studio-step-input mt-2 w-full p-3">
                    {[10,20,25,30,40].map(n=><option value={n} key={n}>{n} visuals</option>)}<option value="all">All visuals</option><option value="custom">Custom number</option>
                  </select>
                </label>
              </div>
              {typeof batchSize==='number' && ![10,20,25,30,40].includes(batchSize) && <label className="mt-3 block text-xs text-slate-200">Custom batch count
                <input aria-label="Direction custom batch count" value={customBatchInput} type="number" min="1" max="1000"
                  onChange={e=>{setCustomBatchInput(e.target.value);if(Number(e.target.value)>=1&&Number(e.target.value)<=1000&&Number.isInteger(Number(e.target.value)))setBatchSize(Number(e.target.value));}}
                  className="studio-step-input mt-1 block w-36 p-2"/>
              </label>}
              <button type="button" disabled={!script.trim()||busy} onClick={()=>void runDirectionEngine('generator')}
                className="liquid-btn-primary mt-5 px-5 py-3 text-sm">Auto-Generate Direction from Script & Assets (API)</button>
              {directionWarning && <p role="alert" className="mt-4 rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-sm text-amber-200">{directionWarning}</p>}
            {directionReport && <div className="mb-5 rounded-xl border border-emerald-500/25 bg-emerald-500/5 p-4">
              <h3 className="font-semibold text-emerald-200">Direction Review & Approval · {directionReport.mode}</h3>
              <p className="mt-1 text-xs text-slate-300">
                {directionReport.plan.scenes.length} planned scene(s); {directionReport.matches.length} image matches;
                {' '}{directionReport.direction.cues.length} visual actions;
                {' '}{directionReport.direction.needs.length} proposed missing/variation slots.
                Nothing is applied until you approve.
              </p>
              {directionReport.findings.length > 0 && <div className="mt-3 max-h-52 space-y-2 overflow-y-auto">
                {directionReport.findings.map((finding,i) => <p key={i} className="text-xs text-slate-200">
                  <strong>{finding.severity.toUpperCase()} · Scene {finding.sceneIndex+1}:</strong> {finding.message}
                </p>)}
              </div>}
              {directionReport.transitionFixes?.length ? <p className="mt-3 text-xs text-amber-200">
                Proposed continuity corrections: {directionReport.transitionFixes.map(f =>
                  'Scene ' + (f.sceneIndex+1) + ' → transition none (' + f.reason + ')').join(' · ')}
              </p> : null}
              <details className="mt-3 text-xs text-slate-300">
                <summary className="cursor-pointer">Preview parsed scenes before applying</summary>
                <div className="mt-2 max-h-56 space-y-2 overflow-auto">
                  {directionReport.plan.scenes.map((scene,i) => <div key={i} className="rounded-lg border border-white/10 p-2">
                    <strong>{i+1}. {scene.title} · Image #{scene.visualIndex ?? 'missing'}</strong>
                    <p>{scene.narration}</p>
                    <p className="text-slate-400">{scene.visualPrompt}</p>
                  </div>)}
                </div>
              </details>
              <button onClick={applyDirectionImprovements} disabled={busy}
                className="mt-4 rounded-lg bg-emerald-700 px-5 py-2.5 text-sm font-semibold text-white disabled:opacity-40">
                Approve & Apply AI Direction
              </button>
              <p className="mt-2 text-xs text-slate-400">Apply reviewed suggestions to the storyboard.
                Missing images become persistent dashed slots. Continuity cuts are recommendations until narration is realigned.</p>
            </div>}


              
            </section>
            </div>
            </details>
            <details className="liquid-glass-panel p-5 sm:p-7">
              <summary className="cursor-pointer text-base font-semibold text-indigo-200">Advanced Subtitle Studio & Zero-Shift Sandbox</summary>
              <div className="mt-4"><section className="liquid-glass-panel min-w-0 p-5 sm:p-6" aria-label="Channel Subtitle Studio">
                <h2 className="text-xl font-semibold text-white">Channel Subtitle Studio</h2>
                <p className="mt-2 text-xs text-slate-400">Style changes affect captions only; audio timestamps remain untouched.</p>
                <label className="mt-5 block text-xs text-slate-300" htmlFor="studio-caption-preset">Subtitle Style
                  <select id="studio-caption-preset" aria-label="Subtitle Style Selector" value={subtitleSettings.preset}
                    onChange={e=>{setSubtitleSettings(previous=>normalizeChannelSubtitles({...previous,preset:e.target.value,
                      accentColor:e.target.value==='impact'&&previous.accentColor.toLowerCase()==='#a5b4fc'?'#ffe95b':previous.accentColor
                    }));setApproved(false);setLastExport(null);}} className="studio-step-input mt-2 w-full p-3 text-sm">
                    {CHANNEL_SUBTITLE_PRESETS.map(preset=><option key={preset.id} value={preset.id}>{preset.label}</option>)}
                  </select>
                </label>
                <div className="mt-5 grid gap-4 sm:grid-cols-2 xl:grid-cols-1">
                  <label className="flex items-center justify-between gap-3 text-xs text-slate-300">Active Word Color
                    <input aria-label="Active Word Color" type="color" value={subtitleSettings.accentColor} onChange={e=>{setSubtitleSettings(v=>({...v,accentColor:e.target.value}));setApproved(false);setLastExport(null);}} className="h-10 w-12 rounded border border-white/10 bg-transparent"/>
                  </label>
                  <label className="flex items-center justify-between gap-3 text-xs text-slate-300">Base Text Color
                    <input aria-label="Base Text Color" type="color" value={subtitleSettings.baseColor} onChange={e=>{setSubtitleSettings(v=>({...v,baseColor:e.target.value}));setApproved(false);setLastExport(null);}} className="h-10 w-12 rounded border border-white/10 bg-transparent"/>
                  </label>
                  <label className="text-xs text-slate-300">Font Size · {subtitleSettings.fontSize.toFixed(1)}% of video height
                    <input aria-label="Subtitle Font Size" type="range" min="1.5" max="12" step="0.1" value={subtitleSettings.fontSize} onChange={e=>{setSubtitleSettings(v=>({...v,fontSize:Number(e.target.value)}));setApproved(false);setLastExport(null);}} className="mt-2 w-full"/>
                  </label>
                  <label className="text-xs text-slate-300">Background/Box Opacity · {Math.round(subtitleSettings.boxOpacity*100)}%
                    <input aria-label="Subtitle Box Opacity" type="range" min="0" max="1" step="0.05" value={subtitleSettings.boxOpacity} onChange={e=>{setSubtitleSettings(v=>({...v,boxOpacity:Number(e.target.value)}));setApproved(false);setLastExport(null);}} className="mt-2 w-full"/>
                  </label>
                </div>
                <button type="button" onClick={()=>{
                  try{saveChannelSubtitleDefault(window.localStorage,subtitleSettings);setStatus('Subtitle brand saved as channel default and stored in this project.');}
                  catch{setError('Unable to save channel default in localStorage.');}
                }} className="mt-5 rounded-xl border border-violet-400/40 px-4 py-3 text-sm font-semibold text-violet-200">Save as Channel Default</button>
                <div className="mt-6">
                  <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-sm font-semibold text-white">Zero-Shift Caption Sandbox</h3>
                    <span className="text-[11px] text-emerald-200">Real render rules</span>
                  </div>
                  <div className="overflow-hidden rounded-2xl border border-white/10 bg-[#101827]">
                    <Player component={TimeBasedSubtitle} inputProps={{
                      totalDuration:3,
                      subtitles:applyChannelSubtitleSettings([{
                        id:'caption-sandbox',text:'Every word tells a story',startTime:0,endTime:3,
                        position:'bottom',align:'center',fontSize:subtitleSettings.fontSize,color:subtitleSettings.baseColor,
                        wordTimings:[{word:'Every',startMs:0,endMs:650},{word:'word',startMs:650,endMs:1200},
                          {word:'tells',startMs:1200,endMs:1820},{word:'a',startMs:1820,endMs:2100},
                          {word:'story',startMs:2100,endMs:3000}]
                      }],subtitleSettings),
                    }} durationInFrames={90} fps={30} compositionWidth={640} compositionHeight={360}
                      autoPlay loop controls style={{width:'100%',aspectRatio:'16 / 9'}}/>
                  </div>
                  <p className="mt-3 text-xs text-slate-500">Visible words animate above invisible bold-width reservation layers. Changing presets does not rewrite narration or timings.</p>
                </div>
              </section>
              </div>
            </details>
            <footer className="flex flex-wrap items-center justify-between gap-4">
              <p className="text-sm text-slate-300">{scenes.length} storyboard beats · {seconds.toFixed(1)}s · {unmatched} visuals missing · {unvoiced} voices missing · {missingSfx} unmatched SFX cues</p>
              <button type="button" disabled={busy||!scenes.length} onClick={()=>setActiveTab(4)} className="liquid-btn-primary px-6 py-3 text-sm">Continue to Preview & Export →</button>
            </footer>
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
