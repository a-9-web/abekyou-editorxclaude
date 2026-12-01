'use client';

import { useEffect, useRef, useState } from 'react';

interface VoiceoverAudioPlayerProps {
  src: string;
  downloadName?: string;
  compact?: boolean;
}

const PLAYBACK_RATES = [0.75, 1, 1.25, 1.5, 1.75, 2];

export default function VoiceoverAudioPlayer({
  src,
  downloadName = 'abekyo-voiceover.wav',
  compact = false,
}: VoiceoverAudioPlayerProps) {
  const audioRef = useRef<HTMLAudioElement>(null);
  const [rate, setRate] = useState(1);

  useEffect(() => {
    if (audioRef.current) audioRef.current.playbackRate = rate;
  }, [rate, src]);

  return (
    <div className={compact ? 'space-y-2' : 'space-y-3'}>
      <audio ref={audioRef} key={src} controls preload="none" src={src} className="w-full" />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <label className="flex items-center gap-2 text-xs text-slate-400">
          <span>Playback speed</span>
          <select
            aria-label="Playback speed"
            value={rate}
            onChange={event => setRate(Number(event.target.value))}
            className="rounded-lg border border-white/10 bg-slate-900 px-2 py-1.5 text-xs text-slate-200"
          >
            {PLAYBACK_RATES.map(value => (
              <option key={value} value={value}>{value}×</option>
            ))}
          </select>
        </label>
        <a href={src} download={downloadName}
          className="text-xs font-semibold text-violet-200 underline underline-offset-4 hover:text-white">
          Download WAV
        </a>
      </div>
    </div>
  );
}
