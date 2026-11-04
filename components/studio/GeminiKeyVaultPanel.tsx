'use client';

import { useCallback, useEffect, useState } from 'react';

interface QuotaCooldown {
  cooldownUntil: number;
  quotaKind: 'minute' | 'daily' | 'unknown';
  quotaId?: string;
  quotaMetric?: string;
}
interface VaultKey {
  id: string;
  source?: 'vault' | 'environment';
  label: string;
  maskedKey: string;
  status: 'active' | 'cooldown' | 'invalid';
  cooldownUntil?: number;
  projectId?: string;
  quotaCooldowns?: Record<string, QuotaCooldown>;
  totalCalls: number;
  successfulCalls?: number;
  rateLimitedCalls?: number;
  failedCalls?: number;
  lastOutcomeAt?: number;
  lastStatusCode?: number;
  lastError?: string;
  lastQuotaKind?: string;
  lastQuotaId?: string;
  lastQuotaMetric?: string;
  lastModel?: string;
  createdAt: number;
}

function formatDuration(milliseconds: number): string {
  const seconds = Math.max(0, Math.ceil(milliseconds / 1000));
  const days = Math.floor(seconds / 86_400);
  const hours = Math.floor((seconds % 86_400) / 3_600);
  const minutes = Math.floor((seconds % 3_600) / 60);
  const remainder = seconds % 60;
  if (days) return days + 'd ' + hours + 'h ' + minutes + 'm';
  if (hours) return hours + 'h ' + minutes + 'm ' + remainder + 's';
  if (minutes) return minutes + 'm ' + remainder + 's';
  return remainder + 's';
}

function remainingCooldown(item: VaultKey, now: number): number {
  const own = item.cooldownUntil ?? 0;
  const shared = Object.values(item.quotaCooldowns ?? {}).reduce(
    (latest, cooldown) => Math.max(latest, cooldown.cooldownUntil),
    0,
  );
  return Math.max(0, own, shared) - now;
}

function quotaDescription(item: VaultKey): string {
  const entries = Object.entries(item.quotaCooldowns ?? {});
  if (!entries.length) return '';
  return entries.map(([model, cooldown]) => {
    const kind = cooldown.quotaKind === 'daily' ? 'daily quota' :
      cooldown.quotaKind === 'minute' ? 'per-minute quota' : 'provider quota';
    return model + ' · ' + kind;
  }).join(' · ');
}

