# Automation Studio: Windows test guide

## What this branch implements
- New /studio script-first production dashboard.
- Copy AI Director prompt into ChatGPT Plus or Gemini, import its JSON reply (no paid LLM API).
- Draft scenes locally if you want to skip the AI Director.
- Gamma / ChatGPT / Gemini PDF pages and individual image uploads in order.
- Match images to scenes by index or manually adjust each scene.
- Voice for each scene using optional edge-tts running on your Windows machine (requires Internet; sends narration text to the Edge speech service), or upload audio.
- Recompute each scene length from the measured voice-file duration at the clip's narrationPlaybackRate (Studio defaults to natural 1.0x).
- Edge TTS returns real per-word SRT boundaries from the generated MP3. Studio groups up to six words into each caption line, with precise active-word highlighting. Other speech providers / uploads fall back to estimated six-word timing.
- Apply camera motion / transitions and match uploaded sound effects by cue name.
- Background music at a reduced level while voice is speaking.
- Remotion preview; require explicit approval before 1080p export.
- Advanced edit mode remains available.

## Install and test (Windows PowerShell)
    git fetch origin
    git switch --track origin/feat/automation-studio
    npm install
    npm run build
    npm run test
    npm run dev

Open http://localhost:3000/studio.

To enable local TTS, separately run:
    python -m pip install --upgrade "edge-tts==7.3.1"
    python -m edge_tts --voice en-US-GuyNeural --text "Test voice." --write-media test-voice.mp3

If Python is not on PATH, configure EDGE_TTS_PYTHON in .env.local to the absolute path of your Python executable and restart the dev server. Edge TTS is an unofficial online service that may become unavailable. The option to upload existing MP3/WAV narration works without Edge TTS.

## Walkthrough
1. Paste a short script in the first panel; create local draft scenes.
2. Use "Copy AI Director prompt" and paste in ChatGPT Plus or Gemini. Ask for raw JSON. Paste the returned JSON into the app.
3. Upload a Gamma PDF (or other PDF) and/or PNGs. Check ordering.
4. Generate narration (or upload one narration audio file for each scene). Check that scene durations update.
5. Optionally upload BGM and named SFX files, such as whoosh.wav.
6. Inspect the storyboard, change any assignment/effect/transition.
7. Preview video and listen. Tick explicit approval before exporting.
8. Click Export MP4; check your Windows Downloads folder.

## Expected limitations
- ChatGPT Plus/Gemini subscriptions do NOT give this local app automatic API access. Transferring JSON and generated images is manual.
- Flat PDF pages are images; animated camera movements are supported, not puppet-style limb animation.
- Narration generated through Edge TTS supports timed per-word highlighting. Manually uploaded narration and unsupported/malformed boundary data fall back to estimated six-word captions; this is not audio transcription or forced alignment for other providers.
- No unlicensed automatic music/SFX harvesting and no built-in cloud image-generation integration.
- Only localhost can access Edge TTS endpoint; it requires Internet.
- Files stored in public/uploads are temporary and subject to existing retention cleanup. A saved studio draft may point to files cleaned up after a long idle period.
- Sound effects begin at scene start; more advanced per-beat cues and fades are future work.
- Existing render limits, upload safety checks and MIT attribution remain in effect.

## Troubleshooting
- PDF import error: install dependencies with npm install on the parent feature branch if package lock is out of sync; inspect browser console.
- Voice error "No module named edge_tts": install module using the same Python configured for the dev server.
- Blank preview: ensure each scene has a matched uploaded asset, check that the server is still running, and refresh.
- MP4 fails: run npm run build, check terminal, then retry. First Remotion render may download Chromium.
- Do NOT merge if npm build or tests fail. Send the complete error log.


## Voice generation: diagnosing HTTP 503
The Studio has a "Test voice" button beside "Generate all narration". Always try that first.
If the route returns HTTP 503, the UI now includes a more specific error category
(Python missing, package missing, speech service rejected the request, no audio,
network, certificate problem, time-out, or unknown).

Check Python independently in Windows PowerShell:

    python --version
    python -m pip show edge-tts
    python -m edge_tts --voice en-US-GuyNeural --text "Hello, this is a test." --write-media test-voice.mp3

If the standalone command fails, its traceback is the best clue. Edge TTS uses
an unofficial online speech service. Installation alone does not guarantee
the remote service is reachable. You may upload narration audio manually if
that service is unavailable.

If the standalone command succeeds but Studio fails, restart npm run dev and
test using the dedicated button; check the selected Python via:

    python -c "import sys; print(sys.executable)"

For non-default Python paths set EDGE_TTS_PYTHON to this path in .env.local.

IMPORTANT: The server intentionally does NOT print the raw Python execFile
command or unredacted stderr, since the command contains the complete script.
The diagnostic response only contains a safe category and next steps.

## Remotion license console notice
The browser may print a license acknowledgement notice. This is separate from
HTTP 503 and does not block the renderer. Review the Remotion license and FAQ:
https://www.remotion.dev/docs/license/faq
The Remotion Player acknowledgeRemotionLicense prop only hides that notice;
it does not grant permission to use the library. Use it only after reviewing
and acknowledging the applicable license.

