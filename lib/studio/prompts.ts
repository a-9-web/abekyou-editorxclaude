/** Pure external AI prompts. Visual batch size counts generated images AND sub-scene variations. */
export const VISUAL_STYLE_OPTIONS = [
  { id: 'stickman', label: 'Stickman (Minimalist)' },
  { id: 'documentary', label: 'Documentary / Archival Realism' },
  { id: 'flat-2d', label: '2D Flat Modern Illustration' },
  { id: 'oil-painting', label: 'Cinematic Oil Painting' },
  { id: 'dark-noir', label: 'Dark Noir Graphic Novel' },
  { id: 'custom', label: 'Custom Style' },
] as const;
export type VisualStyleId = typeof VISUAL_STYLE_OPTIONS[number]['id'];
export type SceneBatchSize = number | 'all';
export interface PromptBuildInput {
  title: string;
  script: string;
  visualStyle: VisualStyleId | string;
  customStyle?: string;
  batchSize: SceneBatchSize;
  existingVisuals?: Array<{ index: number; name: string }>;
  existingScenes?: Array<{ title: string; narration: string; visualPrompt?: string; visualIndex?: number | null }>;
}
export function normalizeBatchSize(value: unknown): SceneBatchSize {
  if (value === 'all' || value === 'All') return 'all';
  if (typeof value === 'number' && Number.isSafeInteger(value) && value > 0 && value <= 1000) return value;
  if (typeof value === 'string' && /^[1-9]\d{0,3}$/.test(value) && Number(value) <= 1000) return Number(value);
  return 20;
}
export function normalizeVisualStyle(value: unknown): VisualStyleId {
  if (value === 'cinematic-realistic') return 'documentary';
  if (value === 'educational-graphics' || value === 'anime') return 'flat-2d';
  return VISUAL_STYLE_OPTIONS.find(option => option.id === value)?.id ?? 'stickman';
}

