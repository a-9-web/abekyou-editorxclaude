/**
 * A suggestion only, never an authoritative edit. The user must review/apply
 * visual matches from the optional vision API.
 */
export interface VisualSuggestion {
  assetIndex: number;
  sceneIndex: number | null;
  description: string;
  reason: string;
  confidence: number;
}

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export function validateVisualSuggestions(raw: unknown, assetCount: number, sceneCount: number): VisualSuggestion[] {
  if (!record(raw) || !Array.isArray(raw.matches)) throw new Error('AI returned an invalid visual analysis.');
  const seen = new Set<number>();
  const suggestions: VisualSuggestion[] = [];
  for (const m of raw.matches) {
    if (!record(m)) continue;
    const assetIndex = m.assetIndex;
    const sceneIndex = m.sceneIndex;
    if (!Number.isInteger(assetIndex) || (assetIndex as number) < 0 || (assetIndex as number) >= assetCount ||
      seen.has(assetIndex as number)) continue;
    if (sceneIndex !== null && (!Number.isInteger(sceneIndex) || (sceneIndex as number) < 0 || (sceneIndex as number) >= sceneCount)) continue;
    seen.add(assetIndex as number);
    suggestions.push({
      assetIndex: assetIndex as number,
      sceneIndex: sceneIndex as number | null,
      description: typeof m.description === 'string' ? m.description.slice(0, 350) : '',
      reason: typeof m.reason === 'string' ? m.reason.slice(0, 350) : '',
      confidence: typeof m.confidence === 'number' && Number.isFinite(m.confidence)
        ? Math.max(0, Math.min(1, m.confidence)) : 0.5,
    });
  }
  return suggestions.sort((a, b) => a.assetIndex - b.assetIndex);
}


export interface AppliedVisualPlan {
  scenes: import('./plan').StudioScene[];
  changed: number;
  unchanged: number;
  skipped: number;
  assigned: number;
  details: Array<{ sceneIndex: number; assetIndex: number; changed: boolean; confidence: number }>;
}

/**
 * Apply AI recommendations to scene asset URLs (not only array indices).
 * Explicit URLs win on playback and are necessary to avoid stale overrides.
 * Persist the resolved file URL so reorder operations cannot invalidate an
 * already-reviewed assignment. Never clear the entire scene list.
 */
export function applyVisualSuggestions(
  scenes: import('./plan').StudioScene[],
  assets: import('./plan').StudioAsset[],
  suggestions: VisualSuggestion[],
): AppliedVisualPlan {
  const destinations = new Map<number, VisualSuggestion>();
  let skipped = 0;
  for (const candidate of [...suggestions].sort((a, b) => b.confidence - a.confidence)) {
    if (candidate.sceneIndex === null ||
      !Number.isInteger(candidate.sceneIndex) || candidate.sceneIndex < 0 || candidate.sceneIndex >= scenes.length ||
      !Number.isInteger(candidate.assetIndex) || candidate.assetIndex < 0 || candidate.assetIndex >= assets.length ||
      !assets[candidate.assetIndex]?.url) {
      skipped++;
      continue;
    }
    if (destinations.has(candidate.sceneIndex)) {
      skipped++;
      continue;
    }
    destinations.set(candidate.sceneIndex, candidate);
  }

  let changed = 0;
  let unchanged = 0;
  const details: AppliedVisualPlan['details'] = [];
  const updated = scenes.map((scene, sceneIndex) => {
    const match = destinations.get(sceneIndex);
    if (!match) return scene;
    const url = assets[match.assetIndex].url;
    const current = scene.imageUrl || (scene.visualIndex === null ? '' : assets[scene.visualIndex]?.url || '');
    const different = current !== url;
    different ? changed++ : unchanged++;
    details.push({
      sceneIndex, assetIndex: match.assetIndex, changed: different,
      confidence: match.confidence,
    });
    return { ...scene, visualIndex: match.assetIndex, imageUrl: url };
  });
  return { scenes: updated, changed, unchanged, skipped, assigned: details.length, details };
}