## October 14 user-test improvements
- The original Abekyo editor plays narration at 1.2x, which noticeably changes
  pace. Studio clips now explicitly render with narrationPlaybackRate: 1.0;
  unspecified-rate legacy clips now default to 1.0x as well, so legacy projects
  that relied on an implicit 1.2x rate should explicitly set narrationPlaybackRate: 1.2.
  Newly generated Studio scene durations match measured narration audio plus 0.25s.
- Asset order: besides drag & drop and arrow controls, select a target number (#)
  directly in the asset thumbnail to move an image from position 11 to 1 at once.
- Edge-based word highlighting and a Studio accent-color picker are now available, but fully reusable channel caption presets, emotional speech JSON, and a new native Studio timeline still need development.

## Rendering failures: what a reference code means
A message such as "Render failed. Reference: abc12345" is not a diagnosis.
The /api/render endpoint logs the real error (Chromium, bundler, FFmpeg,
local-file asset, codec, etc.) in the terminal running npm run dev, under a
line of the form "[render:abc12345] render failed".

To debug, reproduce once, then look for the matching reference in the local
server terminal, and share the error and relevant stack (without credentials).
The two old reference numbers cannot reveal their root causes without those
server logs. They may be different renders of the same failure.

Export has independent code paths from Next.js npm run build; a clean build and
test suite do NOT imply Chromium/Remotion/FFmpeg has rendered a complete MP4.


## Phase 1 Task 3 — Edge word-boundary captions
- Edge TTS 7.2+ removed the CLI --words-in-cue flag and defaults to sentence
  boundaries. Studio invokes scripts/edge_word_tts.py instead, using the official
  Python package's Communicate(boundary="WordBoundary") stream, producing MP3
  and a temporary per-word SRT from the SAME speech generation request.
  The temporary SRT is parsed server-side; only [{word,startMs,endMs}] is
  returned alongside the generated audio URL.
- The temporary SRT is deleted in both success and failure paths. Old audio
  references are retained, so old Studio projects remain compatible.
- Real captions are shown only when every word agrees with the scene narration,
  timestamps are sane, and wordTimingsAudioUrl matches the current MP3 URL.
  Otherwise the UI generates older estimated six-word captions automatically.
- Each visible line contains up to six timed words; the word currently being
  spoken appears bold and in Studio's chosen accent color. A caption's timing
  and each word's timing are both relative to the composition clock.
- Accent color is stored in the Studio draft. Changes affect auto-generated
  captions; manually edited subtitle overrides keep their own styling until
  restored to auto-generation.
- In the legacy advanced editor, existing word-aligned subtitle metadata
  travels with the subtitle objects. Editing clip audio independently without
  regenerating narration can make earlier metadata stale; if that happens,
  regenerate the scene's voice or clear overrides and rebuild subtitles.

Test locally:
    git pull --ff-only
    npm run build
    npm run test

Then generate Edge narration for a short scene, view the MP4 preview and confirm
highlighting follows speech, and export a short MP4. No externally hosted API
quality is claimed from unit tests alone.


To test the exact word-level Python bridge independently on Windows:
    python scripts/edge_word_tts.py --help
    python scripts/edge_word_tts.py --voice en-US-GuyNeural --text "Break the loop today." --write-media test-words.mp3 --write-subtitles test-words.srt

The traditional python -m edge_tts smoke test is still useful for connectivity,
but it does not request WordBoundary events in recent CLI versions.


## Phase 2 Stage 3 — Production voice engines (Gemini, Kokoro, Edge)

Section 2 offers Gemini 3.8 Flash TTS, Kokoro 82M, and Edge-TTS.
The selected provider is used for Generate All Scenes Audio and each Scene
Assembly card's Regenerate Voice button.

Gemini 3.8 Flash TTS requires GEMINI_API_KEY in .env.local.
The /api/studio/voice-gemini-production route uses the Interactions API,
passes expressive voice delivery as NON-SPOKEN speech_metadata, validates
real WAV PCM, and returns its true audio duration. Account/API quota, access
and price are not guaranteed. Full project synthesis runs sequentially
with an eight-second gap between requests.

Kokoro 82M uses kokoro-js, a Node CPU q8 ONNX model. Run npm install after
pulling the update and commit the new package-lock.json to the branch.
The first inference downloads onnx-community/Kokoro-82M-v1.0-ONNX,
which requires internet. Subsequent generation can use the cached
weights and runs locally, without an NVIDIA GPU or cloud TTS service.
The worker starts for each scene and may run slowly on a modest CPU
(allow several minutes). Voices: af_heart, am_adam, am_michael, bf_emma.

Edge-TTS retains existing Python WordBoundary synthesis. Edge is a
zero-cost online speech service, NOT a truly offline fallback.

Each scene's generated WAV/MP3 stays under public/uploads/audio/.
Regenerating resets prior audio trim/playback rate, updates the measured
full-take duration, and preserves the scene's visualIndex, visualCues,
transition, artwork and pending variation slots. Other scenes are unchanged.
Old files remain available to other projects and the existing media retention
mechanism will eventually remove them.

ALIGNMENT: Edge provides actual acoustic word intervals.
Gemini and Kokoro do not expose word-boundary intervals in this API;
the app estimates timing from text length and punctuation, tags it as
wordTimingSource=estimated, and labels it as such. Precise non-Edge
word alignment would need a future forced-alignment engine.

Windows smoke test:
  git pull --ff-only
  npm install
  npm run build
  npm run test
  npm run dev

Generate one scene with each provider, inspect playback and measured
duration; generate all scenes sequentially, regenerate just scene 2 and
check that scenes 1 and 3 have unchanged audio URLs, visual effects and
visual assignments. Export an MP4. CI unit tests mock both the remote
TTS response and the Kokoro inference worker, so real provider availability
and target-hardware latency must be verified separately.


## Phase 2 Stage 4 — Zero-shift channel captions and final approval

- src/TimeBasedSubtitle.tsx now reserves every word's HEAVY/BOLD width
  with an invisible aria-hidden span in the same inline-grid cell as
  the visibly spoken word. The outer word element never changes font,
  width or scale. The visible text alone uses scale(1.06), accent color
  and preset-specific highlighting. Non-word-boundary fallback text
  still displays normally.
- Section 5 has four channels: Channel Highlight, Clean Minimal
  Documentary, High-Retention Pop Box, and Hormozi / Impact Karaoke.
  Controls adjust preset, active-word color, base text color,
  height-relative font size and background/box opacity.
- Save as Channel Default stores the normalized settings under
  abekyo.studio.subtitle.channel-default.v1 in localStorage and
  loads them on fresh or reset projects. Existing Studio projects
  retain their project-specific settings, with older accent-only
  projects migrated safely. All six original Abekyo editor presets
  remain available in the legacy editor.
- Both 720p Remotion Player preview and the MP4 renderer consume the
  exact same styled subtitle objects, scene audio, image assignments
  and visualCues. The preview has a lightweight 720p canvas;
  exporting at 1080p uses proportionally larger composition pixels.
  Verify the output visually at both resolutions before publication.
- Section 6 displays total project duration, visual coverage,
  scene audio coverage and both resolved and pending variation slots.
  Missing optional variations generate warnings but do not silently
  block a fully voiced/matched base storyboard.
- Export can select 720p or 1080p. It retains the existing NDJSON
  render progress stream and, on successful output, both starts the
  browser download and offers an explicit MP4 download link.

Local acceptance checks:
  git pull --ff-only
  npm run build
  npm run test
  npm run dev

Create short word-aligned narration, preview at several frame times
and ensure non-active words never move as the accent moves. Try all
four subtitle presets. Save one as Channel Default, reset the Studio
project and verify the saved preset is restored. Confirm the Section 6
checklist changes when media files/slots are added or removed; export
one small 720p and one 1080p MP4 and verify playable audio/video and
caption appearance. Automated jsdom tests assert fixed-width markup,
not pixel-perfect browser font measurements.


## Standalone Studio Rebuild — Step 1 (UI-only)

The root \`/\` route now redirects to \`/studio\` server-side. The classic
uploader and optional advanced-editor links were removed from the Studio
navigation; historical \`/video-edit\` internal code remains intact for saved
draft compatibility. No render, upload, voice or Remotion implementation
was modified.

A static, low-motion "liquid glass" theme lives in \`app/globals.css\`:
obsidian canvas with TWO fixed radial gradients, blurred nav/main panel
surfaces, unblurred lightweight asset cards and no animated blur mesh.

Six sticky pipeline tabs in actual execution order:
  1. Script & Style
  2. Assets
  3. Direction
  4. Voiceover
  5. Timeline & Subtitles
  6. Preview & Export

Click any step in the nav, or navigate with ArrowLeft/ArrowRight/Home/End
when the tab bar is focused. Completed steps show emerald checkmarks;
the active tab shows an indigo glow; incomplete steps are muted.
\`activeTab\` is saved inside \`abekyo.studio.draft.v1\` AFTER hydration,
and reset with the project. No stage is hard-blocked by navigation.
Only the active tab contents are mounted, including the video preview.

Step 1 has full-script input, editable project title, live word/character
counts, narration-time estimate at 150 WPM, visual style and batch
selection (including any positive integer through 1000), and a
Save & Continue button. Automatic draft splitting was moved out of
Step 1 and into Step 3 Direction. Previous audio records remain subject
to the same existing manual plan-approval guards.

Windows acceptance:
  git pull --ff-only
  npm run test
  npm run build
  npm run dev

Load http://localhost:3000 and confirm that /studio opens directly.
Paste a script, change style/batch, use the nav to visit every tab and
confirm all original controls still appear. Refresh on Step 4 and
ensure Step 4 remains active. Confirm completed status dots update
when scenes, visuals and voiceovers are added. Reset (after confirmation)
and check the tab resets to 1 without erasing separately saved channel
caption defaults. The styling has not been benchmarked on the target
Intel integrated GPU; inspect real-browser frame rate before calling
the 60 FPS scrolling objective verified.
