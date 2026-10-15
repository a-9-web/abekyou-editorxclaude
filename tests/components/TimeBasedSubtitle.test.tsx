// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import type { Subtitle } from '@/src/types';

const frameState = vi.hoisted(() => ({ frame: 0 }));
vi.mock('remotion', () => ({
  useCurrentFrame: () => frameState.frame,
  useVideoConfig: () => ({ fps: 30, width: 1280, height: 720 }),
  AbsoluteFill: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  interpolate: () => 1,
  Easing: { ease: (x: number) => x },
}));
import { TimeBasedSubtitle } from '@/src/TimeBasedSubtitle';

const aligned: Subtitle = {
  id: 's', text: 'Break the loop.', startTime: 0.1, endTime: 2,
  position: 'bottom', align: 'center', fontSize: 4.1, color: '#ffffff',
  wordTimings: [
    { word: 'Break', startMs: 100, endMs: 350 },
    { word: 'the', startMs: 450, endMs: 670 },
    { word: 'loop.', startMs: 700, endMs: 1020 },
  ],
  accentColor: '#22c55e',
};
beforeEach(() => { frameState.frame = 0; });

describe('Remotion active-word karaoke rendering', () => {
  it('highlights only the word speaking at the current video frame', () => {
    frameState.frame = 5; // 166ms -> Break
    const result = render(<TimeBasedSubtitle subtitles={[aligned]} totalDuration={2}/>);
    expect(screen.getByText('Break')).toHaveStyle({ fontWeight: '900', color: '#22c55e' });
    expect(screen.getByText('the')).not.toHaveStyle({ color: '#22c55e' });
    frameState.frame = 14; // 466ms -> the
    result.rerender(<TimeBasedSubtitle subtitles={[aligned]} totalDuration={2}/>);
    expect(screen.getByText('the')).toHaveStyle({ fontWeight: '900', color: '#22c55e' });
    expect(screen.getByText('Break')).not.toHaveStyle({ color: '#22c55e' });
    frameState.frame = 12; // 400ms -> gap, no active word
    result.rerender(<TimeBasedSubtitle subtitles={[aligned]} totalDuration={2}/>);
    expect(screen.getByText('Break')).not.toHaveStyle({ color: '#22c55e' });
    expect(screen.getByText('the')).not.toHaveStyle({ color: '#22c55e' });
  });

  it('uses normal text when timestamps are missing, preserving legacy captions', () => {
    frameState.frame = 30;
    const legacy: Subtitle = { ...aligned, wordTimings: undefined };
    render(<TimeBasedSubtitle subtitles={[legacy]} totalDuration={2}/>);
    expect(screen.getByText('Break the loop.')).toBeInTheDocument();
  });

  it('does not display captions before or after their scene time', () => {
    frameState.frame = 1;
    const rendered = render(<TimeBasedSubtitle subtitles={[aligned]} totalDuration={2}/>);
    expect(screen.queryByText('Break')).not.toBeInTheDocument();
    frameState.frame = 62;
    rendered.rerender(<TimeBasedSubtitle subtitles={[aligned]} totalDuration={2}/>);
    expect(screen.queryByText('Break')).not.toBeInTheDocument();
  });
});
