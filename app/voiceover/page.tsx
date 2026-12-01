'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import {
  parseVoiceoverScript,
  type VoiceoverScriptSegment,
} from '@/lib/studio/voiceover-script';
import {
  planVoiceoverChunks,
  type VoiceoverCharacterProfile,
} from '@/lib/studio/voiceover-chunk-planner';
import {
  GEMINI_PREBUILT_VOICES,
  type GeminiPrebuiltVoice,
  type GeminiVoiceModel,
} from '@/lib/studio/gemini-voice-constants';
import type { VoiceoverHistoryRecord } from '@/lib/studio/voiceover-history-types';
import VoiceoverAudioPlayer from '@/components/voiceover/VoiceoverAudioPlayer';
import VoiceoverWorkspaceNav from '@/components/voiceover/VoiceoverWorkspaceNav';
import { createClientId } from '@/lib/utils/client-id';

type GeminiModel = GeminiVoiceModel;
type GeminiVoice = GeminiPrebuiltVoice;

interface VoiceProfile {
  id: string;
  name: string;
  model: GeminiModel;
  voice: GeminiVoice;
  style: string;
}

type ProfileEditorMode = 'view' | 'edit' | 'new';

type VoiceoverProgressPhase =
  | 'preparing'
  | 'waiting'
  | 'generating'
  | 'assembling'
  | 'saving'
  | 'completed'
  | 'failed';

interface VoiceoverProgress {
  status: VoiceoverProgressPhase;
  completedChunks: number;
  chunkCount: number;
  currentChunkIndex: number;
  message: string;
}

const PROGRESS_PHASE_LABELS: Record<VoiceoverProgressPhase, string> = {
  preparing: 'Preparing requests',
  waiting: 'Waiting for Gemini',
  generating: 'Generating audio',
  assembling: 'Assembling WAV',
  saving: 'Saving to History',
  completed: 'Complete',
  failed: 'Paused',
};

const STORAGE_KEY = 'abekyo.voiceover.profiles.v1';
const DEFAULT_NARRATOR: VoiceProfile = {
  id: 'narrator',
  name: 'Narrator',
  model: 'gemini-3.8-flash-tts',
  voice: 'Charon',
  style: 'Deep, warm, grounded, contemplative, slightly melancholic male narrator. Intimate and honest, never an announcer. Speak slowly at 0.85–0.90x with deliberate phrasing, soft breaths before weighty lines, gentle downward clause endings. Close-mic, dry studio sound, no echo.',
};
const SAMPLE_SCRIPT = `Somewhere along the way, we stopped asking what we actually wanted.

[STYLE: more intimate, restrained]
*Not because we found the answer...* <sigh>

We just got comfortable with the noise.

---

And silence started feeling unfamiliar.

[SFX: distant room tone]`;

const VOICES = GEMINI_PREBUILT_VOICES;
const VOICE_DESCRIPTIONS: Record<GeminiVoice, string> = {
  Zephyr: 'Bright', Puck: 'Upbeat', Charon: 'Informative', Kore: 'Firm',
  Fenrir: 'Excitable', Leda: 'Youthful', Orus: 'Firm', Aoede: 'Breezy',
  Callirrhoe: 'Easy-going', Autonoe: 'Bright', Enceladus: 'Breathy',
  Iapetus: 'Clear', Umbriel: 'Easy-going', Algieba: 'Smooth',
  Despina: 'Smooth', Erinome: 'Clear', Algenib: 'Gravelly',
  Rasalgethi: 'Informative', Laomedeia: 'Upbeat', Achernar: 'Soft',
  Alnilam: 'Firm', Schedar: 'Even', Gacrux: 'Mature',
  Pulcherrima: 'Forward', Achird: 'Friendly', Zubenelgenubi: 'Casual',
  Vindemiatrix: 'Gentle', Sadachbia: 'Lively', Sadaltager: 'Knowledgeable',
  Sulafat: 'Warm',
};

function readProfiles(): VoiceProfile[] {
  try {
    const parsed: unknown = JSON.parse(window.localStorage.getItem(STORAGE_KEY) || 'null');
    if (!Array.isArray(parsed)) return [DEFAULT_NARRATOR];
    const valid = parsed.filter((item): item is VoiceProfile =>
      !!item && typeof item === 'object' &&
      typeof item.id === 'string' && typeof item.name === 'string' &&
      (item.model === 'gemini-3.8-flash-tts' || item.model === 'gemini-3.8-flash-lite-tts') &&
      VOICES.includes(item.voice) && typeof item.style === 'string',
    ).slice(0, 30);
    if (!valid.length) return [DEFAULT_NARRATOR];

    const hasNarrator = valid.some(profile => profile.name.trim().toLocaleLowerCase() === 'narrator');
    if (hasNarrator) return valid;

    // Migrate the former built-in Joe profile without losing its chosen
    // Gemini voice or permanent instructions.
    const legacyDefault = valid.findIndex(profile =>
      profile.id === 'joe' && profile.name.trim().toLocaleLowerCase() === 'joe',
    );
    if (legacyDefault >= 0) {
      return valid.map((profile, index) => index === legacyDefault
        ? { ...profile, id: 'narrator', name: 'Narrator' }
        : profile,
      );
    }

    // Keep existing characters and add the intended default when there is room.
    return valid.length < 30 ? [DEFAULT_NARRATOR, ...valid] : valid;
  } catch {
    return [DEFAULT_NARRATOR];
  }
}

function eventLabel(segment: VoiceoverScriptSegment): string {
  if (segment.kind === 'speech') return segment.delivery === 'soft' ? 'Speech · softer register' : 'Speech';
  if (segment.kind === 'pause') return segment.pauseType === 'silence' ? 'Silence' : 'Breath pause';
  return segment.directive === 'unknown' ? 'Direction' : segment.directive.toUpperCase();
}