export function GeminiKeyVaultPanel({ onError }: { onError: (message: string) => void }) {
  const [keys, setKeys] = useState<VaultKey[]>([]);
  const [secret, setSecret] = useState('');
  const [label, setLabel] = useState('');
  const [projectId, setProjectId] = useState('');
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState('');
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [projectDrafts, setProjectDrafts] = useState<Record<string, string>>({});
  const [now, setNow] = useState(0);

  const load = useCallback(async () => {
    const response = await fetch('/api/studio/gemini-keys', { cache: 'no-store' });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(String(data.error || 'Could not load vault.'));
    setKeys(Array.isArray(data.keys) ? data.keys : []);
  }, []);

  useEffect(() => {
    let mounted = true;
    const refresh = () => {
      void load()
        .catch(error => { if (mounted) onError(error instanceof Error ? error.message : String(error)); })
        .finally(() => { if (mounted) setLoading(false); });
    };
    refresh();
    const poll = window.setInterval(refresh, 5_000);
    const initialTick = window.setTimeout(() => { if (mounted) setNow(Date.now()); }, 0);
    const ticker = window.setInterval(() => setNow(Date.now()), 1_000);
    return () => {
      mounted = false;
      window.clearInterval(poll);
      window.clearInterval(ticker);
      window.clearTimeout(initialTick);
    };
  }, [load, onError]);

  const action = async (method: 'POST' | 'PATCH' | 'DELETE', data: Record<string, string>) => {
    if (busy) return;
    setBusy(true);
    setMessage('');
    onError('');
    try {
      const response = await fetch('/api/studio/gemini-keys', {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(data),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(String(payload.error || 'Gemini key operation failed.'));
      if (method === 'POST') {
        setSecret('');
        setLabel('');
        setProjectId('');
      }
      setDeleteId(null);
      await load();
      setMessage(method === 'POST' ? 'Key saved privately.' :
        method === 'DELETE' ? 'Key deleted.' : 'Key settings updated.');
    } catch (error) {
      onError(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  };

  const orderedKeys = [...keys].sort((a, b) =>
    (a.source === 'environment' ? -1 : b.source === 'environment' ? 1 : 0),
  );

  return (
    <section aria-label="Gemini Multi-Key Vault" className="liquid-glass-card space-y-4 border border-indigo-400/25 p-4 sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-white">Gemini Key Vault</h2>
          <p className="mt-1 max-w-3xl text-xs leading-relaxed text-slate-400">
            Manage your Gemini keys from the home page. Keys with the same Google project ID share a model-specific quota cooldown and request pacing.
          </p>
        </div>
        <button type="button" disabled={busy || loading} onClick={() => void load().catch(error => onError(String(error)))}
          className="rounded-lg border border-white/20 px-3 py-2 text-xs text-indigo-200">Refresh status</button>
      </div>

      <form onSubmit={event => {
        event.preventDefault();
        void action('POST', { key: secret, label, projectId });
      }} className="grid gap-3 sm:grid-cols-2 xl:grid-cols-[minmax(130px,0.8fr)_minmax(180px,1.2fr)_minmax(180px,1fr)_auto] sm:items-end">
        <label className="text-xs text-slate-300">Account label
          <input aria-label="Gemini key label" value={label} maxLength={80} onChange={event => setLabel(event.target.value)}
            placeholder="Account 1 — Main" autoComplete="off" className="studio-step-input mt-2 block w-full p-3" />
        </label>
        <label className="text-xs text-slate-300">Gemini API key
          <input aria-label="New Gemini API key" type="password" value={secret} autoComplete="off" spellCheck={false}
            onChange={event => setSecret(event.target.value)} placeholder="Paste key or .env assignment"
            className="studio-step-input mt-2 block w-full p-3" />
        </label>
        <label className="text-xs text-slate-300">Google project ID
          <input aria-label="Google project ID" value={projectId} maxLength={120} onChange={event => setProjectId(event.target.value)}
            placeholder="Same ID for keys in one project" autoComplete="off"
            className="studio-step-input mt-2 block w-full p-3" />
        </label>
        <button type="submit" disabled={busy || !label.trim() || !secret.trim()}
          className="liquid-btn-primary px-4 py-3 text-xs">Add key</button>
      </form>
      {message && <p role="status" className="text-xs text-emerald-200">{message}</p>}
      {loading && <p role="status" className="text-xs text-slate-400">Loading key status…</p>}
      {!loading && !orderedKeys.length && <p className="rounded-xl border border-white/10 p-3 text-xs text-slate-400">
        No keys are configured yet. Add a key above or configure GEMINI_API_KEY in .env.local.
      </p>}

      <div className="space-y-3">
        {orderedKeys.map(item => {
          const remaining = remainingCooldown(item, now);
          const displayStatus = item.status === 'invalid' ? 'invalid' : remaining > 0 ? 'cooldown' : 'active';
          const quotaInfo = quotaDescription(item);
          const isEnvironment = item.source === 'environment';
          return (
            <article key={item.id} className="rounded-xl border border-white/10 bg-black/15 p-3 sm:p-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="truncate text-sm font-semibold text-white">{item.label}</p>
                    {isEnvironment && <span className="rounded-md border border-sky-400/25 bg-sky-400/10 px-2 py-0.5 text-[10px] text-sky-200">.env.local · session stats</span>}
                    <span className={'text-xs ' + (displayStatus === 'active' ? 'text-emerald-300' : displayStatus === 'cooldown' ? 'text-amber-300' : 'text-rose-300')}>
                      {displayStatus === 'active' ? '● Active' : displayStatus === 'cooldown' ? '○ Cooldown' : '× Disabled / Invalid'}
                    </span>
                  </div>
                  <p className="mt-1 font-mono text-xs text-slate-400">{item.maskedKey}</p>
                  <p className="mt-1 text-xs text-slate-400">
                    {item.projectId ? 'Project: ' + item.projectId : 'Project ID not set'}
                    {' · '}{item.totalCalls} attempts
                    {' · '}{item.successfulCalls ?? 0} successful
                    {' · '}{item.rateLimitedCalls ?? 0} rate limited
                    {' · '}{item.failedCalls ?? 0} other failures
                  </p>
                  {remaining > 0 && <p className="mt-2 text-xs font-medium text-amber-200">
                    Available in {formatDuration(remaining)}
                    {item.cooldownUntil && <span className="font-normal text-slate-400"> · Expires {new Date(Math.max(item.cooldownUntil, ...Object.values(item.quotaCooldowns ?? {}).map(q => q.cooldownUntil))).toLocaleTimeString()}</span>}
                  </p>}
                  {quotaInfo && <p className="mt-1 text-[11px] text-amber-200/80">{quotaInfo}</p>}
                  {item.lastOutcomeAt && <p className="mt-1 text-[11px] text-slate-500">
                    Last request: {new Date(item.lastOutcomeAt).toLocaleString()}
                    {item.lastStatusCode !== undefined ? ' · HTTP ' + (item.lastStatusCode || 'network error') : ''}
                    {item.lastModel ? ' · ' + item.lastModel : ''}
                  </p>}
                  {item.lastError && <p className="mt-1 break-words text-[11px] text-rose-200/80">{item.lastError}</p>}
                  {isEnvironment && displayStatus === 'invalid' && <p className="mt-1 text-[11px] text-amber-200/80">
                    Correct GEMINI_API_KEY in .env.local and restart Abekyo. The environment credential is read-only here.
                  </p>}
                  {item.lastQuotaId && <p className="mt-1 break-all text-[10px] text-slate-500">Quota: {item.lastQuotaId}{item.lastQuotaMetric ? ' · ' + item.lastQuotaMetric : ''}</p>}
                </div>
                {!isEnvironment && <div className="flex flex-wrap gap-2">
                  {displayStatus === 'invalid' ?
                    <button type="button" disabled={busy} onClick={() => void action('PATCH', { id: item.id, action: 'activate' })}
                      className="rounded-lg border border-emerald-500/30 px-3 py-2 text-xs text-emerald-200">Reactivate</button> :
                    displayStatus === 'active' ?
                      <button type="button" disabled={busy} onClick={() => void action('PATCH', { id: item.id, action: 'disable' })}
                        className="rounded-lg border border-white/20 px-3 py-2 text-xs text-slate-200">Disable</button> :
                      <span className="self-center text-[11px] text-amber-200/80">Cooldown managed automatically</span>}
                  <button type="button" disabled={busy} onClick={() => {
                    if (deleteId !== item.id) { setDeleteId(item.id); return; }
                    void action('DELETE', { id: item.id });
                  }} className="rounded-lg border border-rose-500/25 px-3 py-2 text-xs text-rose-300">
                    {deleteId === item.id ? 'Confirm delete?' : 'Delete'}
                  </button>
                </div>}
              </div>
              {!isEnvironment && <div className="mt-3 flex flex-wrap items-end gap-2 border-t border-white/5 pt-3">
                <label className="min-w-[220px] flex-1 text-[11px] text-slate-400">Google project ID
                  <input aria-label={'Project ID for ' + item.label}
                    value={projectDrafts[item.id] ?? item.projectId ?? ''}
                    onChange={event => setProjectDrafts(current => ({ ...current, [item.id]: event.target.value }))}
                    maxLength={120} className="studio-step-input mt-1 block w-full px-3 py-2 text-xs"
                    placeholder="Enter exact project ID to group shared quotas" />
                </label>
                <button type="button" disabled={busy}
                  onClick={() => void action('PATCH', { id: item.id, action: 'set-project', projectId: projectDrafts[item.id] ?? item.projectId ?? '' })}
                  className="rounded-lg border border-indigo-400/30 px-3 py-2 text-xs text-indigo-200">Save project ID</button>
              </div>}
              {!item.projectId && <p className="mt-2 text-[11px] text-amber-200/75">
                Add the exact Google Cloud project ID. Without it, Abekyo cannot know which other credentials share this project’s quota.
              </p>}
            </article>
          );
        })}
      </div>

      <p className="text-xs leading-relaxed text-slate-500">
        API secrets remain in .studio-private/gemini_keys.json and are never returned to the browser. The environment key is read from GEMINI_API_KEY; its counters are held in server memory and restart when the server restarts. Set GEMINI_PROJECT_ID beside it in .env.local to group it with the matching project.
      </p>
    </section>
  );
}
