import type { StudioScene } from './plan';

/** Carry recorded narration forward only for exactly matching spoken text.
 * Each source recording is consumed once, so repeated identical lines do not
 * accidentally share a single recording.
 */
export function lockDirectionScenes(existing: StudioScene[], proposed: StudioScene[]): StudioScene[] {
  const used = new Set<number>();
  return proposed.map((scene, index) => {
    const candidate = existing.findIndex((old, i) => !used.has(i) &&
      old.narration === scene.narration && old.id === scene.id);
    const match = candidate >= 0 ? candidate : existing.findIndex((old, i) =>
      !used.has(i) && old.narration === scene.narration && i === index);
    const resolved = match >= 0 ? match : existing.findIndex((old, i) =>
      !used.has(i) && old.narration === scene.narration);
    if (resolved < 0) return scene;
    used.add(resolved);
    const previous = existing[resolved];
    return {
      ...scene,
      id: previous.id,
      audioUrl: previous.audioUrl,
      duration: previous.audioUrl ? previous.duration : scene.duration,
      wordTimings: previous.audioUrl ? previous.wordTimings : undefined,
      wordTimingsAudioUrl: previous.audioUrl ? previous.wordTimingsAudioUrl : undefined,
      wordTimingSource: previous.audioUrl ? previous.wordTimingSource : undefined,
      narrationPlaybackRate: previous.audioUrl ? previous.narrationPlaybackRate : scene.narrationPlaybackRate,
      audioStartTime: previous.audioUrl ? previous.audioStartTime : scene.audioStartTime,
      pendingAssets: previous.pendingAssets,
      imageUrl: previous.imageUrl,
      sfxUrl: previous.sfxUrl,
    };
  });
}