const BIBLES: Record<Exclude<VisualStyleId,'custom'>, string> = {
  stickman: [
    'CANONICAL PRIMARY CHARACTER BIBLE: minimalist stickman. CLEAN WHITE OVAL HEAD; EXACTLY THREE SHORT BLACK HAIRS on top; stable expressive eyes/mouth and posture; ONE DISTINCT LOCKED HOODIE COLOR (choose a fixed hex value and reuse every batch); BLACK STICK ARMS AND LEGS with identical thickness, stable body and head proportions; identical shoe shape. NEVER invent new hair, clothes, limbs or face.',
    'SIDE CHARACTER BIBLE: each recurring side character has a unique ID, contrasting locked hoodie color, distinctive head/accessory silhouette, and precisely defined stick-limb dimensions. Never exchange character identity between slides.',
    'VISUAL STYLE: clean minimalist 2D vector-like illustration, fixed outline weight, subtle flat/pastel backgrounds, uncluttered props, consistent horizon, restrained soft shadows, 16:9 landscape, same camera framing for continuity variations.',
    'Locked environment: floor plane, furniture, wall/window geometry, phone position, character scale, prop palette and lighting direction. Never re-render unrelated elements when only one tiny action changes.',
  ].join('\n'),
  documentary: [
    'DOCUMENTARY SUBJECT BIBLE: preserve identity, age, costume, hairstyle, buildings, objects, geography, historical era, real-world chronology, material culture and period consistency. Distinguish an illustrative reconstruction from actual archive evidence. Never invent documentary proof or fabricated period labels.',
    'CINEMATOGRAPHY: choose one repeatable documentary lens family (35/50mm suggested), camera height, natural depth-of-field, restrained grain profile, honest skin/material textures and stable perspective per location.',
    'COLOR & LIGHT: restrained, naturalistic tonal palette; fixed color temperature, motivated sunlight/windows/practical lights, consistent shadow direction. Sepia/monochrome only if historically and editorially justified.',
  ].join('\n'),
  'flat-2d': [
    '2D MODERN FLAT BIBLE: crisp geometric anatomy, rounded shape language, consistent outline width, accurate recurring subject shapes, identical wardrobe IDs, stable icon vocabulary and fixed orthographic or gentle isometric projection.',
    'PALETTE & LIGHT: lock 5–7 complementary hex colors, readable contrast, exact gradient/shadow limits and fixed light direction. Minimal texture, no accidental 3D/photographic style drift.',
    'ENVIRONMENT: fixed scene grids, furniture silhouette, visual hierarchy and safe 16:9 framing; paired images retain every background and subject position except the explicitly named micro-action.',
  ].join('\n'),
  'oil-painting': [
    'CINEMATIC OIL PAINTING BIBLE: fixed painting medium, canvas grain, brushstroke scale, impasto density, glazing method, painterly edge softness, palette and focal contrast for all 16:9 frames.',
    'SUBJECT: maintain consistent anatomical proportions, faces, costumes, props, architecture, time period and silhouettes. Never swap historical era or recurring character identity.',
    'LIGHT: cinematic motivated key/fill/rim direction, fixed warm/cool interplay, volumetric depth, stable horizon and composition across micro-variations; change only the physical state explicitly requested.',
  ].join('\n'),
  'dark-noir': [
    'DARK NOIR GRAPHIC NOVEL BIBLE: cohesive 16:9 single-panel composition (never a page grid), ink-heavy contours, fixed hatching/stippling density, high-contrast shadow masses and tightly restrained accent colors.',
    'SUBJECT: preserve identifying character silhouette, coat/gloves/hair details, facial landmarks, props, anatomy and era; lock the lighting geometry and camera lens angle for continuity shots.',
    'ATMOSPHERE: motivated dramatic window/streetlamp/backlight, fixed wet street/rain/fog only when narratively present, no random labels, speech bubbles or added panel borders.',
  ].join('\n'),
};
function styleBible(style: VisualStyleId, custom: string) {
  return style === 'custom'
    ? 'CUSTOM VISUAL BIBLE (user rules are binding):\n' + (custom.trim().slice(0,6000) || '[Define your medium, subject specifications, exact palette, framing, historical era, lighting and continuity constraints before generation.]')
    : BIBLES[style];
}
const CONTINUITY = [
  'LOCKED CHARACTER & STYLE BIBLE: Write once, reproduce verbatim and independently inside EVERY later batch. Establish all recurring character/subject IDs, permanent appearance, outfit colors, proportions, objects, palette hex codes, lens/brushwork, era, lighting, perspective, camera framing, horizon, background layout and 16:9 canvas dimensions.',
  'SCRIPT-FIRST PACING: for any static frame that would otherwise remain unchanged through 8–10 seconds, plan perceivable visual beats at natural commas, pauses, action shifts and clause boundaries, typically every 2–3.5 seconds. This is a quality guideline, not an instruction to generate pointless art or cut during intentional stillness.',
  'SUB-SCENES: Scene 1 is the BASE, Scene 1(i), Scene 1(ii), Scene 1(iii), etc. are corresponding physical micro-variations. The background, camera coordinates, identities, lighting, furniture, perspective, wardrobe and scale remain LOCKED. Change ONLY the named object state or tiny action. Reuse the preceding image as reference whenever editing tools allow it; text-only prompts cannot promise pixel-identical output.',
  'EXAMPLE: Break the loop today. Close the phone, take the uncomfortable first step, and lock in. Scene 1 = person looking at phone; Scene 1(i) = SAME frame, phone screen is now OFF; Scene 1(ii) = SAME setting, character sets phone down and stands; Scene 1(iii) = SAME continuing setting, foot takes first step. No unrelated image or invented movement.',
  'DISTINGUISH GENERATION FROM EDITING: A zoom, pan, left/right focus, green/red tint, simple highlight or hold on the SAME image requires NO new asset index. A phone physically turning off, a face changing expression or hand reaching for an object DOES require a new matching frame or editable overlay.',
  'EXAMPLE: one original image shows TWO paths, mountain versus comfortable cushion/bed. Focus/green highlight the mountain during its phrase and red-highlight/zoom the cushion during its phrase using the SAME image; no new image needed.',
  'A genuinely new setting, subject, time of day or establishing composition may justify a new BASE scene. Do not force a scene change every two seconds or invent art for filler.',
  'GLOBAL INDICES: assign each actually requested IMAGE (base or physical variation) a stable ZERO-BASED global visual index. Image batches never reset index to zero. Editorial actions reusing the same art do not consume an index.',
].join('\n\n');
const IMAGE_FORMAT = [
  'MANDATORY OUTPUT FORMAT:',
  'CHARACTER & STYLE BIBLE (Keep 100% identical across all batches):',
  '[Detailed canonical subject descriptions, fixed style, palette, textures, lighting, lens, era, costume, backgrounds and 16:9 composition.]',
  '--- BATCH 1 (Generate [N] Slides | Global Visual Index 0 to [N-1]) ---',
  'Global Index 0 | Scene 1 (Script beat: "[exact opening words]"):',
  '[Full base scene composition, setting, subject pose, props, camera framing, style and lighting.]',
  'Global Index 1 | Scene 1(i) (Script beat: "[next exact clause]"):',
  'USE SCENE 1 EXACT COMPOSITION & BACKGROUND. Change ONLY: [single physical action]. Use global index 0 as visual reference.',
  'Global Index 2 | Scene 1(ii) (Script beat: "[next exact clause]"):',
  'USE SCENE 1(i) EXACT COMPOSITION & BACKGROUND. Change ONLY: [single physical action]. Use global index 1 as visual reference.',
  'Global Index 3 | Scene 2 (Script beat: "[next genuinely new location/idea]"):',
  '[New base scene composition only when justified.]',
  'FOR EVERY GLOBAL INDEX include: TYPE=base|variation; REFERENCE_INDEX=null|integer; SCRIPT_BEAT_EXACT; ESTIMATED_DURATION_SECONDS; DETAILED_IMAGE_PROMPT; UNCHANGED_ELEMENTS; NEW_CHANGE_ONLY.',
  'EDITORIAL ACTIONS / NO NEW IMAGE: [exact clause] + [existing global index] + [hold|zoom|highlight], focus left|center|right, and optional green|red|yellow|blue accent.',
  'SLIDE/PRESENTATION RULE: Render each generated frame as ONE separate 16:9 slide in strict sequential global-index order. No skipped, merged or collaged sub-scenes; never print indexing or captions on the art.',
  'State clearly which images were actually generated and which remain text-only proposals. If generator capacity is below N, STOP and request next batch; never falsely claim completed slides.',
].join('\n\n');

