import { describe, it, expect } from 'vitest';
import { parseEdgeWordSubtitles, validateWordTimings, activeWordAtFrame } from '@/lib/studio/word-timings';
import { parseDirectorPlan, scenesToSubtitles, type StudioScene } from '@/lib/studio/plan';

const srt = [
  '1', '00:00:00,100 --> 00:00:00,350', 'Break', '',
  '2', '00:00:00,450 --> 00:00:00,670', 'the', '',
  '3', '00:00:00,700 --> 00:00:01,020', 'loop.', '',
].join('\r\n');
const words = [
  { word: 'Break', startMs: 100, endMs: 350 },
  { word: 'the', startMs: 450, endMs: 670 },
  { word: 'loop.', startMs: 700, endMs: 1020 },
];

function scene(overrides: Partial<StudioScene> = {}): StudioScene {
  const basic = parseDirectorPlan('{"scenes":[{"narration":"Break the loop."}]}').scenes[0];
  return {
    ...basic,
    id: 'persistent-scene',
    narration: 'Break the loop.',
    duration: 2,
    audioUrl: '/uploads/audio/break.mp3',
    wordTimingsAudioUrl: '/uploads/audio/break.mp3',
    wordTimings: structuredClone(words),
    ...overrides,
  };
}

describe('Edge TTS SRT WordBoundary extraction', () => {
  it('converts one-cue-per-word SRT into precise milliseconds', () => {
    expect(parseEdgeWordSubtitles(srt)).toEqual(words);
  });

  it('supports UTF-8 BOM, CRLF, VTT clocks and hours greater than zero', () => {
    const input = '\uFEFFWEBVTT\r\n\r\n1\r\n01:02:03.004 --> 01:02:03.304\r\nhello\r\n';
    // Hour-long timings are rejected as outside the one-hour media cap.
    expect(parseEdgeWordSubtitles(input)).toEqual([]);
    const valid = '\uFEFFWEBVTT\r\n\r\n1\r\n00:02:03.004 --> 00:02:03.304\r\nhello\r\n';
    expect(parseEdgeWordSubtitles(valid)).toEqual([{ word: 'hello', startMs: 123004, endMs: 123304 }]);
  });

  it('rejects malformed or partial SRT rather than supplying fake word timestamps', () => {
    expect(parseEdgeWordSubtitles('')).toEqual([]);
    expect(parseEdgeWordSubtitles('1\nnot a time\nhello')).toEqual([]);
    expect(parseEdgeWordSubtitles('1\n00:00:00,300 --> 00:00:00,200\nhi')).toEqual([]);
    expect(parseEdgeWordSubtitles('1\n00:00:00,000 --> 00:00:00,200\nmultiple words')).toEqual([]);
    expect(parseEdgeWordSubtitles('1\n00:00:00,000 --> 00:00:00,200\nhello\n\n2\nWRONG\nworld')).toEqual([]);
    const overlap = '1\n00:00:00,000 --> 00:00:00,300\none\n\n2\n00:00:00,100 --> 00:00:00,500\ntwo';
    expect(parseEdgeWordSubtitles(overlap)).toEqual([]);
  });

  it('rejects timelines with mismatched word count, spelling, chronology and duration', () => {
    expect(validateWordTimings(words, 'Break the loop.', 2)).toBe(true);
    expect(validateWordTimings(words, 'Break a different loop.', 2)).toBe(false);
    expect(validateWordTimings(words.slice(0, 2), 'Break the loop.', 2)).toBe(false);
    expect(validateWordTimings([{ ...words[0], endMs: 9999 }, ...words.slice(1)], 'Break the loop.', 2)).toBe(false);
    expect(validateWordTimings([{ ...words[0], startMs: -1 }, ...words.slice(1)], 'Break the loop.', 2)).toBe(false);
    expect(validateWordTimings(null, 'Break the loop.', 2)).toBe(false);
  });
});

