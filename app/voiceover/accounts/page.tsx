'use client';

import { useCallback, useState } from 'react';
import Link from 'next/link';
import { GeminiKeyVaultPanel } from '@/components/studio/GeminiKeyVaultPanel';
import VoiceoverWorkspaceNav from '@/components/voiceover/VoiceoverWorkspaceNav';

export default function GeminiAccountsPage() {
  const [error, setError] = useState('');
  const reportError = useCallback((message: string) => setError(message), []);

  return (
    <main className="studio-ui min-h-screen px-4 pb-20 text-slate-100 sm:px-6">
      <header className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-4 border-b border-white/10 py-5">
        <div className="flex items-center gap-3">
          <Link href="/voiceover" className="grid size-10 place-items-center rounded-xl border border-white/10 bg-white/[0.04] text-slate-300 hover:bg-white/10" aria-label="Back to Voiceover">←</Link>
          <div>
            <div className="text-base font-bold tracking-tight text-white">Abekyo <span className="text-violet-300">Voiceover</span></div>
            <div className="text-[11px] uppercase tracking-[0.14em] text-slate-500">Gemini account settings</div>
          </div>
        </div>
        <VoiceoverWorkspaceNav active="accounts" />
      </header>

      <div className="mx-auto max-w-[1100px] pt-8">
        <div className="mb-7">
          <p className="mb-2 text-xs font-semibold uppercase tracking-[0.18em] text-violet-300">Account management</p>
          <h1 className="text-3xl font-bold tracking-tight text-white sm:text-4xl">Gemini API accounts</h1>
          <p className="mt-3 max-w-2xl text-sm leading-6 text-slate-400">
            Add and manage the Google AI Studio API keys Abekyo uses for voice auditions and full voiceover generation. Keys stay in private local storage and are never displayed again after saving.
          </p>
        </div>

        {error && (
          <p role="alert" className="mb-5 rounded-xl border border-rose-400/20 bg-rose-400/[0.06] p-4 text-sm text-rose-200">
            {error}
          </p>
        )}

        <GeminiKeyVaultPanel onError={reportError} />

        <p className="mt-5 text-xs leading-5 text-slate-500">
          Manage multiple Google accounts here to let Abekyo rotate between their Gemini project quotas. You do not need to enter Google Cloud project IDs or project numbers.
        </p>
      </div>
    </main>
  );
}
