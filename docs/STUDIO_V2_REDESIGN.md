# Production Studio v2 — User-feedback-driven redesign (2026-10-14)

## Problem statement

The initial /studio flow is a useful proof of concept, but the user wants an automation-first production tool, not a crowded version of the legacy Abekyo timeline.

Reported:
1. Legacy advanced editor is confusing; original subtitles vanish, edited scene data is lost on return.
2. Flat caption cards have poor typography. Desired: one phrase/line visible, currently spoken word highlighted in channel accent, bold; reusable channel presets.
3. Too many exposed controls, especially "Import AI scene plan" and separate manual operations that could be combined.
4. Assets could not be reordered after import.
5. Edge TTS is fast but sounds emotionally flat; need pause / speed / seriousness / laugh guidance and line-specific retries.
6. Better AI-directed visual planning, image inspection and asset re-matching using a free vision API.
7. Later: permanent visual overlays (brain, bulb, emoticons), lightweight animated stickers and expressive motion.

## Current interim patches on feat/automation-studio (need Windows testing)
- Fixed unconditional subtitle clearing in VideoEditor on videoUrl changes.
- Editor exits return to /studio; "Save Draft" synchronizes current clips and subtitles to the local Studio draft using lib/studio/editor-bridge.ts. "Exit without saving" intentionally does not persist.
- Added draft hydration guard to prevent blank state overwriting saved localStorage content before load.
- Asset gallery has drag-and-drop reorder, keyboard-friendly previous/next and remove.
- Re-generate a single scene's voice without re-generating all voices.
- Optional "Inspect & match visuals" pilot: server-side Gemini 3.1 Flash-Lite API, user-supplied GEMINI_API_KEY, thumbnails sent to Google only after user click, match suggestions reviewed before applying. 1–40 images; model/quota may reject.
- These features have NOT been verified by running Windows npm build or end-to-end testing.

## UX — one engine, two modes

### Guided mode (default)
1. Channel profile: select existing channel or create new; script input; outline and initial shot list.
2. Visual direction: AI Director (manual ChatGPT Plus/Gemini JSON) appears as "Plan with AI"; advanced JSON import hidden in collapsed details. Optional manual shot-list fallback.
3. Asset workspace: upload PDFs, images, or batches; drag to reorder; thumbnail contact sheets; optional automatic inspection (with consent and API key), confidence per scene, unmatched list.
4. Narration: choose provider + channel voice, delivery profile, rate/pitch, pauses; generate scene by scene with waveform and audition/regenerate at segment level.
5. Review: unified Remotion composition and multitrack timeline (visuals, narration, captions, effects, BGM, stickers). Fast preset switch and overlays, no modal mazes.
6. Export: validation summary, preview, explicit approval, MP4 and saved project.
Each step is resumable and shows completion status, but allows returning to any stage without losing work.

### Quick mode
One dashboard for script + scene plan + assets + voice + music + channel preset. "Generate draft video" runs the same typed pipeline and presents missing-asset/voice warnings rather than silently substituting random imagery. Review remains mandatory before export.

### Show only necessary controls
- One primary action at each stage.
- Details panel for JSON, schema, individual transition options.
- Human-readable titles instead of internal formats (e.g. "Plan with ChatGPT", "Inspect existing artwork", "Create all narration").
- Queue progress and retry/failure summaries.
- No blocking on a free service when manual fallback exists.

## Data architecture

Store a versioned project as its **single source of truth**:
- project metadata, active channel profile ID, original script, source script version;
- scenes identified by stable IDs with script range offsets, director intent, visual assignment (asset IDs, not fragile array positions), motion & effects;
- asset records with permanent IDs, type, actual stored URL, thumbnails, AI description, provenance, any licensing restrictions;
- narration tracks **split into speech beats** with text, voice ID/provider, style/rate/pitch, pause-before/after milliseconds, audio asset, word boundaries;
- captions as timed word tokens with exact audio-clock positions and presentation-preset reference, overridable per line;
- audio and visual layers with start/end and user overrides;
- editable version history + undo and automatic save.
- export recipe and final rendered files.

Persist all edits automatically and atomically. Offer "Save a copy" and JSON project import/export to protect against localStorage quota and automatic deletion of uploads. Migrator converts the current scene-array shape to the new version.

## Subtitle engine

Replace six-word captions based on uniform timing with speech-grounded **word boundaries**. Edge TTS offers --write-subtitles and word timing from WordBoundary events; offset timings must account for legacy 1.2x narration playback. For externally imported audio, use optional free local Whisper Web/WASM when feasible, manual correction, or imported SRT/VTT.

