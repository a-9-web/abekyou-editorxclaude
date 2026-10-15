import { describe, expect, it } from 'vitest';
import { mergeEditorDraft, type StudioDraft } from '@/lib/studio/editor-bridge';
import { sceneToClips } from '@/lib/studio/plan';
import type { StudioScene } from '@/lib/studio/plan';
import type { Subtitle, VideoClip } from '@/src/types';

const cue = { kind: 'highlight', focus: 'right', color: 'green', start: 0.1, end: 0.75 } as const;
const originalScene: StudioScene = {
  id: 'scene-stable-uuid-1', title: 'A difficult choice', narration: 'Choose the harder path.',
  visualPrompt: 'A mountain and a comfortable room in one scene.',
  visualIndex: 0, duration: 4.5, effect: 'pan', transition: 'fade',
  sfx: 'whoosh', imageUrl: '', audioUrl: '/uploads/audio/first.mp3',
  sfxUrl: '/uploads/audio/whoosh.mp3', visualCues: [cue],
};
const subtitle: Subtitle = {
  id: 'caption-identity-1', text: 'Choose the harder path.', startTime: 0, endTime: 4.5,
  position: 'bottom', align: 'center', fontSize: 5, color: '#FFFFFF',
  backgroundColor: 'rgba(0,0,0,0.5)', fontWeight: 800,
};

function project(scenes: StudioScene[] = [originalScene]): StudioDraft {
  return {
    title: 'Any genre, any channel',
    script: 'Choose the harder path.',
    visualStyle: 'custom',
    customStyle: 'Realistic historical documentary; warm gray accents',
    scenes: structuredClone(scenes),
    assets: [
      { name: 'crossroads.png', url: '/uploads/image/crossroads.png' },
      { name: 'city.png', url: '/uploads/image/city.png' },
    ],
    sfxLibrary: [{ name: 'whoosh.mp3', url: '/uploads/audio/whoosh.mp3' }],
    bgmUrl: '/uploads/audio/ambient.mp3',
    bgmVolume: 0.18,
    subtitleOverrides: [structuredClone(subtitle)],
  };
}

