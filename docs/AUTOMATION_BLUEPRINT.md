# Automated Video Production — Product Blueprint

## Product goal
Script-first, locally operated YouTube production tool. The existing Abekyo editor is a fallback review interface and Remotion export engine, not the homepage workflow.

## Constraints
- No paid API required; Windows 11 / 16 GB RAM; no local LLM requirement.
- User may import Gamma, ChatGPT, or Gemini PDFs and individual PNG/JPEG/WebP images.
- AI Director initially supports structured JSON pasted from ChatGPT; provider integrations are optional and must not require an API key.
- Never claim AI-generated content guarantees YouTube monetization.
- User must approve before exporting.
- Retain upstream MIT license and attribution.

## Main workflow
1. Create Project: script, 16:9 format, target duration, voice, character style.
2. AI Director: produce a validated scene plan (script segment, visual prompt, optional media filename, estimated duration, animation, transition, SFX, subtitle policy).
3. Assets: import PDF pages or images; match scenes by explicit ordering or filenames; flag unmatched scenes.
4. Narration: support uploaded WAV/MP3 first, optional locally installed edge-tts/FFmpeg process with user opt-in; align clips with measured audio durations.
5. Assemble: convert plan to existing VideoClip[]; set text, imageUrl, duration, imageEffect, transitionType; store project.
6. Preview: show missing assets, missing narration, duration mismatches; allow manual overrides.
7. Export: user-approved Remotion MP4.

## Milestones and acceptance tests
### M1 Script-first project creator
- New /studio route with script textarea, project title, asset picker, Create Draft.
- Generates deterministic draft scene list with editable text and placeholder duration.
- Persist scene plan locally or in project state; no export until user review.

### M2 Director JSON
- JSON schema with strict validation, max scenes, safe durations and supported effects.
- Copyable ChatGPT prompt and import JSON panel.
- Deterministic fallback when no model available.
- Unit tests for valid, malformed, and unsafe plans.

### M3 Visual matching
- Mixed PDF/image importer integrated into Studio.
- PDF page order preserved; per-scene asset assignment; unmatched asset warnings.
- Large file/page limits and meaningful progress feedback.

### M4 Voiceover
- Import narration per scene or full track.
- Optional local TTS service behind explicit configuration; no API billing.
- Use real audio duration for timing, not guessed speech speed.

### M5 Automatic assembly
- Map approved scenes to VideoClip[] and subtitles.
- Motion presets (Ken Burns, pan, zoom) and transitions from director plan.
- Preview warnings for missing media.

### M6 Sound and export
- BGM and SFX library with license-aware sources and ducking.
- Final approval gate before MP4 render.
- End-to-end Windows tests.

## Architecture guidance
- Keep scene plan independent from VideoClip, then compile to existing VideoClip model.
- Keep existing editor at /video-edit as an advanced mode.
- Put production wizard at /studio and make it primary navigation once stable.
- Avoid requiring remote LLM APIs, automated Gamma browser interaction, or unlicensed asset downloads.