export function buildAssetGenerationPrompt(input: PromptBuildInput): string {
  const style = normalizeVisualStyle(input.visualStyle);
  const batch = normalizeBatchSize(input.batchSize);
  const label = VISUAL_STYLE_OPTIONS.find(x => x.id === style)!.label;
  const requested = batch === 'all' ? 'ALL required visual frames (including sub-scene variations)' : String(batch);
  const range = batch === 'all' ? '0 through the last actually required frame' : '0 to ' + (batch - 1);
  const hints = input.existingScenes?.length ? input.existingScenes.map((s,i) => (
    'Existing editor scene ' + (i+1) + ': ' + s.title + ' | narration="' + s.narration + '" | visual="' + (s.visualPrompt||'not specified') + '"'
  )).join('\n') : 'No drafted scenes yet. Derive proposed beats from the whole script.';
  return [
    'MASTER ASSET GENERATION — FILM-PRODUCTION DESIGNER & CONTINUITY SUPERVISOR',
    'You are directing visual assets for any documentary, explainer, narrative or custom video genre. Never assume a psychology topic, character, location or historical period that the user has not supplied.',
    'PROJECT: ' + (input.title.trim() || 'Untitled Video'),
    'STYLE: ' + label,
    'VIDEO FORMAT: Consistent 16:9 landscape images; no watermarks, text labels or presentation-style title slides unless the script demands them.',
    'BATCH SIZE: ' + requested + ' TOTAL GENERATED FRAMES (counts both base images and physical sub-scene variations).',
    'THIS BATCH GLOBAL INDEX RANGE: ' + range + '.',
    batch === 'all'
      ? 'ALL option: determine and declare the total number of legitimately necessary images before producing them. Respect external generation tool limits and never pretend images were made if only prompts were returned.'
      : 'Generate EXACTLY ' + batch + ' ordered visual instructions / slides in this batch when the script genuinely requires them. If fewer are warranted, say so rather than padding. If more are needed, continue in later batches with the SAME locked bible and NEXT sequential global index.',
    'PREPRODUCTION: read entire script, note locations, subject IDs, recurring props, sound/emotional changes, natural clauses and approximate narration duration. Plan establishing shots and continuity groups before creating assets.',
    'STRICT STYLE BIBLE FOR THIS PROJECT:',
    styleBible(style, input.customStyle || ''),
    CONTINUITY,
    'PER-ASSET GENERATION REQUIREMENTS: repeat explicit relevant canonical character/subject identity, precise posture/gesture, object state, background composition, camera placement, lighting, palette, lens/brushwork, texture, 16:9 crop and continuity lock. Make prompts self-contained so another generator can reproduce them with the referenced image.',
    'CONSISTENCY & SAFETY: never change a character hoodie color/hair count, introduce accidental hands/limbs/text/logos or fabricate historical evidence. Distinguish historically grounded archival footage from synthetic reenactments.',
    'MANDATORY STRUCTURED RESPONSE:',
    IMAGE_FORMAT,
    'EXISTING SCENE HINTS (NOT MORE AUTHORITATIVE THAN ORIGINAL SCRIPT):', hints,
    'COMPLETE SOURCE SCRIPT (QUOTE BEATS VERBATIM):', input.script.trim() || '[PASTE SCRIPT HERE]',
    'START: print the locked Bible then indexed shot/variation list. Generate the actual N slides if your interface can do it; otherwise provide exact generation-ready prompts and be transparent.',
  ].join('\n\n');
}

