import type { StudioAsset, StudioScene, StudioPlan } from './plan';
import { parseDirectorPlan } from './plan';
import type { NeededAsset, VisionDirection } from './direction';
import type { VisualSuggestion } from './vision';

export type DirectionMode = 'reviewer' | 'generator';
export const EMPTY_DIRECTION_WARNING =
  'Please paste your direction plan above first before running Direction Reviewer, or switch to Direction Generator mode.';

export interface PendingAssetSlot {
  id: string;
  kind: NeededAsset['kind'];
  prompt: string;
  why: string;
  /** Reservation for UI planning, not a physical index in the assets array. */
  expectedIndex: number;
  referenceAssetIndex: number | null;
  resolvedUrl?: string;
  resolvedAssetIndex?: number;
}

export interface DirectionFinding {
  sceneIndex: number;
  severity: 'info' | 'warning' | 'action';
  message: string;
}

export interface DirectionReviewResult {
  mode: DirectionMode;
  plan: StudioPlan;
  matches: VisualSuggestion[];
  direction: VisionDirection;
  findings: DirectionFinding[];
  transitionFixes?: Array<{ sceneIndex: number; reason: string }>;
  model?: string;
  cached?: boolean;
}

export function parseDirectionReviewerInput(text: string):
  { valid: true; plan: StudioPlan } | { valid: false; warning: string } {
  if (!text.trim()) return { valid: false, warning: EMPTY_DIRECTION_WARNING };
  try {
    const plan = parseDirectorPlan(text);
    return { valid: true, plan };
  } catch {
    return { valid: false, warning: EMPTY_DIRECTION_WARNING };
  }
}

/** Validate AI-generated plans with the canonical Studio importer. */
export function parseGeneratedDirection(raw: unknown): StudioPlan {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error('AI did not return a valid Studio direction plan.');
  }
  return parseDirectorPlan(JSON.stringify(raw));
}

/** Exactly one reserved slot per unique request, attached by stable scene ID.
 * Resolved slots never get replaced by repeated suggestions. */
export function attachPendingAssets(
  scenes: StudioScene[], needs: NeededAsset[], assetCount: number,
): { scenes: StudioScene[]; added: number } {
  let reservation = Math.max(assetCount, ...scenes.flatMap(s =>
    (s.pendingAssets ?? []).map(slot => slot.expectedIndex + 1)), 0);
  let added = 0;
  const nextScenes = scenes.map((scene, index) => {
    const original = scene.pendingAssets ?? [];
    const next = [...original];
    for (const need of needs) {
      if (need.sceneIndex !== index) continue;
      const signature = [need.kind, need.referenceAssetIndex, need.prompt.trim()].join('\0');
      if (next.some(slot =>
        [slot.kind, slot.referenceAssetIndex, slot.prompt.trim()].join('\0') === signature)) continue;
      next.push({
        id: crypto.randomUUID(),
        kind: need.kind, prompt: need.prompt, why: need.why,
        referenceAssetIndex: need.referenceAssetIndex,
        expectedIndex: reservation++,
      });
      added++;
    }
    return next.length === original.length ? scene : { ...scene, pendingAssets: next };
  });
  return { scenes: nextScenes, added };
}

export function resolvePendingAsset(
  scenes: StudioScene[], assets: StudioAsset[], sceneId: string, slotId: string,
  upload: StudioAsset,
): { scenes: StudioScene[]; assets: StudioAsset[]; assetIndex: number } {
  if (!upload.url || !upload.name) throw new Error('The uploaded visual has no usable file URL.');
  const sceneIndex = scenes.findIndex(s => s.id === sceneId);
  if (sceneIndex < 0) throw new Error('The target scene no longer exists.');
  const scene = scenes[sceneIndex];
  const slot = scene.pendingAssets?.find(s => s.id === slotId);
  if (!slot) throw new Error('The requested variation slot no longer exists.');
  if (slot.resolvedUrl) throw new Error('This variation slot already contains an image.');
  // Append, NEVER splice: existing scene visualIndex values must stay stable.
  const assetIndex = assets.length;
  const nextScene: StudioScene = {
    ...scene,
    pendingAssets: scene.pendingAssets!.map(s =>
      s.id === slotId ? { ...s, resolvedUrl: upload.url, resolvedAssetIndex: assetIndex } : s),
  };
  // A missing NEW BASE may fill the otherwise empty scene automatically. An
  // overlay/variation is staged rather than silently replacing a base frame.
  if (slot.kind === 'newAsset' && !scene.imageUrl &&
      (scene.visualIndex === null || !assets[scene.visualIndex]?.url)) {
    nextScene.imageUrl = upload.url;
    nextScene.visualIndex = assetIndex;
  }
  return {
    scenes: scenes.map((s, i) => i === sceneIndex ? nextScene : s),
    assets: [...assets, upload], assetIndex,
  };
}

/** Update stored resolutions when a user removes/reorders base assets. */
export function reconcilePendingAssetIndices(
  scenes: StudioScene[], assets: StudioAsset[],
): StudioScene[] {
  return scenes.map(scene => {
    if (!scene.pendingAssets?.length) return scene;
    const slots = scene.pendingAssets.map(slot => {
      if (!slot.resolvedUrl) return slot;
      const index = assets.findIndex(asset => asset.url === slot.resolvedUrl);
      return index < 0
        ? { ...slot, resolvedUrl: undefined, resolvedAssetIndex: undefined }
        : { ...slot, resolvedAssetIndex: index };
    });
    return { ...scene, pendingAssets: slots };
  });
}