describe('Task 2 — Studio ↔ Editor lossless scene round-trip', () => {
  it('preserves every StudioScene field and all channel/audio settings with no edits', () => {
    const draft = project();
    const editorClips = sceneToClips(draft.scenes, draft.assets);
    expect(editorClips[0].studioSceneId).toBe(originalScene.id);
    const restored = mergeEditorDraft(draft, editorClips, [subtitle]);
    expect(restored).not.toBeNull();
    expect(restored!.scenes).toStrictEqual(draft.scenes);
    expect(restored!.assets).toStrictEqual(draft.assets);
    expect(restored!.sfxLibrary).toStrictEqual(draft.sfxLibrary);
    expect(restored!.title).toBe(draft.title);
    expect(restored!.script).toBe(draft.script);
    expect(restored!.visualStyle).toBe('custom');
    expect(restored!.customStyle).toBe(draft.customStyle);
    expect(restored!.bgmVolume).toBe(0.18);
    expect(restored!.bgmUrl).toBe(draft.bgmUrl);
    expect(restored!.subtitleOverrides).toStrictEqual([subtitle]);
    // An indexed image must stay indexed, rather than being silently rewritten.
    expect(restored!.scenes[0].imageUrl).toBe('');
    expect(sceneToClips(restored!.scenes, restored!.assets)[0].imageUrl)
      .toBe('/uploads/image/crossroads.png');
  });

  it('keeps unknown future scene metadata and makes independent deep copies', () => {
    const scene = { ...originalScene, deliveryNotes: { mood: 'calm', beats: ['reflect', 'decide'] } };
    const draft = project([scene]);
    const originalSnapshot = structuredClone(draft);
    const editorClips = sceneToClips(draft.scenes, draft.assets);
    const result = mergeEditorDraft(draft, editorClips, [subtitle])!;
    expect(result.scenes[0]).toStrictEqual(scene);
    result.scenes[0].visualCues![0].color = 'red';
    (result.scenes[0] as typeof scene).deliveryNotes.beats[0] = 'changed';
    result.subtitleOverrides![0].text = 'Altered';
    result.assets[0].name = 'changed.png';
    expect(draft).toStrictEqual(originalSnapshot);
  });

  it('edits supported scene fields without losing original narration, cues, IDs or style', () => {
    const draft = project();
    const [clip] = sceneToClips(draft.scenes, draft.assets);
    const edited: VideoClip = {
      ...clip, plotName: 'Renamed by editor', duration: 8, imageEffect: 'zoom',
      transitionType: 'crossfade', audioUrl: '/uploads/audio/updated.mp3',
      sfxUrl: '/uploads/audio/replacement.wav',
    };
    const result = mergeEditorDraft(draft, [edited], [subtitle], {
      bgmUrl: '/uploads/audio/new-score.mp3', bgmVolume: 0.42,
    })!;
    expect(result.scenes[0]).toEqual({
      ...draft.scenes[0],
      title: 'Renamed by editor', duration: 8, effect: 'zoom',
      transition: 'crossfade', audioUrl: '/uploads/audio/updated.mp3',
      sfxUrl: '/uploads/audio/replacement.wav',
    });
    expect(result.visualStyle).toBe('custom');
    expect(result.customStyle).toBe(draft.customStyle);
    expect(result.bgmUrl).toBe('/uploads/audio/new-score.mp3');
    expect(result.bgmVolume).toBe(0.42);
  });

  it('round-trips audio trim, playback speed, SFX gain and existing clip transforms', () => {
    const editedScene: StudioScene = {
      ...structuredClone(originalScene),
      narrationPlaybackRate: 1.2,
      audioStartTime: 1.75,
      sfxVolume: 0.27,
      transitionDuration: 0.8,
      scale: 1.16,
      position: { x: 12, y: -7 },
    };
    const draft = project([editedScene]);
    const [clip] = sceneToClips(draft.scenes, draft.assets);
    expect(clip).toMatchObject({
      narrationPlaybackRate: 1.2, audioStartTime: 1.75, sfxVolume: 0.27,
      transitionDuration: 0.8, scale: 1.16, position: { x: 12, y: -7 },
    });
    const result = mergeEditorDraft(draft, [clip], [subtitle])!;
    expect(result.scenes[0]).toStrictEqual(editedScene);
    const trimmedClip = {
      ...clip, audioStartTime: 2.4, narrationPlaybackRate: 0.9,
      sfxVolume: 0.4, position: { x: 18, y: 4 },
    };
    const afterEdit = mergeEditorDraft(draft, [trimmedClip], [subtitle])!;
    expect(afterEdit.scenes[0]).toMatchObject({
      audioStartTime: 2.4, narrationPlaybackRate: 0.9, sfxVolume: 0.4,
      position: { x: 18, y: 4 },
    });
    expect(sceneToClips(afterEdit.scenes, afterEdit.assets)[0]).toMatchObject({
      audioStartTime: 2.4, narrationPlaybackRate: 0.9, sfxVolume: 0.4,
      position: { x: 18, y: 4 },
    });
  });

  it('preserves scene identity across reorder even with identical titles and pictures', () => {
    const scene2: StudioScene = {
      ...structuredClone(originalScene), id: 'scene-stable-uuid-2',
      narration: 'Second narration that must never move to scene one.',
      visualCues: [{ kind: 'zoom', focus: 'left', color: 'red', start: 0.2, end: 0.9 }],
    };
    const draft = project([originalScene, scene2]);
    const clips = sceneToClips(draft.scenes, draft.assets);
    const reversed = [clips[1], clips[0]].map((clip, i) => ({ ...clip, index: i }));
    const result = mergeEditorDraft(draft, reversed, [subtitle])!;
    expect(result.scenes.map(scene => scene.id)).toEqual([scene2.id, originalScene.id]);
    expect(result.scenes.map(scene => scene.narration)).toEqual([scene2.narration, originalScene.narration]);
    expect(result.scenes[0].visualCues).toStrictEqual(scene2.visualCues);
    expect(result.scenes[1].visualCues).toStrictEqual(originalScene.visualCues);
  });

  it('assigns a fresh ID when the editor duplicates a clip without losing its source metadata', () => {
    const draft = project();
    const [clip] = sceneToClips(draft.scenes, draft.assets);
    const result = mergeEditorDraft(draft, [clip, { ...clip, index: 1 }], [subtitle])!;
    expect(result.scenes).toHaveLength(2);
    expect(result.scenes[0].id).toBe(originalScene.id);
    expect(result.scenes[1].id).not.toBe(originalScene.id);
    expect(new Set(result.scenes.map(scene => scene.id)).size).toBe(2);
    expect(result.scenes[1].visualCues).toStrictEqual(originalScene.visualCues);
    expect(result.scenes[1].narration).toBe(originalScene.narration);
  });

  it('keeps duplicated scene IDs stable across multiple saves of an open editor', () => {
    const draft = project();
    const [clip] = sceneToClips(draft.scenes, draft.assets);
    const editorClips = [clip, { ...clip, index: 1 }];
    const first = mergeEditorDraft(draft, editorClips, [subtitle])!;
    const synchronizedClips = editorClips.map((entry, index) => ({
      ...entry, studioSceneId: first.scenes[index].id,
    }));
    const second = mergeEditorDraft(first, synchronizedClips, [subtitle])!;
    expect(second.scenes.map(s => s.id)).toEqual(first.scenes.map(s => s.id));
    expect(second.scenes).toStrictEqual(first.scenes);
  });

  it('allows intentional scene deletion without reusing deleted scene IDs', () => {
    const second = { ...structuredClone(originalScene), id: 'second', narration: 'Second.' };
    const draft = project([originalScene, second]);
    const clips = sceneToClips(draft.scenes, draft.assets);
    const result = mergeEditorDraft(draft, [clips[1]], [subtitle])!;
    expect(result.scenes.map(scene => scene.id)).toEqual(['second']);
    const empty = mergeEditorDraft(draft, [], [subtitle])!;
    expect(empty.scenes).toEqual([]);
    expect(empty.assets).toStrictEqual(draft.assets);
  });

  it('supports legacy clips without IDs and keeps their original Studio identities', () => {
    const draft = project();
    const [{ studioSceneId: _discard, ...legacy }] = sceneToClips(draft.scenes, draft.assets);
    const restored = mergeEditorDraft(draft, [legacy], [subtitle])!;
    expect(restored.scenes[0].id).toBe(originalScene.id);
    expect(restored.scenes[0].visualCues).toStrictEqual(originalScene.visualCues);
  });

  it('tracks intentional asset changes without discarding stable scene identity', () => {
    const draft = project();
    const [clip] = sceneToClips(draft.scenes, draft.assets);
    const edited = { ...clip, imageUrl: '/uploads/image/city.png' };
    const result = mergeEditorDraft(draft, [edited], [subtitle])!;
    expect(result.scenes[0].id).toBe(originalScene.id);
    expect(result.scenes[0].imageUrl).toBe('/uploads/image/city.png');
    expect(result.scenes[0].visualIndex).toBe(1);
    expect(result.scenes[0].visualCues).toStrictEqual(originalScene.visualCues);
  });
});

