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
  bgmVolume?: number;
  visualStyle?: string;
  customStyle?: string;
  subtitleOverrides?: Subtitle[] | null;
}

export interface EditorMergeOptions {
  /** Editor's current music settings, which may differ from Studio's original. */
  bgmUrl?: string | null;
  bgmVolume?: number;
  /** Soundtrack visible when the editor opened; protects transient empty captions. */
  previousSubtitles?: Subtitle[];
  /** Explicit confirmation that an empty subtitle track is intentional. */
  allowEmptySubtitles?: boolean;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

const copySubtitles = (subtitles: Subtitle[]): Subtitle[] =>
  subtitles.map(sub => ({ ...sub }));

/**
 * Reconcile a secondary editor's clips into a Studio project without losing
 * Studio-only metadata (visualCues, narration, visualPrompt, asset references,
 * future scene fields or channel preferences).
 *
 * Prefer stable studioSceneId. Fall back to matching legacy clips by their
 * original title + resolved visual URL and lastly their original position.
 * Already-consumed source scenes are NEVER reused accidentally.
 *
 * When an editor duplicates a clip (same studioSceneId), the clone gets a new
 * ID but keeps the source scene's content and visual direction.
 */
export function mergeEditorDraft(
  raw: unknown,
  clips: VideoClip[],
  subtitles: Subtitle[],
  options: EditorMergeOptions = {},
): StudioDraft | null {
  if (!isRecord(raw) || !Array.isArray(raw.scenes) || !Array.isArray(raw.assets)) return null;
  if (!raw.scenes.every(scene => isRecord(scene) && typeof scene.id === 'string' && scene.id.length > 0)) return null;
  const original = raw.scenes as StudioScene[];
  const assets = raw.assets as StudioAsset[];
  const used = new Set<number>();
  const usedIds = new Set<string>();

  const sourceById = (id: string): number =>
    original.findIndex((scene, i) => scene.id === id && !used.has(i));

  const nextScenes = clips.map((clip, index): StudioScene => {
    let matchedIndex = -1;
    let duplicateFrom: StudioScene | null = null;
    if (clip.studioSceneId) {
      matchedIndex = sourceById(clip.studioSceneId);
      if (matchedIndex < 0) {
        // A duplicated clip inherits its source's Studio ID. Copy its fields,
        // but NEVER assign the original identity to a second scene.
        duplicateFrom = original.find(s => s.id === clip.studioSceneId) ?? null;
      }
    } else {
      // Backward compatibility for editor clips produced before IDs existed.
      matchedIndex = original.findIndex((scene, i) =>
        !used.has(i) && scene.title === clip.plotName &&
        (scene.imageUrl || assets[scene.visualIndex ?? -1]?.url || '') === (clip.imageUrl || ''));
      if (matchedIndex < 0 && index < original.length && !used.has(index)) matchedIndex = index;
      if (matchedIndex < 0) matchedIndex = original.findIndex((_, i) => !used.has(i));
    }
    if (matchedIndex >= 0) used.add(matchedIndex);
    const old = matchedIndex >= 0 ? original[matchedIndex] : duplicateFrom;
    const sourceId = old?.id;
    const id = sourceId && !usedIds.has(sourceId) && matchedIndex >= 0
      ? sourceId : crypto.randomUUID();
    usedIds.add(id);

    const originalImage = old?.imageUrl || assets[old?.visualIndex ?? -1]?.url || '';
    const editedImage = clip.imageUrl || '';
    const visualChanged = editedImage !== originalImage;
    const targetAssetIndex = assets.findIndex(asset => asset.url === editedImage);
    return {
      ...(old ? structuredClone(old) : {}),
      id,
      title: clip.plotName || old?.title || 'Scene ' + (index + 1),
      narration: old?.narration ?? clip.text ?? '',
      visualPrompt: old?.visualPrompt || '',
      visualIndex: visualChanged ? (targetAssetIndex >= 0 ? targetAssetIndex : null) : old?.visualIndex ?? null,
      duration: clip.duration ?? old?.duration ?? 3,
      effect: clip.imageEffect ?? old?.effect ?? 'none',
      transition: clip.transitionType ?? old?.transition ?? 'none',
      sfx: old?.sfx || '',
      // Preserve original indexed-media semantics if the effective URL did not change.
      imageUrl: visualChanged ? editedImage : old?.imageUrl ?? editedImage,
      audioUrl: clip.audioUrl ?? old?.audioUrl ?? '',
      sfxUrl: clip.sfxUrl ?? old?.sfxUrl ?? '',
      visualCues: clip.visualCues !== undefined
        ? structuredClone(clip.visualCues)
        : old?.visualCues !== undefined ? structuredClone(old.visualCues) : undefined,
      // Clip-only settings: write back actual edits, but avoid introducing
      // synthetic defaults into an otherwise unchanged StudioScene.
      ...(clip.narrationPlaybackRate !== undefined &&
        (old?.narrationPlaybackRate !== undefined || clip.narrationPlaybackRate !== 1)
        ? { narrationPlaybackRate: clip.narrationPlaybackRate } : {}),
      ...(clip.audioStartTime !== undefined ? { audioStartTime: clip.audioStartTime } : {}),
      ...(clip.sfxVolume !== undefined && (old?.sfxVolume !== undefined || clip.sfxVolume !== 0.5)
        ? { sfxVolume: clip.sfxVolume } : {}),
      ...(clip.transitionDuration !== undefined &&
        (old?.transitionDuration !== undefined || clip.transitionDuration !== 0.5)
        ? { transitionDuration: clip.transitionDuration } : {}),
      ...(clip.scale !== undefined ? { scale: clip.scale } : {}),
      ...(clip.position !== undefined ? { position: { ...clip.position } } : {}),
    };
  });

  // An empty list can mean "all captions intentionally deleted", OR an
  // interrupted editor hydration. Never silently overwrite active subtitles
  // unless the caller explicitly confirms removal.
  const existing = Array.isArray(raw.subtitleOverrides)
    ? raw.subtitleOverrides as Subtitle[] : options.previousSubtitles ?? [];
  const chosen = subtitles.length > 0
    ? subtitles
    : options.allowEmptySubtitles ? [] : existing;

  const nextVolume = options.bgmVolume;
  const originalVolume = raw.bgmVolume;
  return {
    ...raw,
    title: typeof raw.title === 'string' ? raw.title : 'Untitled Story',
    script: typeof raw.script === 'string' ? raw.script : '',
    scenes: nextScenes,
    assets: structuredClone(assets),
    sfxLibrary: Array.isArray(raw.sfxLibrary) ? structuredClone(raw.sfxLibrary as StudioAsset[]) : [],
    bgmUrl: options.bgmUrl !== undefined ? options.bgmUrl ?? ''
      : typeof raw.bgmUrl === 'string' ? raw.bgmUrl : '',
    bgmVolume: typeof nextVolume === 'number' && Number.isFinite(nextVolume)
      ? Math.max(0, Math.min(1, nextVolume))
      : typeof originalVolume === 'number' && Number.isFinite(originalVolume) ? originalVolume : undefined,
    visualStyle: typeof raw.visualStyle === 'string' ? raw.visualStyle : undefined,
    customStyle: typeof raw.customStyle === 'string' ? raw.customStyle : undefined,
    subtitleOverrides: copySubtitles(chosen),
  } as StudioDraft;
}
