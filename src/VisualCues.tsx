import React from 'react';
import { AbsoluteFill, useCurrentFrame } from 'remotion';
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
export const VisualCues: React.FC<{ cues?: ClipVisualCue[]; durationFrames: number; children: React.ReactNode }> = ({
  cues, durationFrames, children,
}) => {
  const frame = useCurrentFrame();
  // useVideoConfig().durationInFrames is the FULL composition duration, not
  // guaranteed to be this Sequence's duration. Pass the clip length explicitly.
  const fraction = durationFrames > 0 ? frame / durationFrames : 0;
  const active = cues?.find(c => fraction >= c.start && fraction < c.end);
  const strength = active ? Math.max(0, Math.min(
    1, (fraction - active.start) / 0.07, (active.end - fraction) / 0.07,
  )) : 0;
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