Remotion supports timed caption pages and per-word highlighting. Render a **caption page** (e.g. 4–7 words) and animate its currently spoken word at each frame. Examples:
- **Karaoke**: bold centered line; current word bright accent and subtle scale/pop.
- **Minimal**: clean white type; current word receives accent underline.
- **Cinema**: all-caps stronger weight with soft shadow.
- **Education**: two-line text, keyword highlight, simple motion.
Use channel colors, font, stroke, background, alignment, safe margins, maximum line widths, and vertical placement. Always allow edit/regenerate/re-sync for a caption phrase and all words.

ChannelProfile: { id, name, accentColor, captionPresetId, fontFamily, fontWeight, voiceProvider, voiceId, defaultPace, backgroundMusicPresetId, artworkStyle, recurringCharacters, resolution }. Persist locally; profile changes affect new projects unless user explicitly reapplies presets to an existing video.

## Narration / emotional delivery

Separate verbatim spoken transcript from *delivery metadata*:
SpeechBeat {
 id, text, delivery: { emotion: neutral | curious | serious | amused | emphatic | soft, ratePercent, pitchHz, pauseBeforeMs, pauseAfterMs },
 voiceProvider, voiceId, generatedAudioUrl, wordBoundaries, generationVersion
}

Do NOT place directions such as "[laughs]" into the transcript and assume all providers understand them. Edge TTS supports rate/pitch/volume but does NOT support arbitrary SSML markup; pauses can be implemented with FFmpeg silence insertion, and line-specific re-generation by synthesizing small clips and concatenating. It is not guaranteed to perform laughs, sarcasm or dramatic emotion.

Plan provider abstraction: Edge TTS (fast fallback), Gemini promptable TTS where a free-tier model is accessible (supports stronger delivery control; model availability may change), and manual WAV/MP3 upload. Stable wording/speaker continuity, per-beat audition and *Regenerate this line* without wiping previous successful audio are essential.

## AI Director & visual inspector

No paid LLM API is required for creative direction. ChatGPT Plus/Gemini consumer UI produces typed storyboard JSON via copy/paste; the JSON is not "backend magic" and is the last resort/advanced panel, not main UI.

Optional Gemini developer free-tier API (distinct credentials) handles *only visual inspection and suggestions*:
 script -> shot list -> user supplies or generates visuals -> resize/contact-sheet on local client -> send thumbnails + brief scene descriptions to Gemini -> {image ID, visible content, best scene, confidence} -> validate and display suggestions -> user confirms -> compile to Remotion.
With no key/quotas/offline, manual asset order remains supported. AI suggestions never silently replace approved assignments; do not send original high-res material unnecessarily. Free-tier Gemini inputs may be used to improve the provider's products, subject to account terms.

**API and model access are never guaranteed.** Check rate limits inside Google AI Studio. Use environment variable GEMINI_API_KEY only on server, with a localhost-only route and clear privacy notice.

## Future overlay asset packs
Opt-in branded stickers (light bulb, thought bubble, brain, arrows, icons, particles). Each has animation presets (pop, fade, float, wobble) and timeline position. The AI Director may suggest but user can remove/adjust. Package and provenance of overlays stored in channel profile; avoid excessive ornamentation.

## Development priorities
P0 — save/restore subtitle and scene edits; draft corruption prevention; simple asset reordering; regenerate a single scene; test free vision path. Already coded in current interim branch, pending tests.
P1 — versioned persistence and fresh Studio timeline; remove legacy editor dependency; guided/quick entry modes; saved per-channel profiles.
P2 — genuine word-aligned karaoke caption engine with presets and saved styles; reusable audio beats; line-level regeneration and pauses.
P3 — multi-provider expressive narration, free-tier Gemini TTS and failover; visual inspector robustness (batching, scene IDs, missing-image prompts).
P4 — reusable overlay library, illustrative animation presets and other optional storytelling assets.

## Acceptance tests for next real-user pass
1. Enter Studio with a 4-scene script, upload/reorder images, generate voices, save, reload page: no loss.
2. Open advanced editor: caption track visible; change cue position/text; save and return to Studio; preview and export use edited cues.
3. Reorder/delete images: preview assignments reflect intended order; no invalid index crash.
4. Regenerate scene 2 voice: scenes 1,3,4 audio URLs unchanged; timing updates; captions kept/re-synced.
5. Opt-in Gemini vision: with a valid free API key get suggestions; without key clear non-destructive error and manual fallback. No raw key appears in browser payloads.
6. No hidden paid call; all vendor calls opt-in.
7. Confirm narration audio and subtitles in finished MP4 (not merely Player preview).