function eventClass(segment: VoiceoverScriptSegment): string {
  if (segment.kind === 'speech') return 'border-white/10 bg-white/[0.035]';
  if (segment.kind === 'pause') return 'border-amber-400/20 bg-amber-400/[0.06]';
  if (segment.directive === 'sfx' || segment.directive === 'music') return 'border-sky-400/20 bg-sky-400/[0.06]';
  return 'border-violet-400/20 bg-violet-400/[0.06]';
}

export default function VoiceoverPage() {
  const [script, setScript] = useState(SAMPLE_SCRIPT);
  const [profiles, setProfiles] = useState<VoiceProfile[]>([DEFAULT_NARRATOR]);
  const [profilesLoaded, setProfilesLoaded] = useState(false);
  const [profileLoadError, setProfileLoadError] = useState('');
  const [activeProfileId, setActiveProfileId] = useState('narrator');
  const [profileName, setProfileName] = useState(DEFAULT_NARRATOR.name);
  const [model, setModel] = useState<GeminiModel>(DEFAULT_NARRATOR.model);
  const [voice, setVoice] = useState<GeminiVoice>(DEFAULT_NARRATOR.voice);
  const [style, setStyle] = useState(DEFAULT_NARRATOR.style);
  const [previewText, setPreviewText] = useState('The truth is, some things only become clear when everything gets quiet.');
  const [sampleUrl, setSampleUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const [profileMode, setProfileMode] = useState<ProfileEditorMode>('view');
  const [productionBusy, setProductionBusy] = useState(false);
  const [productionProgress, setProductionProgress] = useState<VoiceoverProgress | null>(null);
  const [productionUrl, setProductionUrl] = useState('');
  const [productionDuration, setProductionDuration] = useState<number | null>(null);
  const [productionStatus, setProductionStatus] = useState('');
  const [productionError, setProductionError] = useState('');
  const [productionJobId, setProductionJobId] = useState<string | null>(null);
  const [productionHistoryId, setProductionHistoryId] = useState<string | null>(null);
  const [productionHistorySaved, setProductionHistorySaved] = useState<boolean | null>(null);
  const savedProfilesRef = useRef<VoiceProfile[]>([DEFAULT_NARRATOR]);
  const historyLoadStartedRef = useRef(false);
  const generationInFlightRef = useRef(false);

  useEffect(() => {
    try {
      const loaded = readProfiles();
      // Persist first-load defaults and one-time migrations so Instructions
      // always sees the same live character library as the generator.
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(loaded));
      // Hydrate the profile editor from localStorage after client mount.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setProfiles(loaded);
      savedProfilesRef.current = loaded;
      const defaultProfile = loaded.find(profile =>
        profile.id === 'narrator' || profile.name.trim().toLocaleLowerCase() === 'narrator',
      ) || loaded[0];
      setActiveProfileId(defaultProfile.id);
      setProfileName(defaultProfile.name);
      setModel(defaultProfile.model);
      setVoice(defaultProfile.voice);
      setStyle(defaultProfile.style);
      setProfileLoadError('');
    } catch (loadError) {
      // Keep a usable built-in voice if browser storage is unexpectedly unavailable.
      savedProfilesRef.current = [DEFAULT_NARRATOR];
      setProfiles([DEFAULT_NARRATOR]);
      setActiveProfileId(DEFAULT_NARRATOR.id);
      setProfileName(DEFAULT_NARRATOR.name);
      setModel(DEFAULT_NARRATOR.model);
      setVoice(DEFAULT_NARRATOR.voice);
      setStyle(DEFAULT_NARRATOR.style);
      setProfileLoadError(
        loadError instanceof Error
          ? 'Saved characters could not be restored: ' + loadError.message
          : 'Saved characters could not be restored. The built-in Joe profile is available instead.',
      );
    } finally {
      setProfilesLoaded(true);
    }
  }, []);

  const parsed = useMemo(() => {
    try {
      return { result: parseVoiceoverScript(script), error: '' };
    } catch (err) {
      return { result: null, error: err instanceof Error ? err.message : 'Could not parse this script.' };
    }
  }, [script]);

  const selectedProfileName = profiles.find(profile => profile.id === activeProfileId)?.name || '';
  const profilesForPlanning = useMemo<VoiceoverCharacterProfile[]>(
    () => profiles.map(profile => ({
      id: profile.id,
      name: profile.name,
      model: profile.model,
      voice: profile.voice,
      style: profile.style,
    })),
    [profiles],
  );
  const requestPlanState = useMemo(() => {
    if (!parsed.result || !profilesLoaded) return null;
    try {
      return {
        plan: planVoiceoverChunks(parsed.result, profilesForPlanning, selectedProfileName),
        error: '',
      };
    } catch (err) {
      return {
        plan: null,
        error: err instanceof Error ? err.message : 'Could not optimize the voiceover chunks.',
      };
    }
  }, [parsed.result, profilesForPlanning, selectedProfileName, profilesLoaded]);
  const chunkPlan = requestPlanState?.plan ?? null;
  const characterValidationMessage = requestPlanState?.error ?? '';

  useEffect(() => {
    if (!profilesLoaded || historyLoadStartedRef.current) return;
    const generationId = new URLSearchParams(window.location.search).get('generation');
    if (!generationId) return;
    historyLoadStartedRef.current = true;
    fetch('/api/voiceover/history?id=' + encodeURIComponent(generationId), { cache: 'no-store' })
      .then(async response => {
        const payload = await response.json().catch(() => ({}));
        if (!response.ok || !payload.record) {
          throw new Error(typeof payload.error === 'string' ? payload.error : 'Could not open this saved generation.');
        }
        return payload.record as VoiceoverHistoryRecord;
      })
      .then(record => {
        const snapshots: VoiceProfile[] = record.voiceProfiles.map((profile, index) => ({
          id: profile.id || 'history-' + index + '-' + profile.name.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
          name: profile.name,
          model: profile.model,
          voice: profile.voice,
          style: profile.style,
        }));
        const availableProfiles = snapshots.length ? snapshots : savedProfilesRef.current;
        const selected = availableProfiles.find(profile =>
          profile.name.trim().toLowerCase() === record.selectedProfileName.trim().toLowerCase(),
        ) || availableProfiles[0];
        setScript(record.script);
        setProfiles(availableProfiles);
        setActiveProfileId(selected.id);
        setProfileName(selected.name);
        setModel(selected.model);
        setVoice(selected.voice);
        setStyle(selected.style);
        setProductionUrl(record.outputUrl);
        setProductionDuration(record.durationSeconds);
        setProductionHistoryId(record.id);
        setProductionHistorySaved(true);
        setProductionJobId(null);
        setProductionError('');
        setProductionStatus('Opened saved generation from ' + new Date(record.createdAt).toLocaleString() + '. Its original WAV and script are preserved.');
      })
      .catch(error => {
        setProductionError(error instanceof Error ? error.message : 'Could not open this saved generation.');
        setProductionStatus('');
      });
  }, [profilesLoaded]);

  useEffect(() => {
    if (!productionBusy || !productionJobId) return;

    const controller = new AbortController();
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const pollProgress = async () => {
      try {
        const response = await fetch(
          '/api/voiceover/production?jobId=' + encodeURIComponent(productionJobId),
          { cache: 'no-store', signal: controller.signal },
        );
        if (response.ok) {
          const payload = await response.json().catch(() => ({}));
          const validPhases: VoiceoverProgressPhase[] = [
            'preparing', 'waiting', 'generating', 'assembling', 'saving', 'completed', 'failed',
          ];
          if (validPhases.includes(payload.status) &&
              Number.isFinite(payload.completedChunks) &&
              Number.isFinite(payload.chunkCount)) {
            setProductionProgress({
              status: payload.status,
              completedChunks: Math.max(0, Number(payload.completedChunks)),
              chunkCount: Math.max(0, Number(payload.chunkCount)),
              currentChunkIndex: Math.max(0, Number(payload.currentChunkIndex) || 0),
              message: typeof payload.message === 'string' ? payload.message : 'Generating voiceover…',
            });
          }
        }
      } catch (pollError) {
        if (!(pollError instanceof Error && pollError.name === 'AbortError')) {
          // Progress is supplementary; a missed poll must not interrupt synthesis.
        }
      }

      if (!stopped) timer = setTimeout(pollProgress, 850);
    };

    void pollProgress();
    return () => {
      stopped = true;
      controller.abort();
      if (timer) clearTimeout(timer);
    };
  }, [productionBusy, productionJobId]);

  const loadProfileIntoEditor = (profile: VoiceProfile) => {
    setActiveProfileId(profile.id);
    setProductionJobId(null);
    setProductionProgress(null);
    setProfileName(profile.name);
    setModel(profile.model);
    setVoice(profile.voice);
    setStyle(profile.style);
    setProductionStatus('');
    setProductionError('');
  };

  const saveProfile = () => {
    if (profileMode === 'view') return;
    const cleanName = profileName.trim();
    if (!cleanName || cleanName.length > 60) {
      setError('Give this character a name between 1 and 60 characters.');
      return;
    }
    if (profileMode === 'new' && profiles.length >= 30) {
      setError('You can save up to 30 character profiles.');
      return;
    }
    const nextProfile: VoiceProfile = {
      id: profileMode === 'new' ? createClientId() : activeProfileId,
      name: cleanName,
      model,
      voice,
      style: style.trim(),
    };
    if (!nextProfile.id) {
      setError('Select a saved character before editing.');
      return;
    }
    const next = profileMode === 'new'
      ? [...profiles, nextProfile]
      : profiles.map(item => item.id === nextProfile.id ? nextProfile : item);
    const storedProfiles = savedProfilesRef.current;
    const storedIndex = storedProfiles.findIndex(item => item.id === nextProfile.id);
    const nextStored = storedIndex >= 0
      ? storedProfiles.map(item => item.id === nextProfile.id ? nextProfile : item)
      : [...storedProfiles, nextProfile];
    if (nextStored.length > 30) {
      setError('The saved character library is full. Remove a saved profile before adding another.');
      return;
    }
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(nextStored));
      savedProfilesRef.current = nextStored;
      setProfiles(next);
      setProductionJobId(null);
      setActiveProfileId(nextProfile.id);
      setProfileMode('view');
      setProductionError('');
      setError('');
      setStatus((profileMode === 'new' ? 'Created character: ' : 'Saved character: ') + cleanName);
    } catch {
      setError('Could not save the profile in browser storage.');
    }
  };

  const createProfile = () => {
    if (profileMode !== 'view' || profiles.length >= 30) return;
    setProfileName('New character');
    setModel('gemini-3.8-flash-tts');
    setVoice('Charon');
    setStyle('');
    setSampleUrl('');
    setProductionError('');
    setProductionProgress(null);
    setProfileMode('new');
    setStatus('New character draft. Save it to add it to your saved characters.');
    setError('');
  };

  const startEditingProfile = () => {
    if (profileMode !== 'view' || !profiles.some(item => item.id === activeProfileId)) return;
    setProfileMode('edit');
    setStatus('Editing character: ' + profileName);
    setError('');
  };

  const cancelProfileEdit = () => {
    const selected = profiles.find(profile => profile.id === activeProfileId);
    if (selected) loadProfileIntoEditor(selected);
    setProfileMode('view');
    setError('');
    setStatus('Changes discarded.');
  };

  const selectProfile = (id: string) => {
    if (profileMode !== 'view') return;
    const chosen = profiles.find(profile => profile.id === id);
    if (!chosen) return;
    loadProfileIntoEditor(chosen);
    setSampleUrl('');
    setStatus('Loaded character profile: ' + chosen.name);
    setError('');
  };

  const deleteSelectedProfile = () => {
    if (profileMode !== 'view') return;
    const selected = profiles.find(profile => profile.id === activeProfileId);
    if (!selected) return;
    if (!window.confirm('Delete the saved voice "' + selected.name + '"? This cannot be undone.')) return;

    const remaining = profiles.filter(profile => profile.id !== selected.id);
    try {
      const storedRemaining = savedProfilesRef.current.filter(profile => profile.id !== selected.id);
      const storedNext = storedRemaining.length ? storedRemaining : [DEFAULT_NARRATOR];
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(storedNext));
      savedProfilesRef.current = storedNext;
      setProfiles(storedNext);
      setSampleUrl('');
      setProductionError('');
      loadProfileIntoEditor(storedNext[0]);
      setStatus(remaining.length
        ? 'Deleted saved character: ' + selected.name
        : 'Deleted saved character: ' + selected.name + '. Restored the built-in default voice.');
      setError('');
    } catch {
      setError('Could not update the saved characters in browser storage.');
    }
  };

  const generateVoiceover = async () => {
    if (generationInFlightRef.current || productionBusy || busy || !profilesLoaded) return;
    if (parsed.error || !parsed.result) {
      setProductionError(parsed.error || 'Could not parse this script.');
      return;
    }
    if (!parsed.result.wordCount) {
      setProductionError('Add some spoken narration before generating a voiceover.');
      return;
    }
    if (characterValidationMessage) {
      setProductionError(characterValidationMessage);
      setProductionStatus('');
      return;
    }
    if (!chunkPlan) {
      setProductionError(characterValidationMessage || 'Abekyo could not create a valid ordered chunk plan.');
      return;
    }
    generationInFlightRef.current = true;
    const jobId = productionJobId || createClientId();
    setProductionJobId(jobId);
    setProductionBusy(true);
    setProductionError('');
    setProductionProgress({
      status: 'preparing',
      completedChunks: 0,
      chunkCount: chunkPlan.chunks.length,
      currentChunkIndex: 0,
      message: 'Preparing ' + chunkPlan.chunks.length + ' optimized Gemini request(s)…',
    });
    setProductionStatus('Abekyo optimized the script into ' + chunkPlan.chunks.length + ' ordered Gemini request(s). Preparing audio…');
    try {
      const response = await fetch('/api/voiceover/production', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          script, style, voice, model,
          voiceProfiles: profilesForPlanning,
          selectedProfileName,
          jobId,
        }),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok || typeof payload.url !== 'string' ||
          typeof payload.durationSeconds !== 'number') {
        if (typeof payload.resumeJobId === 'string') setProductionJobId(payload.resumeJobId);
        const completed = Number.isInteger(payload.completedChunks) ? Number(payload.completedChunks) : 0;
        const total = Number.isInteger(payload.chunkCount) ? Number(payload.chunkCount) : chunkPlan.chunks.length;
        setProductionProgress({
          status: 'failed',
          completedChunks: completed,
          chunkCount: total,
          currentChunkIndex: Math.min(total, completed + 1),
          message: completed > 0
            ? 'Paused after ' + completed + ' of ' + total + ' chunks. Retry to resume from the saved audio.'
            : 'Generation paused. Your script and saved characters are unchanged.',
        });
        if (completed > 0) {
          setProductionStatus(completed + ' of ' + total + ' audio chunks are saved. Retry generation to resume without regenerating those chunks.');
        }
        throw new Error(typeof payload.error === 'string'
          ? payload.error : 'Gemini could not generate this voiceover.');
      }
      setProductionProgress(null);
      setProductionUrl(payload.url);
      setProductionDuration(payload.durationSeconds);
      setProductionHistoryId(typeof payload.historyId === 'string' ? payload.historyId : null);
      setProductionHistorySaved(payload.historySaved === true);
      setProductionJobId(payload.historySaved === true ? null : jobId);
      const reused = Number(payload.chunksReused) || 0;
      setProductionStatus(
        'Voiceover assembled successfully from ' + payload.speechRequests +
        ' minimum ordered Gemini request(s).' +
        (reused ? ' Resumed using ' + reused + ' previously generated chunk(s).' : '') +
        ' One complete WAV was saved.' +
        (payload.historySaved === true ? ' Generation saved to History.' : ' History could not be saved; retry once to store this completed output.'),
      );
    } catch (err) {
      setProductionError(err instanceof Error ? err.message : 'Voiceover generation failed.');
      setProductionProgress(current => ({
        status: 'failed',
        completedChunks: current?.completedChunks ?? 0,
        chunkCount: current?.chunkCount ?? chunkPlan.chunks.length,
        currentChunkIndex: current?.currentChunkIndex ?? 0,
        message: current?.message || 'Generation paused. Retry to reuse any chunks already saved.',
      }));
      setProductionStatus(current => current.includes('audio chunks are saved')
        ? current
        : 'Generation stopped. The job ID is retained; retry to reuse any chunks already saved.');
    } finally {
      generationInFlightRef.current = false;
      setProductionBusy(false);
    }
  };

  const audition = async () => {
    if (busy || productionBusy) return;
    if (!previewText.trim() || previewText.trim().length > 500) {
      setError('Preview text must contain 1–500 characters.');
      return;
    }
    setBusy(true);
    setError('');
    setStatus('Generating a Gemini voice sample…');
    setSampleUrl('');
    try {
      const response = await fetch('/api/studio/voice-gemini', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ text: previewText.trim(), style: style.trim(), voice, model }),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok || typeof payload.url !== 'string') {
        throw new Error(typeof payload.error === 'string' ? payload.error : 'Gemini could not generate this sample.');
      }
      setSampleUrl(payload.url);
      setStatus('Voice sample generated. Listen before using this character.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Voice sample failed.');
      setStatus('');
    } finally {
      setBusy(false);
    }
  };

  const speechWords = parsed.result?.wordCount ?? 0;
  const segmentCount = parsed.result?.segments.length ?? 0;
  const profileEditable = profileMode !== 'view';
  const durationLabel = productionDuration === null ? '' :
    Math.floor(productionDuration / 60) + ':' + String(Math.floor(productionDuration % 60)).padStart(2, '0');

  return (
    <main className="studio-ui min-h-screen px-4 pb-20 text-slate-100 sm:px-6">
      <header className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-4 border-b border-white/10 py-5">
        <div className="flex items-center gap-3">
          <Link href="/" className="grid size-10 place-items-center rounded-xl border border-white/10 bg-white/[0.04] text-slate-300 hover:bg-white/10" aria-label="Back to Studio">←</Link>
          <div>
            <div className="text-base font-bold tracking-tight text-white">Abekyo <span className="text-violet-300">Voiceover</span></div>
            <div className="text-[11px] uppercase tracking-[0.14em] text-slate-500">Script · Character · Narration</div>
          </div>
        </div>
        <VoiceoverWorkspaceNav active="generator" />
      </header>

      <div className="mx-auto max-w-[1440px] pt-8">
        <div className="mb-8 max-w-3xl">
          <p className="mb-2 text-xs font-semibold uppercase tracking-[0.18em] text-violet-300">Narration workspace</p>
          <h1 className="text-3xl font-bold tracking-tight text-white sm:text-4xl">Give your script a voice.</h1>
          <p className="mt-3 text-sm leading-6 text-slate-400">
            Write narration naturally. [VOICE: Character Name] selects a saved voice profile; [STYLE: ...] adjusts delivery. Inline tags such as &lt;gasp&gt; or &lt;sigh&gt; cue brief vocal events. Other square-bracket notes stay out of the transcript.
          </p>
        </div>

        {!profilesLoaded && (
          <div role="status" aria-live="polite" className="mb-5 rounded-xl border border-violet-400/20 bg-violet-400/[0.06] p-4 text-sm text-violet-100">
            <p className="font-semibold">Restoring saved characters and enabling controls…</p>
            <p className="mt-1 text-xs leading-5 text-slate-400">
              The voice controls remain disabled until the browser finishes loading its saved profiles. If this message stays after the page appears fully loaded, refresh once and check the browser Console (F12) and the Next.js terminal for a client-side error.
            </p>
            <noscript><p className="mt-2 text-xs text-rose-200">JavaScript must be enabled to use the voiceover editor.</p></noscript>
          </div>
        )}
        {profileLoadError && (
          <div role="alert" className="mb-5 rounded-xl border border-amber-400/20 bg-amber-400/[0.06] p-4 text-xs leading-5 text-amber-100">
            {profileLoadError}
          </div>
        )}

        <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1.35fr)_minmax(360px,0.85fr)]">
          <section className="liquid-glass-panel min-w-0 p-4 sm:p-6">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-lg font-semibold text-white">01 · Script</h2>
                <p className="mt-1 text-xs text-slate-500">Consecutive lines from the same character and delivery style are grouped into one dialogue turn. Real speaker or style changes stay distinct; Abekyo then minimizes Gemini requests with at most two character voices per request.</p>
              </div>
              <button type="button" onClick={() => {
                setScript(SAMPLE_SCRIPT);
                setProductionStatus('');
                setProductionError('');
                setProductionProgress(null);
                setProductionJobId(null);
              }}
                disabled={productionBusy}
                className="rounded-lg border border-white/10 px-3 py-2 text-xs text-slate-300 hover:bg-white/[0.06] disabled:cursor-not-allowed disabled:opacity-40">
                Load example
              </button>
            </div>
            <textarea
              aria-label="Voiceover script"
              value={script}
              onChange={event => {
                setScript(event.target.value);
                setProductionStatus('');
                setProductionError('');
                setProductionProgress(null);
                setProductionJobId(null);
              }}
              disabled={productionBusy}
              spellCheck
              className="studio-step-input min-h-[330px] w-full resize-y px-4 py-4 font-mono text-[13px] leading-7 text-slate-200 disabled:cursor-not-allowed disabled:opacity-70"
              placeholder={'Write your narration here…\n\n[VOICE: Narrator]\n[STYLE: quieter, more reflective]\n*This line is softer.*\n\n---\n\n[SFX: distant thunder]'}
            />
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
              <span>{script.length.toLocaleString()} characters</span>
              <span>{speechWords} spoken words · {segmentCount} timeline events</span>
            </div>
            <div className="mt-4 rounded-xl border border-violet-400/20 bg-violet-400/[0.045] p-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="text-sm font-semibold text-white">Generate the full script</p>
                  <p className="mt-1 text-xs leading-5 text-slate-400">Automatically optimizes every dialogue boundary, keeps each request to one or two saved character voices, and preserves the script order.</p>
                </div>
                <button type="button" onClick={() => void generateVoiceover()}
                  disabled={productionBusy || busy || !profilesLoaded || profileMode !== 'view' || !speechWords || !!parsed.error || !chunkPlan || !!characterValidationMessage}
                  className="liquid-btn-primary px-4 py-3 text-sm font-semibold disabled:cursor-not-allowed disabled:opacity-50">
                  {productionBusy ? 'Generating optimized voiceover…' : 'Generate optimized voiceover'}
                </button>
              </div>
              {chunkPlan && (
                <div className="mt-3 rounded-lg border border-white/10 bg-black/10 px-3 py-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-200">
                      Optimized minimum: {chunkPlan.chunks.length} Gemini request{chunkPlan.chunks.length === 1 ? '' : 's'}
                    </span>
                    <span className="text-[11px] text-slate-400">
                      Largest chunk: ~{chunkPlan.maxChunkEstimatedTokens.toLocaleString()} / 7,000 estimated tokens
                    </span>
                  </div>
                  <div className="mt-2 space-y-1.5">
                    {chunkPlan.chunks.map(chunk => (
                      <div key={chunk.index} className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400">
                        <span>Chunk {chunk.index}: {chunk.speakers.map(speaker => speaker.speaker).join(' + ')}</span>
                        <span>{chunk.turns.length} dialogue turns · {chunk.model.replace('gemini-3.8-', '').replace('-tts', '')}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
              {characterValidationMessage && (
                <p role="alert" className="mt-3 rounded-lg border border-amber-400/20 bg-amber-400/[0.06] p-3 text-xs leading-5 text-amber-200">
                  {characterValidationMessage}
                </p>
              )}

              {(productionBusy || productionProgress?.status === 'failed') && productionProgress && (
                <section className="mt-4 rounded-xl border border-violet-400/20 bg-slate-950/55 p-4"
                  aria-label="Voiceover generation progress" aria-live="polite">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      {productionBusy ? (
                        <span aria-hidden="true" className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-violet-300/25 border-t-violet-200" />
                      ) : (
                        <span aria-hidden="true" className="h-2 w-2 rounded-full bg-amber-300" />
                      )}
                      <p className="text-sm font-semibold text-white">
                        {PROGRESS_PHASE_LABELS[productionProgress.status]}
                      </p>
                    </div>
                    <span className="text-xs tabular-nums text-slate-300">
                      {productionProgress.completedChunks} / {productionProgress.chunkCount} chunks
                    </span>
                  </div>

                  <p className="mt-2 text-xs leading-5 text-slate-300">{productionProgress.message}</p>

                  <div className="relative mt-3 h-2 overflow-hidden rounded-full bg-white/10"
                    role="progressbar"
                    aria-label="Completed audio chunks"
                    aria-valuemin={0}
                    aria-valuemax={productionProgress.chunkCount || 1}
                    aria-valuenow={productionProgress.completedChunks}
                    aria-valuetext={productionProgress.completedChunks + ' of ' + productionProgress.chunkCount + ' audio chunks completed; ' + PROGRESS_PHASE_LABELS[productionProgress.status]}>
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-violet-500 to-fuchsia-400 transition-[width] duration-500 ease-out"
                      style={{
                        width: (productionProgress.chunkCount
                          ? Math.min(100, productionProgress.completedChunks / productionProgress.chunkCount * 100)
                          : 0) + '%',
                      }}
                    />
                    {productionBusy && (productionProgress.status === 'waiting' || productionProgress.status === 'generating') && (
                      <div
                        aria-hidden="true"
                        className="pointer-events-none absolute inset-y-0 animate-pulse bg-violet-200/15"
                        style={{
                          left: (productionProgress.chunkCount
                            ? Math.min(100, productionProgress.completedChunks / productionProgress.chunkCount * 100)
                            : 0) + '%',
                          width: (productionProgress.chunkCount
                            ? Math.max(0, 100 - productionProgress.completedChunks / productionProgress.chunkCount * 100)
                            : 100) + '%',
                        }}
                      />
                    )}
                  </div>

                  <div className="mt-3 space-y-1.5">
                    {chunkPlan?.chunks.map(chunk => {
                      const done = chunk.index <= productionProgress.completedChunks;
                      const active = chunk.index === productionProgress.currentChunkIndex &&
                        (productionProgress.status === 'waiting' || productionProgress.status === 'generating');
                      return (
                        <div key={chunk.index}
                          className={'flex items-center justify-between gap-3 rounded-lg px-2.5 py-2 text-[11px] ' +
                            (active ? 'bg-violet-400/[0.09] text-violet-100' : 'text-slate-400')}>
                          <span className="flex min-w-0 items-center gap-2">
                            <span aria-hidden="true" className={'flex h-5 w-5 shrink-0 items-center justify-center rounded-full border ' +
                              (done ? 'border-emerald-400/40 bg-emerald-400/10 text-emerald-200' :
                                active ? 'border-violet-300/40 bg-violet-400/10 text-violet-100' : 'border-white/10 text-slate-600')}>
                              {done ? '✓' : active ? <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-violet-200" /> : chunk.index}
                            </span>
                            <span className="truncate">Chunk {chunk.index} · {chunk.speakers.map(speaker => speaker.speaker).join(' + ')}</span>
                          </span>
                          <span className="shrink-0 font-medium">
                            {done ? 'Complete' : active
                              ? productionProgress.status === 'waiting' ? 'Waiting' : 'Generating'
                              : 'Queued'}
                          </span>
                        </div>
                      );
                    })}
                  </div>

                  {productionProgress.status === 'failed' && productionProgress.completedChunks > 0 && (
                    <p className="mt-2 text-[11px] leading-5 text-emerald-200/90">
                      Completed chunks are preserved. Retry will reuse them instead of spending Gemini requests again.
                    </p>
                  )}
                </section>
              )}

              {productionStatus && <p role="status" className="mt-3 text-xs text-slate-300">{productionStatus}</p>}
              {productionError && <p role="alert" className="mt-3 rounded-lg border border-rose-400/20 bg-rose-400/[0.06] p-3 text-xs text-rose-200">{productionError}</p>}
              {productionUrl && <div className="mt-4 rounded-xl border border-emerald-400/20 bg-emerald-400/[0.05] p-3">
                <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-xs font-semibold text-emerald-200">Saved voiceover · {durationLabel}</p>
                    <p className="mt-1 text-[10px] text-slate-400">
                      {productionHistorySaved ? 'This output is stored in generation history and stays available while you edit.' : 'Audio is ready; history storage needs one retry.'}
                    </p>
                  </div>
                  {productionHistoryId && <Link href="/voiceover/history" className="text-xs font-semibold text-emerald-200 underline underline-offset-4">Open History</Link>}
                </div>
                <VoiceoverAudioPlayer src={productionUrl} />
                {productionHistorySaved === false && (
                  <p className="mt-2 text-xs text-amber-200">The audio is safe. Press Generate optimized voiceover again to save its history entry; Abekyo will reuse the completed audio rather than call Gemini again.</p>
                )}
              </div>}
            </div>

            <div className="mt-6 border-t border-white/10 pt-5">
              <div className="mb-3 flex items-center justify-between gap-3">
                <h3 className="text-sm font-semibold text-white">Parsed timeline</h3>
                <span className="text-[11px] text-slate-500">Source order preserved</span>
              </div>
              <p className="mb-3 text-xs leading-5 text-slate-500">
                Directions are parsed automatically from your script; tone is not inferred by AI yet.
                [VOICE: Character Name] selects a saved voice profile. [STYLE: ...] applies a delivery override until the next style marker or character switch.
                Tags such as &lt;gasp&gt;, &lt;sigh&gt;, and &lt;throat-clearing&gt; remain inline for Gemini. Script pauses become &lt;short pause&gt; or &lt;long pause&gt;. Italics request a softer register.
              </p>
              {parsed.error ? (
                <p role="alert" className="rounded-xl border border-rose-400/20 bg-rose-400/[0.06] p-3 text-sm text-rose-200">{parsed.error}</p>
              ) : parsed.result?.segments.length ? (
                <div className="space-y-2">
                  {parsed.result.segments.map((segment, index) => (
                    <div key={segment.sourceStart + '-' + segment.sourceEnd + '-' + index}
                      className={'rounded-xl border px-3 py-3 ' + eventClass(segment)}>
                      <div className="mb-1 flex items-center justify-between gap-3">
                        <span className="text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">{eventLabel(segment)}</span>
                        <span className="text-[10px] tabular-nums text-slate-600">Line {segment.sourceLine}</span>
                      </div>
                      <p className="whitespace-pre-wrap break-words text-sm leading-6 text-slate-200">
                        {segment.kind === 'speech' ? segment.text :
                          segment.kind === 'pause' ? (segment.pauseType === 'silence' && segment.durationMs > 800 ? 'Gemini long-pause cue' : 'Gemini short-pause cue') + ' · requested ' + (segment.durationMs / 1000).toFixed(1) + 's (model-controlled)' :
                          segment.value || 'Empty direction'}
                      </p>
                      {segment.kind === 'speech' && <p className="mt-2 text-[11px] leading-5 text-violet-200/80">
                        Speaker: {segment.speakerName || 'Default character'} · Tone: {segment.styleDirection || 'Character default'}
                        {segment.delivery === 'soft' ? ' · softer, closer delivery' : ''}
                      </p>}
                    </div>
                  ))}
                </div>
              ) : (
                <p className="rounded-xl border border-white/10 bg-white/[0.025] p-4 text-sm text-slate-500">Your parsed narration and direction events will appear here.</p>
              )}
            </div>
          </section>

          <div className="space-y-5">
            <section className="liquid-glass-panel p-4 sm:p-5">
              <div className="mb-4 flex items-center justify-between gap-3">
                <div>
                  <h2 className="text-lg font-semibold text-white">02 · Character voice</h2>
                  <p className="mt-1 text-xs text-slate-500">Saved locally in this browser</p>
                </div>
                <button type="button" onClick={createProfile} disabled={!profilesLoaded || profileEditable || profiles.length >= 30 || productionBusy}
                  className="rounded-lg border border-violet-400/25 px-3 py-2 text-xs font-semibold text-violet-200 hover:bg-violet-400/10 disabled:cursor-not-allowed disabled:opacity-40">
                  + New
                </button>
              </div>

              {profileMode === 'new' ? (
                <p className="mb-4 rounded-lg border border-violet-400/20 bg-violet-400/[0.05] px-3 py-3 text-xs text-violet-200">
                  New character draft · it will be added only when you save it.
                </p>
              ) : (
                <>
                  <label className="mb-1.5 block text-xs font-medium text-slate-400" htmlFor="saved-profile">Saved characters</label>
                  <select id="saved-profile" value={activeProfileId} onChange={event => selectProfile(event.target.value)}
                    disabled={!profilesLoaded || profileEditable || productionBusy}
                    className="studio-step-input mb-4 w-full px-3 py-3 text-sm">
                    {profiles.map(profile => <option key={profile.id} value={profile.id}>{profile.name}</option>)}
                  </select>
                </>
              )}

              <label className="mb-1.5 block text-xs font-medium text-slate-400" htmlFor="character-name">Character name</label>
              <input id="character-name" value={profileName} maxLength={60} readOnly={!profileEditable} onChange={event => setProfileName(event.target.value)}
                className="studio-step-input mb-4 w-full px-3 py-3 text-sm" placeholder="Joe" />

              <div className="mb-4 grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-slate-400" htmlFor="gemini-model">Gemini model</label>
                  <select id="gemini-model" value={model} onChange={event => setModel(event.target.value as GeminiModel)} disabled={!profileEditable}
                    className="studio-step-input w-full px-2 py-3 text-xs disabled:opacity-75">
                    <option value="gemini-3.8-flash-tts">Flash TTS</option>
                    <option value="gemini-3.8-flash-lite-tts">Flash-Lite TTS</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-slate-400" htmlFor="gemini-voice">Base voice</label>
                  <select id="gemini-voice" value={voice} onChange={event => setVoice(event.target.value as GeminiVoice)} disabled={!profileEditable}
                    className="studio-step-input w-full px-2 py-3 text-xs disabled:opacity-75">
                    {VOICES.map(item => <option key={item} value={item}>{item} · {VOICE_DESCRIPTIONS[item]}</option>)}
                  </select>
                </div>
              </div>

              <label className="mb-1.5 block text-xs font-medium text-slate-400" htmlFor="voice-style">Permanent voice direction</label>
              <textarea id="voice-style" value={style} readOnly={!profileEditable} onChange={event => setStyle(event.target.value)}
                className="studio-step-input min-h-[130px] w-full resize-y px-3 py-3 text-xs leading-6"
                placeholder="Describe the character's stable vocal identity and default delivery…" />
              <div className="mt-1 text-right text-[10px] text-slate-600">{style.length.toLocaleString()} characters</div>

              {profileMode === 'view' ? (
                <div className="mt-4 space-y-2">
                  <button type="button" onClick={startEditingProfile} disabled={!profilesLoaded || !activeProfileId || productionBusy}
                    className="liquid-btn-primary w-full px-4 py-3 text-sm font-semibold disabled:cursor-not-allowed disabled:opacity-50">
                    Edit selected character
                  </button>
                  <button type="button" onClick={deleteSelectedProfile} disabled={!profilesLoaded || productionBusy}
                    className="w-full rounded-lg border border-rose-400/25 px-4 py-3 text-sm font-semibold text-rose-200 hover:bg-rose-400/[0.07] disabled:cursor-not-allowed disabled:opacity-40"
                    title="Delete this saved character">
                    Delete selected character
                  </button>
                </div>
              ) : (
                <div className="mt-4 grid grid-cols-2 gap-2">
                  <button type="button" onClick={cancelProfileEdit}
                    className="rounded-lg border border-white/10 px-4 py-3 text-sm font-semibold text-slate-300 hover:bg-white/[0.06]">
                    Cancel
                  </button>
                  <button type="button" onClick={saveProfile}
                    className="liquid-btn-primary px-4 py-3 text-sm font-semibold">
                    {profileMode === 'new' ? 'Save new character' : 'Save changes'}
                  </button>
                </div>
              )}
            </section>

            <section className="liquid-glass-panel p-4 sm:p-5">
              <div className="mb-4">
                <h2 className="text-lg font-semibold text-white">03 · Audition voice</h2>
                <p className="mt-1 text-xs leading-5 text-slate-500">Generate a short sample before committing to a full narration.</p>
              </div>
              <label className="mb-1.5 block text-xs font-medium text-slate-400" htmlFor="preview-text">Test sentence</label>
              <textarea id="preview-text" value={previewText} maxLength={500} onChange={event => setPreviewText(event.target.value)}
                className="studio-step-input min-h-[88px] w-full resize-y px-3 py-3 text-xs leading-6" />
              <div className="mt-1 text-right text-[10px] text-slate-600">{previewText.length}/500</div>
              <button type="button" onClick={() => void audition()} disabled={busy || productionBusy || !profilesLoaded}
                className="liquid-btn-primary mt-3 w-full px-4 py-3 text-sm font-semibold disabled:cursor-not-allowed disabled:opacity-50">
                {busy ? 'Generating sample…' : 'Generate voice sample'}
              </button>
              <p className="mt-2 text-[11px] leading-relaxed text-slate-500">
                A new audition uses one Gemini TTS request. Repeating the exact same text, style, voice and model reuses its cached sample for up to one hour while Abekyo remains running.
              </p>
              {sampleUrl && <div className="mt-4 rounded-xl border border-emerald-400/20 bg-emerald-400/[0.05] p-3">
                <p className="mb-2 text-xs font-semibold text-emerald-200">Sample ready</p>
                <audio controls preload="none" src={sampleUrl} className="w-full" />
              </div>}
              {status && <p role="status" className="mt-3 text-xs text-slate-400">{status}</p>}
              {error && <p role="alert" className="mt-3 rounded-lg border border-rose-400/20 bg-rose-400/[0.06] p-3 text-xs text-rose-200">{error}</p>}
            </section>
          </div>
        </div>

        <div className="mt-6 rounded-xl border border-amber-400/15 bg-amber-400/[0.04] p-4 text-xs leading-6 text-slate-400">
          <strong className="text-amber-200">Production notes:</strong> Abekyo optimizes consecutive dialogue chunks with at most two saved voices per Gemini request, then assembles one WAV in script order. Voice directions combine permanent profile instructions with temporary STYLE overrides. Completed generations are saved to History.
          SFX and music remain non-spoken notes and are not mixed into the audio yet. Gemini does not return word-level acoustic alignment, so precise word-by-word subtitle timing is not available in this workspace yet. See <Link href="/voiceover/instructions" className="text-violet-200 underline underline-offset-4">Instructions</Link> for the complete script format.
        </div>
      </div>
    </main>
  );
}
