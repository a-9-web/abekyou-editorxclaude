import type { Subtitle, VideoClip, ClipVisualCue } from '@/src/types';

export const MAX_STUDIO_SCENES = 80;
export type SceneEffect = NonNullable<VideoClip['imageEffect']>;
export type SceneTransition = NonNullable<VideoClip['transitionType']>;

export interface StudioScene {
  id: string;
  title: string;
  narration: string;
  visualPrompt: string;
  visualIndex: number | null;
  duration: number;
  effect: SceneEffect;
  transition: SceneTransition;
  sfx: string;
  imageUrl: string;
  audioUrl: string;
  sfxUrl: string;
  visualCues?: ClipVisualCue[];
}

export interface StudioPlan { title: string; scenes: StudioScene[]; }
export interface StudioAsset { name: string; url: string; }

const EFFECTS: SceneEffect[] = ['none', 'kenBurns', 'zoom', 'pan', 'zoomOut', 'pulse'];
const TRANSITIONS: SceneTransition[] = ['none', 'fade', 'slideLeft', 'slideRight', 'slideUp', 'slideDown', 'wipeLeft', 'wipeRight', 'zoomIn', 'zoomOut', 'crossfade', 'slide', 'zoom', 'wipe', 'blur'];
function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}
function asString(value: unknown, max = 5000): string {
  return typeof value === 'string' ? value.trim().slice(0, max) : '';
}
export function estimatedDuration(text: string): number {
  const words = text.trim().split(/\s+/).filter(Boolean).length;
  return Math.max(2, Math.min(120, Math.round(((words / 2.7) + 0.5) * 10) / 10));
}
export function draftFromScript(title: string, script: string): StudioPlan {
  if (!script.trim()) throw new Error('Paste a script first.');
  if (script.length > 50000) throw new Error('Script is too long (50,000 characters max).');
  const paragraphs = script.trim().split(/\n\s*\n/).map(s => s.replace(/\s+/g, ' ').trim()).filter(Boolean);
  const chunks: string[] = [];
  for (const paragraph of paragraphs) {
    const sentences = paragraph.match(/[^.!?]+[.!?]+|[^.!?]+$/g)?.map(s => s.trim()).filter(Boolean) || [paragraph];
    let current = '';
    for (const sentence of sentences) {
      if (current && (current + ' ' + sentence).split(/\s+/).length > 40) { chunks.push(current); current = ''; }
      if (sentence.split(/\s+/).length > 75) {
        if (current) { chunks.push(current); current = ''; }
        const words = sentence.split(/\s+/);
        for (let i = 0; i < words.length; i += 40) chunks.push(words.slice(i, i + 40).join(' '));
      } else {
        current = current ? current + ' ' + sentence : sentence;
      }
    }
    if (current) chunks.push(current);
  }
  if (chunks.length > MAX_STUDIO_SCENES) throw new Error('Too many scenes. Shorten the script or combine paragraphs.');
  return {
    title: title.trim() || 'Untitled Story',
    scenes: chunks.map((narration, index) => ({
      id: 'scene-' + (index + 1), title: 'Scene ' + (index + 1),
      narration, visualPrompt: 'Illustrate without written captions: ' + narration.slice(0, 400),
      visualIndex: index, duration: estimatedDuration(narration),
      effect: (['kenBurns', 'pan', 'zoomOut', 'zoom'] as SceneEffect[])[index % 4],
      transition: index === 0 ? 'none' : 'fade', sfx: '', imageUrl: '', audioUrl: '', sfxUrl: '',
    })),
  };
}
export function parseDirectorPlan(input: string): StudioPlan {
  const normalized = input.trim().replace(/^\x60{3}(?:json)?\s*/i, '').replace(/\s*\x60{3}$/, '');
  let data: unknown;
  try { data = JSON.parse(normalized); }
  catch { throw new Error('Invalid JSON. Paste the JSON scene plan from ChatGPT or Gemini.'); }
  if (!isObject(data) || !Array.isArray(data.scenes)) throw new Error('The AI plan must contain a "scenes" array.');
  if (!data.scenes.length || data.scenes.length > MAX_STUDIO_SCENES) throw new Error('Scene count must be between 1 and 80.');
  const scenes: StudioScene[] = data.scenes.map((value, index) => {
    if (!isObject(value)) throw new Error('Scene ' + (index + 1) + ' is not an object.');
    const narration = asString(value.narration, 5000);
    if (!narration) throw new Error('Scene ' + (index + 1) + ' has no narration.');
    const rawIndex = value.visualIndex;
    const visualIndex = typeof rawIndex === 'number' && Number.isInteger(rawIndex) && rawIndex >= 0 && rawIndex <= 1000 ? rawIndex : index;
    const duration = typeof value.duration === 'number' && Number.isFinite(value.duration) && value.duration >= 1 && value.duration <= 300
      ? value.duration : estimatedDuration(narration);
    const effect = EFFECTS.find(x => x === value.effect) ?? 'kenBurns';
    const transition = TRANSITIONS.find(x => x === value.transition) ?? (index === 0 ? 'none' : 'fade');
    // Optional small editorial beats. No new media is generated or assumed.
    const visualCues = Array.isArray(value.visualCues) ? value.visualCues.slice(0, 8).flatMap((cue): ClipVisualCue[] => {
      if (!isObject(cue) || !['hold', 'zoom', 'highlight'].includes(String(cue.kind)) ||
          !['left', 'center', 'right'].includes(String(cue.focus)) ||
          typeof cue.start !== 'number' || typeof cue.end !== 'number' ||
          !Number.isFinite(cue.start) || !Number.isFinite(cue.end) ||
          cue.start < 0 || cue.end > 1 || cue.end - cue.start < 0.06) return [];
      return [{
        kind: cue.kind as ClipVisualCue['kind'], focus: cue.focus as ClipVisualCue['focus'],
        color: ['green','red','yellow','blue'].includes(String(cue.color))
          ? cue.color as ClipVisualCue['color'] : 'yellow',
        start: cue.start, end: cue.end,
      }];
    }) : [];
    return {
      id: 'scene-' + (index + 1), title: asString(value.title, 100) || 'Scene ' + (index + 1),
      narration, visualPrompt: asString(value.visualPrompt, 1200), visualIndex, duration, effect, transition,
      sfx: asString(value.sfx, 100), imageUrl: '', audioUrl: '', sfxUrl: '', visualCues,
    };
  });
  return { title: asString(data.title, 150) || 'Untitled Story', scenes };
}
export function directorPrompt(title: string, script: string, assetCount: number, style = 'stickman'): string {
  const isStickman = /stickman|stick.figure|2D illustration/i.test(style);
  return [
    'You are a professional DIRECTOR for ANY YouTube genre. Work in this project visual style: ' + style + '.',
    'Produce an ORIGINAL, high-retention edit plan. Never assume the genre is psychology.',
    'Break the entire script into concise, meaningful narration scenes; preserve the exact narration sequence and every word (max 80 scenes).',
    'A new SPOKEN BEAT is not necessarily a NEW IMAGE. Reuse the same base art with subtle image motion or tint where it supports the story.',
    'Within any scene, you may add visualCues: an array (max 8) of {"kind":"zoom|highlight|hold","focus":"left|center|right","color":"green|red|yellow|blue","start":0.2,"end":0.5}.',
    'These cues describe fractions of the existing scene duration, 0..1. Zoom and tint alter PRESENTATION, not objects.',
    'A phone screen switching off, body pose changing, hand moving or expression changing requires an illustration variation or editable overlay; cannot be faked with camera zoom.',
    'Prefer 1 original asset plus 2 camera/focus beats over 3 near-identical generated images where possible.',
    'Do not force constant motion. Target meaningful changes of attention around 2–6 seconds in energetic content, but keep stillness when emotionally appropriate.',
    'No invented narration. Do not output audioUrl/imageUrl. Select a 0-based visualIndex for each existing asset when known.',
    'Scene required fields: title, narration, visualPrompt, visualIndex, duration (seconds), effect (none|kenBurns|zoom|pan|zoomOut|pulse), transition (none|fade|slideLeft|slideRight|zoomIn|zoomOut|crossfade), sfx (cue or empty string). visualCues optional.',
    'Uploaded assets: ' + assetCount + '. When assets are not supplied, visualIndex values are provisional, and your prompts are plans, not actual generated images.',
    isStickman ? 'For 2D stick figures: maintain simple, consistent character proportions, outlines, clothing and scene composition. Use ONLY the characters actually specified by the script or supplied channel reference, and never invent extra recurring characters.' : 'Preserve the requested visual style and real subjects/characters; do not introduce any recurring character or documentary claim unless it appears in the source.',
    'Return ONLY JSON: {"title":"Video title","scenes":[{"title":"Hook","narration":"Exact words","visualPrompt":"Shot description","visualIndex":0,"duration":6,"effect":"none","transition":"none","sfx":"","visualCues":[{"kind":"zoom","focus":"left","color":"yellow","start":0.45,"end":0.85}]}]}',
    'TITLE:', title || 'Untitled video',
    'SCRIPT:', script.trim(),
  ].join('\n\n');
}

