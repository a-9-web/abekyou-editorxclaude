import type { StudioScene, StudioAsset } from '@/lib/studio/plan';
import type { VideoClip } from '@/src/types';

export interface StudioApprovalChecklist {
  durationSeconds: number;
  durationLabel: string;
  totalScenes: number;
  matchedScenes: number;
  voicedScenes: number;
  missingVisuals: number;
  missingVoices: number;
  missingVariationSlots: number;
  readyVariationSlots: number;
  totalAssets: number;
  canExport: boolean;
}

/** Single source of truth for the Review checklist and export preflight.
 * A pending optional variation is a visible warning, not a hidden change to
 * clip mapping, and does not block export of an otherwise complete storyboard.
 */
export function calculateStudioApproval(
  scenes: readonly StudioScene[],
  clips: readonly VideoClip[],
  assets: readonly StudioAsset[],
): StudioApprovalChecklist {
  const totalScenes = clips.length;
  const matchedScenes = clips.filter(clip => !!clip.imageUrl).length;
  const voicedScenes = clips.filter(clip => !!clip.audioUrl).length;
  const durationSeconds = Math.round(clips.reduce((sum, clip) =>
    sum + (Number.isFinite(clip.duration) ? Math.max(0, clip.duration) : 0), 0) * 100) / 100;
  const minutes = Math.floor(durationSeconds / 60);
  const seconds = Math.round(durationSeconds % 60 * 100) / 100;
  const pending = scenes.flatMap(scene => scene.pendingAssets ?? []);
  const missingVariationSlots = pending.filter(slot => !slot.resolvedUrl).length;
  return {
    durationSeconds,
    durationLabel: minutes > 0 ? minutes + ' min ' + seconds.toFixed(2) + ' sec'
      : seconds.toFixed(2) + ' sec',
    totalScenes,
    matchedScenes,
    voicedScenes,
    missingVisuals: totalScenes - matchedScenes,
    missingVoices: totalScenes - voicedScenes,
    missingVariationSlots,
    readyVariationSlots: pending.length - missingVariationSlots,
    totalAssets: assets.length,
    canExport: totalScenes > 0 && matchedScenes === totalScenes && voicedScenes === totalScenes,
  };
}