describe('Task 2 — subtitle track and BGM persistence', () => {
  it('does not wipe an existing active subtitle track if editor hydration returns []', () => {
    const draft = project();
    const result = mergeEditorDraft(draft, sceneToClips(draft.scenes, draft.assets), [])!;
    expect(result.subtitleOverrides).toStrictEqual([subtitle]);
  });

  it('uses the active store track as fallback when overrides are not yet saved', () => {
    const draft = { ...project(), subtitleOverrides: null };
    const result = mergeEditorDraft(draft, sceneToClips(draft.scenes, draft.assets), [], {
      previousSubtitles: [subtitle],
    })!;
    expect(result.subtitleOverrides).toStrictEqual([subtitle]);
  });

  it('respects explicit user confirmation to delete every subtitle', () => {
    const draft = project();
    const result = mergeEditorDraft(draft, sceneToClips(draft.scenes, draft.assets), [], {
      allowEmptySubtitles: true,
    })!;
    expect(result.subtitleOverrides).toEqual([]);
  });

  it('persists actual edited subtitles and does not alter the incoming array', () => {
    const draft = project();
    const modified = { ...subtitle, text: 'New captions', startTime: 0.45 };
    const result = mergeEditorDraft(draft, sceneToClips(draft.scenes, draft.assets), [modified])!;
    expect(result.subtitleOverrides).toEqual([modified]);
    result.subtitleOverrides![0].text = 'Edited again';
    expect(modified.text).toBe('New captions');
  });

  it('preserves BGM volume zero and custom volume separately from visual styles', () => {
    const draft = project();
    const clips = sceneToClips(draft.scenes, draft.assets);
    expect(mergeEditorDraft(draft, clips, [subtitle], { bgmVolume: 0 })!.bgmVolume).toBe(0);
    expect(mergeEditorDraft(draft, clips, [subtitle], { bgmVolume: 0.71 })!.bgmVolume).toBe(0.71);
    expect(mergeEditorDraft(draft, clips, [subtitle])!.bgmVolume).toBe(0.18);
  });

  it('rejects malformed drafts instead of overwriting the stored project', () => {
    expect(mergeEditorDraft(null, [], [])).toBeNull();
    expect(mergeEditorDraft({ scenes: [], assets: null }, [], [])).toBeNull();
    expect(mergeEditorDraft({ scenes: [{ id: '' }], assets: [] }, [], [])).toBeNull();
  });
});
