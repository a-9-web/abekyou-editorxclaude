import React from 'react';
import { AbsoluteFill, interpolate, useCurrentFrame, useVideoConfig } from 'remotion';
import type { ClipVisualCue } from './types';

const tintRGB = {
  green: '30, 196, 101',
  red: '245, 70, 70',
  yellow: '250, 198, 47',
  blue: '55, 145, 246',
} as const;
const anchor = { left: '25%', center: '50%', right: '75%' } as const;

/**
 * Low-cost editorial actions on an EXISTING still/video asset.
 * A cue is a fraction of the scene, so it also works before word-level audio
 * alignment arrives. The Remotion preview and export use the same component.
 */
export const VisualCues: React.FC<{ cues?: ClipVisualCue[]; children: React.ReactNode }> = ({
  cues, children,
}) => {
  const frame = useCurrentFrame();
  const { durationInFrames } = useVideoConfig();
  const fraction = durationInFrames > 0 ? frame / durationInFrames : 0;
  const active = cues?.find(c => fraction >= c.start && fraction < c.end);
  const strength = active ? interpolate(
    fraction,
    [active.start, Math.min(active.start + 0.075, active.end), Math.max(active.end - 0.075, active.start), active.end],
    [0, 1, 1, 0],
    { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' },
  ) : 0;
  const x = active ? anchor[active.focus] : '50%';
  const scale = active?.kind === 'zoom' ? 1 + 0.19 * strength : 1;
  const tint = active?.kind === 'highlight' ? tintRGB[active.color] : undefined;
  return <AbsoluteFill style={{ overflow: 'hidden' }}>
    <AbsoluteFill style={{
      transform: `scale(${scale})`,
      transformOrigin: `${x} 50%`,
    }}>{children}</AbsoluteFill>
    {tint && <AbsoluteFill style={{
      pointerEvents: 'none',
      opacity: strength,
      background: `radial-gradient(ellipse 53% 73% at ${x} 50%, rgba(${tint}, 0.42) 0%, rgba(${tint}, 0.18) 47%, transparent 80%)`,
      mixBlendMode: 'screen',
    }} />}
  </AbsoluteFill>;
};
