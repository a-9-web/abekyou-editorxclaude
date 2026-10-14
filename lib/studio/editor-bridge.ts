import type { Subtitle, VideoClip } from '@/src/types';
import type { StudioAsset, StudioScene } from './plan';

export const STUDIO_STORAGE_KEY = 'abekyo.studio.draft.v1';

export interface StudioDraft {
  title: string;
  script: string;
  scenes: StudioScene[];
  assets: StudioAsset[];
  sfxLibrary: StudioAsset[];
  bgmUrl: string;
  subtitleOverrides?: Subtitle[] | null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

/**
 * Persist actual timeline changes back into the script-first Studio project.
 * The editor is a secondary view; returning to Studio must not discard edits.
 *
 * The editor can rearrange/delete/create clips, so match original scenes by
 * plotName/imageUrl first and fall back to matching by position. This preserves
 * the script narration whenever a visual clip is moved.
 */
export function mergeEditorDraft(raw: unknown, clips: VideoClip[], subtitles: Subtitle[]): StudioDraft | null {
  if (!isRecord(raw) || !Array.isArray(raw.scenes) || !Array.isArray(raw.assets)) return null;
  const original = raw.scenes as StudioScene[];
  const assets = raw.assets as StudioAsset[];
  const used = new Set<number>();
  const nextScenes = clips.map((clip, index): StudioScene => {
    let matchedIndex = original.findIndex((scene, i) =>
      !used.has(i) && scene.title === clip.plotName &&
      (scene.imageUrl || assets[scene.visualIndex ?? -1]?.url || '') === (clip.imageUrl || ''));
    if (matchedIndex < 0 && index < original.length && !used.has(index)) matchedIndex = index;
    if (matchedIndex < 0) matchedIndex = original.findIndex((_, i) => !used.has(i));
    if (matchedIndex >= 0) used.add(matchedIndex);
    const old = matchedIndex >= 0 ? original[matchedIndex] : null;
    return {
      id: old?.id || 'editor-scene-' + index,
      title: clip.plotName || old?.title || 'Scene ' + (index + 1),
      narration: old?.narration || clip.text || '',
      visualPrompt: old?.visualPrompt || '',
      visualIndex: old?.visualIndex ?? null,
      duration: clip.duration || 3,
      effect: clip.imageEffect || 'none',
      transition: clip.transitionType || 'none',
      sfx: old?.sfx || '',
      imageUrl: clip.imageUrl || '',
      audioUrl: clip.audioUrl || '',
      sfxUrl: clip.sfxUrl || '',
    };
  });
  return {
    title: typeof raw.title === 'string' ? raw.title : 'Untitled Story',
    script: typeof raw.script === 'string' ? raw.script : '',
    scenes: nextScenes,
    assets, sfxLibrary: Array.isArray(raw.sfxLibrary) ? raw.sfxLibrary as StudioAsset[] : [],
    bgmUrl: typeof raw.bgmUrl === 'string' ? raw.bgmUrl : '',
    subtitleOverrides: subtitles.map(sub => ({ ...sub })),
  };
}
