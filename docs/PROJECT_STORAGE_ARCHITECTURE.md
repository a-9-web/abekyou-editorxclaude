# Rebuild 1.5: Multi-Project Studio Storage

## Workflow

- \`/\` is the Liquid Glass Project Hub. Create, open, import an old singleton
  draft, or permanently delete projects (with explicit confirmation).
- Each new project receives a stable, human-readable, collision-resistant slug:
  \`my-documentary-a1b2c3\`. The title is editable; the slug is immutable.
- The hub opens \`/studio?project=<slug>\`. Opening \`/studio\` without a
  project returns to the hub, rather than reusing an unrelated localStorage
  draft. Use the navigation bar's **All Projects** button or switcher to move
  between projects. It flushes pending saves before navigation.
- The old \`abekyo.studio.draft.v1\` localStorage value is NOT silently
  overwritten. When found, the hub offers explicit **Import Legacy Draft**.
  The old slot is removed only after project creation and media copying
  succeed. Channel caption defaults remain separately saved in localStorage.

## On-disk layout

\`\`\`text
public/projects/<slug>/
  project.json                 Complete saved Studio state, slug, timestamps and revision
  transcript/script.txt        Current script, in editable plain text
  assets/                      Imported images and expanded PDF slide images
  audio/                       Edge/Gemini/Kokoro narration, auditions, BGM and SFX
  direction/direction.json     Imported/generated director JSON
  direction/asset-prompt.txt   Current Master Asset Generation Prompt
  direction/direction-prompt.txt  Current Pro Direction Prompt
  exports/final_<slug>.mp4     Most recent project MP4 export
\`\`\`

The video export intentionally uses the stable filename
\`final_<slug>.mp4\`, replacing its prior version. Save a backup manually
before rerendering if you want earlier export variants.

## API

- \`GET /api/studio/projects\` — list local projects and counts.
- \`POST /api/studio/projects\` — create a new project, optionally with a
  legacy singleton draft to migrate.
- \`GET /api/studio/projects/<slug>\` — load \`project.json\`.
- \`PUT /api/studio/projects/<slug>\` — save with required integer
  \`revision\` and a \`state\` object. Increment revision atomically; stale
  writers get HTTP 409, not silent overwrites.
- \`DELETE /api/studio/projects/<slug>\` — permanently remove one folder.
- \`POST /api/studio/projects/<slug>/media\` — copy a file produced by the
  existing shared upload/TTS/render endpoints into the active project's
  assets, audio or exports folder, returning its permanent project URL.

The original API endpoints still use \`public/uploads/...\` as a temporary
staging area. Studio copies their results into \`public/projects/<slug>/...\`
before committing references, and the existing upload retention process
deletes stale temporary files independently. This is intentionally a
compatibility layer, not a risky rewrite of all proven upstream endpoints.

Autosaves are debounced by 650ms, queued sequentially, and guarded by
optimistic revision checking. After an HTTP 409 conflict, reload the
affected project rather than overwriting another browser tab's edits.
The Project Switcher flushes outstanding saves before changing projects.
A browser crash or forced shutdown inside the 650ms debounce interval
can still lose the last unsaved keystroke; use the normal save indicator.

## Privacy and safety

- All project API routes are localhost-only (as are the existing TTS APIs).
- Only lower-case safe project slugs pass the server path validator;
  traversal, path separators and foreign arbitrary URLs are rejected.
- Saved project media must belong to that project. References to another
  project's saved media are rejected. Shared uploads are imported into
  the active project's folder before being saved.
- The static \`/projects/<slug>/project.json\`, \`transcript/*\` and
  \`direction/*\` URLs return HTTP 404 via \`proxy.ts\` to avoid exposing
  source scripts and instructions to browsers. Images/audio/MP4s remain
  browser-accessible so Remotion can use them.
- \`public/projects/*\` is ignored by Git (except \`.gitkeep\`). Do not
  commit personal source scripts, voices or exports.
- This application is intended for local use, not multi-user exposure.
  Files in \`public/\` are not encrypted. Do not expose the development
  server to the public internet.

## Windows acceptance

\`\`\`powershell
git pull --ff-only
npm run build
npm run test
npm run dev
\`\`\`

1. Open \`http://localhost:3000\`; create "Video A" and "Video B".
2. In A, write a script, select style, import an image, and create scenes.
3. Switch to B; confirm no script/scenes/images from A appear.
4. Refresh B, then return to A and confirm the full scene/asset metadata
   and previous active tab are restored.
5. Inspect \`public/projects\` on disk and verify both folder trees and
   \`transcript/script.txt\`. Check the current prompts under
   \`direction/\`.
6. Generate or import audio, then export a short video. Confirm permanent
   URLs begin with \`/projects/<slug>/\`, and the final MP4 is
   \`exports/final_<slug>.mp4\`.
7. Reload A on two browser tabs, edit/save in one, then edit the stale tab:
   it must report a version conflict and not overwrite the first tab.
8. If a legacy single-project draft exists, choose Import Legacy Draft from
   the hub and verify it creates its own folder.

Automated tests validate disk folders, sidecar synchronization, two-project
independence, safe media copying, revision conflicts, hub actions and APIs.
Real voice/render provider availability and Windows filesystem permissions
must still be smoke-tested locally.
