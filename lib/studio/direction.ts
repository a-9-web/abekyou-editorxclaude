import type { StudioScene } from './plan';

export type VisualCueKind = 'hold' | 'zoom' | 'highlight';
export type VisualFocus = 'left' | 'center' | 'right';
export type VisualColor = 'green' | 'red' | 'yellow' | 'blue';

export interface VisualCue {
  sceneIndex: number;
  kind: VisualCueKind;
  focus: VisualFocus;
  color: VisualColor;
  start: number; // fraction of scene duration, inclusive
  end: number;   // fraction of scene duration, exclusive
}
export interface NeededAsset {
  sceneIndex: number;
  kind: 'variation' | 'newAsset' | 'overlay';
  referenceAssetIndex: number | null;
  prompt: string;
  why: string;
}
export interface CutSuggestion {
  sceneIndex: number;
  after: string; // identifying spoken words, not a clock-accurate boundary
  kind: 'splitScene' | 'variation';
  why: string;
}
export interface VisionDirection {
  cues: VisualCue[];
  needs: NeededAsset[];
  cuts: CutSuggestion[];
}
const kinds = new Set<VisualCueKind>(['hold','zoom','highlight']);
const focuses = new Set<VisualFocus>(['left','center','right']);
const colors = new Set<VisualColor>(['green','red','yellow','blue']);
const needs = new Set<NeededAsset['kind']>(['variation','newAsset','overlay']);

function record(v: unknown): v is Record<string,unknown> {
  return !!v && typeof v === 'object' && !Array.isArray(v);
}
export function validateVisionDirection(raw: unknown, sceneCount: number, assetCount: number): VisionDirection {
  if (!record(raw)) return { cues: [], needs: [], cuts: [] };
  const cues: VisualCue[] = [];
  if (Array.isArray(raw.cues)) for (const item of raw.cues.slice(0, 120)) {
    if (!record(item) || !Number.isInteger(item.sceneIndex) || (item.sceneIndex as number) < 0 ||
      (item.sceneIndex as number) >= sceneCount || !kinds.has(item.kind as VisualCueKind) ||
      !focuses.has(item.focus as VisualFocus) || typeof item.start !== 'number' || typeof item.end !== 'number' ||
      !Number.isFinite(item.start) || !Number.isFinite(item.end) ||
      item.start < 0 || item.end > 1 || item.end - item.start < 0.06) continue;
    cues.push({
      sceneIndex: item.sceneIndex as number, kind: item.kind as VisualCueKind,
      focus: item.focus as VisualFocus,
      color: colors.has(item.color as VisualColor) ? item.color as VisualColor : 'yellow',
      start: item.start, end: item.end,
    });
  }
  const resultNeeds: NeededAsset[] = [];
  if (Array.isArray(raw.needs)) for (const item of raw.needs.slice(0, 35)) {
    if (!record(item) || !Number.isInteger(item.sceneIndex) || (item.sceneIndex as number) < 0 ||
      (item.sceneIndex as number) >= sceneCount || !needs.has(item.kind as NeededAsset['kind']) ||
      typeof item.prompt !== 'string' || !item.prompt.trim()) continue;
    const ref = typeof item.referenceAssetIndex === 'number' && Number.isInteger(item.referenceAssetIndex) &&
      item.referenceAssetIndex >= 0 && item.referenceAssetIndex < assetCount ? item.referenceAssetIndex : null;
    resultNeeds.push({
      sceneIndex: item.sceneIndex as number, kind: item.kind as NeededAsset['kind'],
      referenceAssetIndex: ref, prompt: item.prompt.trim().slice(0, 850),
      why: typeof item.why === 'string' ? item.why.slice(0, 200) : '',
    });
  }
  const cuts: CutSuggestion[] = [];
  if (Array.isArray(raw.cuts)) for (const item of raw.cuts.slice(0, 8)) {
    if (!record(item) || !Number.isInteger(item.sceneIndex) || (item.sceneIndex as number) < 0 ||
        (item.sceneIndex as number) >= sceneCount || typeof item.after !== 'string' ||
        !item.after.trim() || !['splitScene', 'variation'].includes(String(item.kind))) continue;
    cuts.push({ sceneIndex: item.sceneIndex as number, after: item.after.slice(0, 120),
      kind: item.kind as CutSuggestion['kind'], why: typeof item.why === 'string' ? item.why.slice(0, 220) : '' });
  }
  return { cues, needs: resultNeeds, cuts };
}

/** Apply visual action cues without replacing narration, media, or scene order. */
export function applyVisualCues(scenes: StudioScene[], cues: VisualCue[]): StudioScene[] {
  return scenes.map((scene, index) => {
    const sceneCues = cues.filter(cue => cue.sceneIndex === index).slice(0, 8)
      .map(({sceneIndex: _sceneIndex, ...cue}) => cue);
    return sceneCues.length ? { ...scene, visualCues: sceneCues } : scene;
  });
}