export function buildProDirectionPrompt(input: PromptBuildInput): string {
  const style = normalizeVisualStyle(input.visualStyle);
  const batch = normalizeBatchSize(input.batchSize);
  const label = VISUAL_STYLE_OPTIONS.find(x => x.id === style)!.label;
  const assets = input.existingVisuals?.length ? input.existingVisuals.map(a =>
    'Global Index ' + a.index + ': ' + a.name).join('\n') : 'NONE. Image indices are only proposed until you actually inspect and upload artwork.';
  const hints = input.existingScenes?.length ? input.existingScenes.map((s,i) =>
    'Scene ' + (i+1) + ' | narration="' + s.narration + '" | index=' + (s.visualIndex ?? 'none') + ' | visual=' + (s.visualPrompt || 'not specified')
  ).join('\n') : 'No scenes imported yet. Draft the final complete plan from script.';
  return [
    'PRO DIRECTION ENGINE — EXACT NARRATION → EDITORIAL SHOTS → STUDIO JSON',
    'ACT AS an expert film director, cinematic editor, continuity supervisor, retention-aware storyteller and AI storyboard director for ANY genre. Produce EXECUTABLE scene guidance, not generic advice.',
    'PROJECT: ' + (input.title.trim() || 'Untitled Video'),
    'LOCKED STYLE: ' + label,
    styleBible(style, input.customStyle || ''),
    'ARTWORK BATCH CAP: ' + (batch === 'all' ? 'ALL genuine visuals' : batch + ' generated slides') + ' including base and variations. This does NOT mean limit the number of spoken clauses to ' + String(batch) + '.',
    'SOURCE SCRIPT IS IMMUTABLE: every scene.narration must be a VERBATIM contiguous passage. Preserve all spoken words in exact order with no invented/deleted/repeated narration; joining the scene narration entries with spaces must reproduce the script modulo whitespace.',
    CONTINUITY,
    'BEAT ALLOCATION: identify short audible clauses (often 2–3.5 seconds), natural punctuation pauses and action/state changes; maintain meaningful stillness where appropriate. A 10-second phone example may involve a base plus three consecutive sub-scene variants but avoid pointless extra art.',
    'INDEX RULE: visualIndex is a ZERO-BASED GLOBAL image number, never the batch-local slide position. Base Scene 1 and Scene 1(i)/Scene 1(ii) must each reference an actual distinct variation frame ONLY if generated. If simply zooming/highlighting one image, re-use its SAME visualIndex.',
    'PRECISE COMPATIBILITY: Studio importer accepts 1–80 scenes per JSON plan (one complete JSON, not appended batches). Allowed effect=none|kenBurns|zoom|pan|zoomOut|pulse. Allowed transition=none|fade|slideLeft|slideRight|zoomIn|zoomOut|crossfade. duration is an estimated real number from 1 to 300 seconds. sfx is a short optional cue for locally supplied sounds, not a fabricated URL.',
    'REAL EDITORIAL BEATS: visualCues is optional; each item kind=hold|zoom|highlight, focus=left|center|right, color=green|red|yellow|blue, start/end are normalized fractions of THAT scene (0<=start<end<=1; each cue at least 0.06 duration). Maximum 8 per scene. This renderer cannot target exact object masks or animate body parts.',
    'EXAMPLE: one base artwork of two diverging paths; mountain clause = subtle zoom/highlight toward mountain side, green; comfort-bed clause = right/left focus and brief red accent. Reuse existing index; do NOT invent a new image for color changes.',
    'PHYSICAL ACTION: phone screen turning off, stickman standing, hand moving or face changing requires ACTUAL matched artwork variation (new index). Include detailed reference-and-change-only instructions in visualPrompt. Do not fake physical action with pan or zoom.',
    'CAMERA GRAMMAR: shot motivation, shot scale, readable contrast, intentional static holds, restrained motion and clean punctuation cuts. Limit unnecessary fades, whooshes or decorative animation. Never force a change without a meaningful beat.',
    'ASSET INSPECTION: if actual images are uploaded to this chat, VISUALLY INSPECT each numbered asset and match by content. If only filenames are listed, do not claim to have inspected contents; indices are provisional. Describe truly missing art in visualPrompt.',
    'COPY THE COMPLETE PRO-DIRECTION PROMPT into the external AI chat; this prompt changes when the global style or image batch size changes.',
    'DO NOT OUTPUT explanations, markdown fences, provider keys, extra JSON properties or unused asset URLs. Return exactly this Studio-import-compatible JSON structure:',
    '{"title":"Actual Video Title","scenes":[{"title":"Scene 1 | Base","narration":"Exact opening clause.","visualPrompt":"Detailed base-frame composition, camera, appearance and continuity instructions.","visualIndex":0,"duration":3,"effect":"none","transition":"none","sfx":"","visualCues":[]},{"title":"Scene 1(i) | Micro-variation","narration":"Exact following clause.","visualPrompt":"Use Global Index 0 composition exactly; change ONLY the physical state; matching image must exist at global index 1.","visualIndex":1,"duration":2.8,"effect":"none","transition":"none","sfx":"","visualCues":[]}]}',
    'FINAL AUDIT BEFORE ANSWERING: script coverage, valid global indices, plausible durations, ≤80 scenes, same character and prop identity, consistent camera/background for variations, only supported visualCues, meaningful sound effects only.',
    'ASSETS CURRENTLY AVAILABLE IN STUDIO (not proof of image content):', assets,
    'CURRENT EDITOR SCENE HINTS:', hints,
    'COMPLETE IMMUTABLE SCRIPT:', input.script.trim() || '[PASTE SCRIPT HERE]',
    'OUTPUT VALID JSON ONLY. If the prompt requests more than 80 Studio scenes, condense beats by reusing timed visualCues instead of generating invalid JSON.',
  ].join('\n\n');
}

