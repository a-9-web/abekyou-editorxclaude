# Production Studio technical/creative audit (2026-10-15)

Scope: connected GitHub repository khuzii0/my-abekyou-editor, branch feat/automation-studio. Static review of relevant routes, editor, state, timeline and composition; user previously reported build/tests passing BEFORE these changes. No claim of a newly verified Windows build, live API call, real audio audition or MP4 export.

## Executive decision

Treat this as a script-first, style-neutral video production tool, not "Abekyo but with more buttons". Keep Remotion, FFmpeg, upload safety, project validation, useful camera components; replace the legacy editing UI with a small review-first timeline when ready. No need to recreate a full Premiere clone.

## P0 — release blockers

1. **MP4 export remains unverified and previously failed**. /api/render catches Remotion/Chromium/FFmpeg exceptions and emits only a reference ID. Need a real browser/Windows log and one full 1080p and one 720p render including audio, SFX and captions, with ffprobe inspection of output. Do NOT infer real export success from next build or Vitest suite.
2. **Project files and edits must survive navigation**. Studio stores JSON metadata in localStorage, while the files are in public/uploads. Reset only removes references; media deletion is independent. The large legacy editor has independent state, and bridge updates aren't a transactional autosave. Rebuild persistence around versioned project IDs, immutable media references, explicit Save/Restore and optional JSON export/backups.
3. **Flat / inaccurate subtitles**. lib/studio/plan.ts divides narration into six-word groups and spreads time uniformly. It is not actual word-level alignment. Need speech provider word boundaries or forced aligner, then channel caption presets and safe-margin previews.
4. **API key/privacy**. Server-only GEMINI_API_KEY, no public call; free-tier projects can use input to improve services. Do not embed a pasted/suspected compromised key or print private scripts in subprocess exceptions.

## P1 — creative quality and efficiency

5. **Visual beats vs source images**. Earlier AI logic matched assets per scene only. Now an experimental contact sheet API returns existing-media matches, timed zoom/highlight cues, and clearly marked missing variations/cuts. Contact sheets reduce requests, but are lower detail and cannot detect subtle hand or screen changes reliably; ask for original-frame inspection when ambiguous. Audio-clock precision still approximate via fractions.
6. **Genre/style hard coding**. Replace psychology-only prompts and the rotating product layout with a user-selectable visual style. Now selectable from stickman, documentary, cinematic realistic, educational diagrams, anime, custom; new Studio clips request fullscreen rather than product layouts. Keep a channel-specific visual/character guide in a future saved profile, not as global code.
7. **Image variation**. A screen turning off or hand moving needs a second matched frame or separately controllable transparent art layer; simple zoom/tint is a truthful edit, not physical animation. Prioritize image-reference variation prompts before heavy generative video services. No realistic one-click animation without the needed art.
8. **Sound quality / TTS**. Edge TTS at natural 1x is acceptable as a fallback but lacks nuanced expressive style. An opt-in Gemini 3.8 API short-sample REST endpoint with WAV validation and rate limiting has been added; does not replace whole narration. Compare same transcript with headphones, repeated samples, multiple tones; inspect word accuracy, pace, breaths, timbral drift, speech gaps and unwanted hallucinations.
9. **Director model output validation**. Every model response is untrusted. Validate scene/asset indices, cue kinds, time fractions, media URL policy, caps on outputs and per-call quotas. Human review before apply. A missing-art prompt should never silently turn into media.
10. **Targeting the wrong metrics**. Avoid treating a cut every 3s or different image every 8s as a universal retention rule. Let semantics, viewer interest, information density and emotion guide cuts; preserve purposeful stillness. YouTube monetization isn't guaranteed by a template or by adding AI animation.

## P2 — workflow simplification

11. **Crowded all-in-one page**. app/studio/page.tsx is a large monolith handling input, API calls, assets, voice, editor handoff and export. Split into channel/project wizard, storyboard, asset browser, voice desk and review/export panels. Allow optional batch-mode input for expert users.
12. **Confusing AI plan import**. Label "Use AI direction" with JSON hidden under Advanced; give one principal action per stage, clear why each option exists. Avoid exposing director schema unnecessarily.
13. **Unnecessary legacy editor behavior**. The advanced editor has a complex timeline where selecting an element can resume playback, properties don't reliably open, and old subplot assumptions can blank subtitle tracks. Don't expand it indefinitely. Implement smaller timeline specific to scene, voice/captions and BGM editing; maintain Remotion as rendering engine.
14. **Channel presets**. Save names, accent colors, caption themes, voice persona, stock/illustration style, recurring characters and export aspect, with per-video overrides.
15. **Sound design**. Use low-volume ambience/BGM and exact meaningful SFX rather than arbitrary whooshes. Track licensed source and reuse rights of imported clips, music and sound effects.

## P3 — deferred

16. Persistent overlay library (brain, bulb, arrow, emoji), attached to a timeline with editable start/end, z-order, opacity, and animation. Not until basic camera and captions are correct.
17. True image-to-video animation, expression morphs, skeletal puppet rigging and region masks; demand editable layer assets or external generation. Unnecessary for a useful MVP if scene planning and sound are strong.
18. Automated distribution/YouTube uploading, performance feedback and retention analytics. Unnecessary before production quality/MP4 correctness.
19. Batch-generation of unlimited full-resolution original art: no guaranteed zero-cost image generation API; consumer UI workflows remain manual.

## Acceptance test matrix
- Script → three scenes → PDFs/images → voice → preview → 720p MP4 → 1080p MP4. Use ffprobe to verify duration, codec, real audio; actually watch end to end.
- Existing image reuse: image of two paths → 0..0.4 left zoom, 0.5..0.85 right red tint → preview and MP4 both show same timing.
- Phone state variation is suggested, not faked with a camera move. Prompt preserves reference frame.
- API cost: cold request once for 6/12/24 images and same data again; second should return cached, no second Gemini call in same server process.
- Model hallucination: invalid indices, cue bounds, untrusted content must be dropped rather than producing render crash.
- TTS A/B: 3 scripts (warm explainer, emotional reveal, scientific fact), three trials each, same voice style, compare speaker consistency, real pauses and exact speech. Pick a provider based on measured listening, not model branding.
- Save/reset/new project; stage navigation and rerender same source project.
- Consumer license audit for images, music and model weights; personal monetized use must be permitted.

## Current limitations
No real A/B audio produced or judged in the assistant environment. No new current-turn Windows build/MP4 render run. Studio is still not a full one-click automated generator, and the current changes are experimental.
