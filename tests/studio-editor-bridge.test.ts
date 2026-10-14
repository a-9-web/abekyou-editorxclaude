import { describe, expect, it } from 'vitest';
import { mergeEditorDraft } from '@/lib/studio/editor-bridge';
import type { VideoClip, Subtitle } from '@/src/types';

const original = {
  title: 'The Habit Loop',
  script: 'Narration is precious.',
  scenes: [{
    id: 'scene-1', title: 'First scene', narration: 'Narration is precious.',
    visualPrompt: 'Alex at his desk', visualIndex: 0, duration: 4,
    effect: 'pan', transition: 'none', sfx: '', imageUrl: '',
    audioUrl: '/uploads/audio/first.mp3', sfxUrl: '',
  }],
  assets: [{ name: 'one.png', url: '/uploads/image/one.png' }],
  sfxLibrary: [],
  bgmUrl: '/uploads/audio/music.mp3',
};
const editedClip: VideoClip = {
  plotName: 'First scene', text: '', imageUrl: '/uploads/image/one.png',
  audioUrl: '/uploads/audio/first.mp3', index: 0, totalClips: 1,
  duration: 7, imageEffect: 'zoom', transitionType: 'fade',
};
const editedSubtitle: Subtitle = {
  id: 'capt-1', text: 'Narration', startTime: 0, endTime: 3,
  position: 'bottom', align: 'center', fontSize: 5,
  color: '#FFFFFF', backgroundColor: 'rgba(0,0,0,0.5)',
};

describe('Studio editor bridge', () => {
  it('roundtrips editable scene timings, media and subtitle track', () => {
    const draft = mergeEditorDraft(original, [editedClip], [editedSubtitle]);
    expect(draft?.scenes).toHaveLength(1);
    expect(draft?.scenes[0].narration).toBe('Narration is precious.');
    expect(draft?.scenes[0].duration).toBe(7);
    expect(draft?.scenes[0].effect).toBe('zoom');
    expect(draft?.scenes[0].transition).toBe('fade');
    expect(draft?.scenes[0].imageUrl).toBe('/uploads/image/one.png');
    expect(draft?.subtitleOverrides).toEqual([editedSubtitle]);
    expect(draft?.script).toBe(original.script);
    expect(draft?.bgmUrl).toBe(original.bgmUrl);
  });

  it('does not mutate source scenes or subtitles', () => {
    const draft = mergeEditorDraft(original, [editedClip], [editedSubtitle]);
    expect(original.scenes[0].duration).toBe(4);
    draft!.subtitleOverrides![0].text = 'Changed';
    expect(editedSubtitle.text).toBe('Narration');
  });

  it('rejects corrupt saved projects rather than destroying them', () => {
    expect(mergeEditorDraft(null, [editedClip], [])).toBeNull();
    expect(mergeEditorDraft({ scenes: [], assets: null }, [editedClip], [])).toBeNull();
  });

  it('retains a storyboard after the editor removes all scenes', () => {
    const draft = mergeEditorDraft(original, [], []);
    expect(draft?.scenes).toEqual([]);
    expect(draft?.assets).toHaveLength(1);
  });
});
