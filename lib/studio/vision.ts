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