/** Compact follow-up for the SAME AI conversation after asset batches were generated. */
export function buildStoryboardBreakdownPrompt(input:PromptBuildInput, storyboardInstructions:string):string{
  const indexed=(input.existingVisuals??[]).map(asset=>'#'+asset.index+' '+asset.name).join('\\n')||'No images uploaded yet — use null for missing images.';
  return [
    'STORYBOARD BREAKDOWN — continue this SAME AI chat thread and reuse its locked characters, style bible and global visual indices.',
    'Return ONLY one valid JSON object. Do not add markdown, explanations or commentary.',
    'Format: {"title":"Video title","scenes":[{"title":"Scene 1","narration":"Verbatim spoken words","visualIndex":0,"visualPrompt":"Action and framing","effect":"kenBurns","transition":"none","sfx":""}]}',
    'Each narration must be copied VERBATIM from the supplied script in sequential spoken order. Split only at meaningful visual beats; do not discard or invent words. A new image index is required ONLY for an actual image change. Zooms and other digital camera effects can reuse an existing index.',
    'For missing art, put visualIndex:null. Never hallucinate an uploaded image. Use transition:"none" for continuous micro-actions.',
    'Custom storyboard direction: '+storyboardInstructions.slice(0,6000),
    'Available uploaded global images (zero-based):\\n'+indexed,
    'PROJECT TITLE:\\n'+input.title,
    'RAW NARRATION SCRIPT:\\n'+input.script,
  ].join('\\n\\n');
}