describe('Aligned Studio subtitle compilation', () => {
  it('uses real spoken word intervals, not equal-duration guessed chunks', () => {
    const subtitles = scenesToSubtitles([scene()], { accentColor: '#63e4a9' });
    expect(subtitles).toHaveLength(1);
    expect(subtitles[0].startTime).toBe(0.1);
    expect(subtitles[0].endTime).toBe(2);
    expect(subtitles[0].text).toBe('Break the loop.');
    expect(subtitles[0].wordTimings).toEqual(words);
    expect(subtitles[0].accentColor).toBe('#63e4a9');
    expect(activeWordAtFrame(subtitles[0].wordTimings!, 5, 30)).toBe(0);  // 166ms
    expect(activeWordAtFrame(subtitles[0].wordTimings!, 14, 30)).toBe(1); // 466ms
    expect(activeWordAtFrame(subtitles[0].wordTimings!, 23, 30)).toBe(2); // 766ms
    expect(activeWordAtFrame(subtitles[0].wordTimings!, 12, 30)).toBe(-1); // 400ms gap
    expect(activeWordAtFrame(subtitles[0].wordTimings!, 31, 30)).toBe(-1);
  });

  it('converts the second scene’s word timings into cumulative VIDEO time', () => {
    const a = scene({ id: 'a', duration: 2 });
    const b = scene({ id: 'b', duration: 3 });
    const captions = scenesToSubtitles([a,b]);
    expect(captions).toHaveLength(2);
    expect(captions[1].startTime).toBe(2.1);
    expect(captions[1].wordTimings).toEqual(words.map(w => ({
      ...w, startMs: w.startMs + 2000, endMs: w.endMs + 2000,
    })));
    expect(activeWordAtFrame(captions[1].wordTimings!, 69, 30)).toBe(0);
  });

  it('converts audio-file trims and clip-specific narration playback rates', () => {
    const originalWords = words.map(w => ({ ...w, startMs: w.startMs + 1000, endMs: w.endMs + 1000 }));
    const a = scene({
      wordTimings: originalWords, audioStartTime: 1, narrationPlaybackRate: 2,
      duration: 1,
    });
    const captions = scenesToSubtitles([a]);
    expect(captions).toHaveLength(1);
    expect(captions[0].startTime).toBe(0.05);
    expect(captions[0].wordTimings?.[0]).toEqual({ word: 'Break', startMs: 50, endMs: 175 });
  });

  it('does not reuse timing metadata after an audio replacement', () => {
    const captions = scenesToSubtitles([scene({ audioUrl: '/uploads/audio/different.mp3' })]);
    expect(captions).toHaveLength(1);
    expect(captions[0].wordTimings).toBeUndefined();
    expect(captions[0].startTime).toBe(0);
    expect(captions[0].endTime).toBe(2);
  });

  it('falls back if timings are missing, corrupt or mismatched with script text', () => {
    for (const altered of [
      scene({ wordTimings: undefined }),
      scene({ wordTimings: [{ ...words[0], endMs: -10 }] }),
      scene({ narration: 'Rewrite the original line.' }),
      scene({ wordTimingsAudioUrl: undefined }),
    ]) {
      const subs = scenesToSubtitles([altered]);
      expect(subs.length).toBeGreaterThan(0);
      expect(subs[0].wordTimings).toBeUndefined();
      expect(subs[0].startTime).toBe(0);
    }
  });

  it('preserves legacy six-word grouping only for the fallback case', () => {
    const a = scene({ narration: 'one two three four five six seven eight', wordTimings: undefined, duration: 8 });
    const result = scenesToSubtitles([a]);
    expect(result.map(s => s.text)).toEqual(['one two three four five six', 'seven eight']);
    expect(result.map(s => s.startTime)).toEqual([0,4]);
    expect(result.every(s => s.wordTimings === undefined)).toBe(true);
  });
});
