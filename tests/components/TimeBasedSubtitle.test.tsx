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
    expect(screen.getByText('Break', { selector: '[data-visible-word]' })).toHaveStyle({ fontWeight: '900', color: '#22c55e' });
    expect(screen.getByText('the', { selector: '[data-visible-word]' })).not.toHaveStyle({ color: '#22c55e' });
    frameState.frame = 14; // 466ms -> the
    result.rerender(<TimeBasedSubtitle subtitles={[aligned]} totalDuration={2}/>);
    expect(screen.getByText('the', { selector: '[data-visible-word]' })).toHaveStyle({ fontWeight: '900', color: '#22c55e' });
    expect(screen.getByText('Break', { selector: '[data-visible-word]' })).not.toHaveStyle({ color: '#22c55e' });
    frameState.frame = 12; // 400ms -> gap, no active word
    result.rerender(<TimeBasedSubtitle subtitles={[aligned]} totalDuration={2}/>);
    expect(screen.getByText('Break', { selector: '[data-visible-word]' })).not.toHaveStyle({ color: '#22c55e' });
    expect(screen.getByText('the', { selector: '[data-visible-word]' })).not.toHaveStyle({ color: '#22c55e' });
  });

  it('reserves full bold glyph widths while active inner transforms never change outer layout', () => {
    frameState.frame = 5;
    const view = render(<TimeBasedSubtitle subtitles={[aligned]} totalDuration={2} />);
    const containers = [...view.container.querySelectorAll('[data-word-container]')] as HTMLElement[];
    expect(containers).toHaveLength(3);
    const initial = containers.map(el => ({
      outer: {display:el.style.display, position:el.style.position, width:el.style.width},
      reservation: (el.querySelector('[data-bold-reservation]') as HTMLElement).style.cssText,
      text: (el.querySelector('[data-bold-reservation]') as HTMLElement).textContent,
    }));
    for (const el of containers) {
      const ghost = el.querySelector('[data-bold-reservation]') as HTMLElement;
      expect(ghost).toHaveStyle({visibility:'hidden', fontWeight:'900'});
      expect(ghost.getAttribute('aria-hidden')).toBe('true');
      expect(el).toHaveStyle({display:'inline-grid'});
      expect(el.querySelector('[data-visible-word]')).toBeInTheDocument();
    }
    expect((containers[0].querySelector('[data-visible-word]') as HTMLElement).style.transform).toBe('scale(1.06)');
    frameState.frame = 14;
    view.rerender(<TimeBasedSubtitle subtitles={[aligned]} totalDuration={2} />);
    const next = [...view.container.querySelectorAll('[data-word-container]')] as HTMLElement[];
    expect(next.map(el => ({
      outer: {display:el.style.display, position:el.style.position, width:el.style.width},
      reservation: (el.querySelector('[data-bold-reservation]') as HTMLElement).style.cssText,
      text: (el.querySelector('[data-bold-reservation]') as HTMLElement).textContent,
    }))).toEqual(initial);
    expect((next[0].querySelector('[data-visible-word]') as HTMLElement).style.transform).toBe('scale(1)');
    expect((next[1].querySelector('[data-visible-word]') as HTMLElement).style.transform).toBe('scale(1.06)');
  });

  it('renders documentary without scaling, pop-box badge and outlined uppercase impact', () => {
    frameState.frame = 5;
    const documentary = render(<TimeBasedSubtitle subtitles={[{...aligned,channelPreset:'documentary'}]} totalDuration={2}/>);
    const word = documentary.container.querySelector('[data-visible-word]') as HTMLElement;
    expect(word.style.transform).toBe('scale(1)');
    documentary.rerender(<TimeBasedSubtitle subtitles={[{...aligned,channelPreset:'pop-box',boxOpacity:.8}]} totalDuration={2}/>);
    expect((documentary.container.querySelector('[data-visible-word]') as HTMLElement).style.backgroundColor).toContain('rgba(');
    documentary.rerender(<TimeBasedSubtitle subtitles={[{...aligned,channelPreset:'impact'}]} totalDuration={2}/>);
    expect((documentary.container.querySelector('p') as HTMLElement).style.textTransform).toBe('uppercase');
    const active = documentary.container.querySelector('[data-visible-word]') as HTMLElement;
    expect(active.style.color).toBe('rgb(34, 197, 94)'); // user-selected neon accent, not hardcoded yellow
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