export function sceneToClips(scenes: StudioScene[], assets: StudioAsset[]): VideoClip[] {
  return scenes.map((scene, index) => ({
    plotName: scene.title, text: '',
    imageUrl: scene.imageUrl || (scene.visualIndex !== null ? assets[scene.visualIndex]?.url : '') || null,
    audioUrl: scene.audioUrl, narrationPlaybackRate: 1.0, duration: scene.duration, index, totalClips: scenes.length,
    imageEffect: scene.effect, transitionType: scene.transition, transitionDuration: 0.5,
    sfxUrl: scene.sfxUrl, sfxVolume: 0.5, visualCues: scene.visualCues || [], studioLayout: true,
  }));
}
export function scenesToSubtitles(scenes: StudioScene[]): Subtitle[] {
  const result: Subtitle[] = [];
  let offset = 0;
  scenes.forEach((scene, sceneIndex) => {
    const words = scene.narration.trim().split(/\s+/).filter(Boolean);
    const groups: string[] = [];
    for (let i = 0; i < words.length; i += 6) groups.push(words.slice(i, i + 6).join(' '));
    const span = scene.duration / Math.max(groups.length, 1);
    groups.forEach((text, i) => {
      result.push({
        id: 'studio-' + sceneIndex + '-' + i, text,
        startTime: Math.round((offset + i * span) * 1000) / 1000,
        endTime: Math.round((offset + (i + 1) * span) * 1000) / 1000,
        position: 'bottom', fontSize: 4.1, color: '#ffffff', backgroundColor: 'rgba(0,0,0,0.68)',
        align: 'center', fontWeight: 700, positionYPercent: 88,
      });
    });
    offset += scene.duration;
  });
  return result;
}
export function durationForNarrationFile(actualSeconds: number): number {
  // Studio preserves the TTS provider's original pacing (1.0x) rather than
  // inheriting Abekyo's historical 1.2x narration speedup.
  return Math.max(1, Math.round((actualSeconds + 0.25) * 100) / 100);
}
