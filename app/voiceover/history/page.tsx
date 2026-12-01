'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import VoiceoverAudioPlayer from '@/components/voiceover/VoiceoverAudioPlayer';
import VoiceoverWorkspaceNav from '@/components/voiceover/VoiceoverWorkspaceNav';
import type { VoiceoverHistoryRecord } from '@/lib/studio/voiceover-history-types';

function formatDate(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? 'Unknown date'
    : new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(date);
}

function formatDuration(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  return Math.floor(safe / 60) + ':' + String(safe % 60).padStart(2, '0');
}

function formatBytes(value: number): string {
  if (value < 1024 * 1024) return (value / 1024).toFixed(0) + ' KB';
  return (value / (1024 * 1024)).toFixed(1) + ' MB';
}

function generationTitle(record: VoiceoverHistoryRecord): string {
  const speakers = Array.from(new Set(record.chunkPlan.flatMap(chunk => chunk.speakers)));
  return speakers.length ? speakers.join(' · ') : record.selectedProfileName || 'Voiceover generation';
}

export default function VoiceoverHistoryPage() {
  const [records, setRecords] = useState<VoiceoverHistoryRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    fetch('/api/voiceover/history', { cache: 'no-store' })
      .then(async response => {
        const payload = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(
          typeof payload.error === 'string' ? payload.error : 'Could not load voiceover history.',
        );
        return payload;
      })
      .then(payload => {
        if (!cancelled) setRecords(Array.isArray(payload.records) ? payload.records : []);
      })
      .catch(err => {
        if (!cancelled) setError(err instanceof Error ? err.message : 'Could not load voiceover history.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => { cancelled = true; };
  }, []);

  return (
    <main className="studio-ui min-h-screen px-4 pb-20 text-slate-100 sm:px-6">
      <header className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-4 border-b border-white/10 py-5">
        <div>
          <div className="text-base font-bold tracking-tight text-white">Abekyo <span className="text-violet-300">Voiceover</span></div>
          <div className="text-[11px] uppercase tracking-[0.14em] text-slate-500">Saved generations</div>
        </div>
        <VoiceoverWorkspaceNav active="history" />
      </header>

      <div className="mx-auto max-w-[1440px] pt-8">
        <div className="mb-7 flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="mb-2 text-xs font-semibold uppercase tracking-[0.18em] text-violet-300">Generation library</p>
            <h1 className="text-3xl font-bold tracking-tight text-white sm:text-4xl">Voiceover history</h1>
            <p className="mt-3 max-w-2xl text-sm leading-6 text-slate-400">
              Every completed generation is saved separately with its original script, character profiles, optimized chunks, and playable WAV output. Editing your current draft does not change these saved generations.
            </p>
          </div>
          <Link href="/voiceover" className="liquid-btn-primary px-4 py-3 text-sm font-semibold">New voiceover</Link>
        </div>

        {loading ? (
          <div className="liquid-glass-panel p-6 text-sm text-slate-400">Loading saved generations…</div>
        ) : error ? (
          <div role="alert" className="rounded-xl border border-rose-400/20 bg-rose-400/[0.06] p-4 text-sm text-rose-200">{error}</div>
        ) : records.length === 0 ? (
          <div className="liquid-glass-panel p-8 text-center">
            <h2 className="text-lg font-semibold text-white">No generations yet</h2>
            <p className="mx-auto mt-2 max-w-md text-sm leading-6 text-slate-400">
              A generation appears here only after Abekyo has received the complete audio, assembled the final WAV, and saved the history entry.
            </p>
            <Link href="/voiceover" className="liquid-btn-primary mt-5 inline-flex px-4 py-3 text-sm font-semibold">
              Generate your first voiceover
            </Link>
          </div>
        ) : (
          <div className="space-y-4">
            {records.map(record => (
              <article key={record.id} className="liquid-glass-panel overflow-hidden p-4 sm:p-5">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="min-w-0">
                    <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-violet-300">{formatDate(record.createdAt)}</p>
                    <h2 className="mt-1 text-base font-semibold text-white">{generationTitle(record)}</h2>
                    <p className="mt-1 text-xs text-slate-400">
                      {record.wordCount.toLocaleString()} words · {formatDuration(record.durationSeconds)} · {record.speechRequests} chunk{record.speechRequests === 1 ? '' : 's'} · {formatBytes(record.size)}
                    </p>
                  </div>
                  <Link href={'/voiceover?generation=' + encodeURIComponent(record.id)}
                    className="shrink-0 rounded-lg border border-violet-400/25 px-3 py-2 text-xs font-semibold text-violet-200 transition hover:bg-violet-400/10">
                    Open generation
                  </Link>
                </div>

                <div className="mt-4 rounded-xl border border-white/10 bg-black/10 p-3">
                  <div className="mb-2 flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-200">Generated WAV</span>
                    <span className="text-[10px] text-slate-500">{record.speechRequests} ordered requests</span>
                  </div>
                  <VoiceoverAudioPlayer src={record.outputUrl} compact downloadName={'abekyo-voiceover-' + record.id.slice(0, 8) + '.wav'} />
                </div>

                <details className="mt-4 rounded-xl border border-white/10 bg-white/[0.02]">
                  <summary className="cursor-pointer list-none px-3 py-3 text-xs font-semibold text-slate-300 marker:hidden">
                    Generation details · script · characters · chunk plan
                    <span className="float-right text-slate-500">Expand</span>
                  </summary>
                  <div className="space-y-4 border-t border-white/10 p-3">
                    <section>
                      <h3 className="mb-2 text-[11px] font-bold uppercase tracking-[0.13em] text-slate-400">Original script</h3>
                      <pre className="max-h-[420px] overflow-auto whitespace-pre-wrap break-words rounded-lg bg-black/20 p-3 font-mono text-xs leading-6 text-slate-300">{record.script}</pre>
                    </section>
                    <section>
                      <h3 className="mb-2 text-[11px] font-bold uppercase tracking-[0.13em] text-slate-400">Saved character voice snapshots</h3>
                      <div className="grid gap-2 sm:grid-cols-2">
                        {record.voiceProfiles.map(profile => (
                          <div key={profile.id || profile.name} className="rounded-lg border border-white/10 p-3">
                            <p className="text-sm font-semibold text-white">{profile.name}</p>
                            <p className="mt-1 text-[11px] text-violet-200">{profile.voice} · {profile.model}</p>
                            <p className="mt-2 whitespace-pre-wrap text-xs leading-5 text-slate-400">{profile.style || 'No permanent style instruction saved.'}</p>
                          </div>
                        ))}
                      </div>
                    </section>
                    <section>
                      <h3 className="mb-2 text-[11px] font-bold uppercase tracking-[0.13em] text-slate-400">Chunk arrangement</h3>
                      <div className="space-y-2">
                        {record.chunkPlan.map(chunk => (
                          <div key={chunk.index} className="rounded-lg border border-white/10 p-3">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="text-xs font-semibold text-slate-200">Chunk {chunk.index} · {chunk.speakers.join(' + ')}</span>
                              <span className="text-[10px] text-slate-500">{chunk.model}</span>
                            </div>
                            <p className="mt-1 text-[11px] text-slate-400">
                              {chunk.turns} dialogue turns · approximately {chunk.estimatedTokens.toLocaleString()} tokens · {chunk.promptCharacters.toLocaleString()} characters
                            </p>
                          </div>
                        ))}
                      </div>
                    </section>
                    <section>
                      <h3 className="mb-2 text-[11px] font-bold uppercase tracking-[0.13em] text-slate-400">Generation metadata</h3>
                      <dl className="grid grid-cols-2 gap-3 text-xs sm:grid-cols-3">
                        <div><dt className="text-slate-500">Selected default</dt><dd className="mt-1 text-slate-200">{record.selectedProfileName}</dd></div>
                        <div><dt className="text-slate-500">Speech turns</dt><dd className="mt-1 text-slate-200">{record.speechParts}</dd></div>
                        <div><dt className="text-slate-500">Audio blocks</dt><dd className="mt-1 text-slate-200">{record.audioBlocks}</dd></div>
                        <div><dt className="text-slate-500">Input estimate</dt><dd className="mt-1 text-slate-200">{record.estimatedInputTokens.toLocaleString()}</dd></div>
                        <div><dt className="text-slate-500">Provider attempts</dt><dd className="mt-1 text-slate-200">{record.providerAttempts}</dd></div>
                        <div><dt className="text-slate-500">Reused chunks</dt><dd className="mt-1 text-slate-200">{record.chunksReused}</dd></div>
                      </dl>
                    </section>
                    <div className="flex flex-wrap justify-end gap-2">
                      <Link href={'/voiceover?generation=' + encodeURIComponent(record.id)}
                        className="rounded-lg border border-violet-400/25 px-3 py-2 text-xs font-semibold text-violet-200 hover:bg-violet-400/10">
                        Open this script and output
                      </Link>
                    </div>
                  </div>
                </details>
              </article>
            ))}
          </div>
        )}
      </div>
    </main>
  );
}
