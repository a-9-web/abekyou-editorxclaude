/** User-facing steps for the standalone AI Video Production Studio.
 * Keep indices compact and stable to allow safe localStorage migrations. */
export const STUDIO_STEPS = [
  { id: 1, title: 'Script & Style' },
  { id: 2, title: 'Assets' },
  { id: 3, title: 'Direction' },
  { id: 4, title: 'Voiceover' },
  { id: 5, title: 'Timeline & Subtitles' },
  { id: 6, title: 'Preview & Export' },
] as const;

export type StudioTab = (typeof STUDIO_STEPS)[number]['id'];

export interface StudioProgressInput {
  script: string;
  assetCount: number;
  sceneCount: number;
  voicedScenes: number;
  matchedScenes: number;
  hasSubtitles: boolean;
  approved: boolean;
}

export type StudioProgress = Record<StudioTab, boolean>;

/** Completed stages are independent of whichever tab is currently selected.
 * This is deliberately NOT a navigation gate: reviewers can revisit any step. */
export function studioStepCompletion(data: StudioProgressInput): StudioProgress {
  const scripted = data.script.trim().length > 0;
  const visualReady = data.assetCount > 0;
  const directed = data.sceneCount > 0;
  const voiceReady = directed && data.voicedScenes === data.sceneCount;
  const timelineReady = directed && data.matchedScenes === data.sceneCount &&
    voiceReady && data.hasSubtitles;
  return {
    1: scripted,
    2: visualReady,
    3: directed,
    4: voiceReady,
    5: timelineReady,
    6: timelineReady && data.approved,
  };
}

/** Corrupted/stale saved drafts cannot break the navigation. */
export function normalizeStudioTab(value: unknown): StudioTab {
  const n = typeof value === 'number' ? value : typeof value === 'string' && /^[1-6]$/.test(value) ? Number(value) : NaN;
  return STUDIO_STEPS.some(step => step.id === n) ? n as StudioTab : 1;
}

export function studioWordCount(script: string): number {
  const trimmed = script.trim();
  return trimmed ? trimmed.split(/\s+/u).length : 0;
}

export function studioSpeakingTime(words: number, wordsPerMinute = 150): string {
  const totalSeconds = Math.round(words / wordsPerMinute * 60);
  const minutes = Math.floor(totalSeconds / 60);
  return minutes + ':' + String(totalSeconds % 60).padStart(2, '0');
}
