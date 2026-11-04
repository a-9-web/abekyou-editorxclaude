'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';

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

function effectiveCooldownUntil(item: VaultKey): number {
  return Math.max(
    item.cooldownUntil ?? 0,
    ...Object.values(item.quotaCooldowns ?? {}).map(value => value.cooldownUntil),
    0,
  );
}

function quotaDescription(item: VaultKey): string {
  const entries = Object.entries(item.quotaCooldowns ?? {});
  if (!entries.length) return '';
  return entries.map(([model, cooldown]) => {
    const kind = cooldown.quotaKind === 'daily' ? 'daily limit' :
      cooldown.quotaKind === 'minute' ? 'per-minute limit' : 'provider limit';
    return model + ' · ' + kind;
  }).join(' · ');
}

export function GeminiKeyVaultPanel({ onError }: { onError: (message: string) => void }) {
  const [keys, setKeys] = useState<VaultKey[]>([]);
  const [expanded, setExpanded] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const [secret, setSecret] = useState('');
  const [label, setLabel] = useState('');
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState('');
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [editingLabelId, setEditingLabelId] = useState<string | null>(null);
  const [labelDraft, setLabelDraft] = useState('');
  const [now, setNow] = useState(0);

  const load = useCallback(async () => {
    const response = await fetch('/api/studio/gemini-keys', { cache: 'no-store' });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(String(data.error || 'Could not load key vault.'));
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
    const poll = window.setInterval(refresh, 15_000);
    const initialTick = window.setTimeout(() => { if (mounted) setNow(Date.now()); }, 0);
    const ticker = window.setInterval(() => setNow(Date.now()), 1_000);
    return () => {
      mounted = false;
      window.clearInterval(poll);
      window.clearTimeout(initialTick);
      window.clearInterval(ticker);
    };
  }, [load, onError]);

  const orderedKeys = useMemo(() => [...keys].sort((a, b) =>
    a.source === 'environment' ? -1 : b.source === 'environment' ? 1 : 0,
  ), [keys]);
  const readyCount = keys.filter(item =>
    item.status !== 'invalid' && effectiveCooldownUntil(item) <= now,
  ).length;
  const cooldownCount = keys.filter(item =>
    item.status !== 'invalid' && effectiveCooldownUntil(item) > now,
  ).length;
  const invalidCount = keys.filter(item => item.status === 'invalid').length;

  const action = async (
    method: 'POST' | 'PATCH' | 'DELETE',
    data: Record<string, string>,
  ) => {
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
      if (!response.ok) throw new Error(String(payload.error || 'Key vault operation failed.'));
      if (method === 'POST') {
        setSecret('');
        setLabel('');
        setAddOpen(false);
      }
      if (method === 'PATCH' && data.action === 'rename') {
        setEditingLabelId(null);
        setLabelDraft('');
      }
      setDeleteId(null);
      await load();
      setMessage(method === 'POST' ? 'Account key saved privately.' :
        method === 'DELETE' ? 'Account key deleted.' : 'Account settings updated.');
    } catch (error) {
      onError(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section aria-label="Gemini account vault"
      className="liquid-glass-card space-y-3 border border-indigo-400/20 p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-base font-semibold text-white">Gemini accounts</h2>
            <span className="rounded-full border border-white/10 bg-white/[0.04] px-2.5 py-1 text-[10px] text-slate-300">
              {loading ? 'Loading…' : keys.length + ' connected'}
            </span>
          </div>
          <p className="mt-1 text-xs text-slate-400">
            {loading ? 'Checking account availability.' :
              readyCount + ' ready' + (cooldownCount ? ' · ' + cooldownCount + ' cooling down' : '') +
              (invalidCount ? ' · ' + invalidCount + ' disabled' : '')}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" disabled={loading}
            onClick={() => void load().catch(error => onError(error instanceof Error ? error.message : String(error)))}
            className="rounded-lg border border-white/10 px-3 py-2 text-xs text-slate-300 hover:bg-white/[0.05]">
            Refresh
          </button>
          <button type="button" aria-expanded={expanded} aria-controls="gemini-account-manager"
            onClick={() => {
              setExpanded(value => !value);
              if (expanded) { setAddOpen(false); setEditingLabelId(null); setDeleteId(null); }
            }}
            className="rounded-lg border border-indigo-400/30 bg-indigo-400/[0.06] px-3 py-2 text-xs font-semibold text-indigo-100 hover:bg-indigo-400/[0.12]">
            {expanded ? 'Close manager' : 'Manage accounts'}
            <span aria-hidden="true" className="ml-2">{expanded ? '−' : '＋'}</span>
          </button>
        </div>
      </div>

      {!expanded && (
        <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
          {orderedKeys.map(item => {
            const until = effectiveCooldownUntil(item);
            const remaining = Math.max(0, until - now);
            const status = item.status === 'invalid' ? 'disabled' :
              item.status === 'cooldown' || remaining > 0 ? 'cooldown' : 'ready';
            return (
              <div key={item.id} className="rounded-xl border border-white/10 bg-black/10 px-3 py-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="truncate text-sm font-semibold text-white">{item.label}</p>
                  <span className={'text-[11px] ' + (status === 'ready' ? 'text-emerald-300' :
                    status === 'cooldown' ? 'text-amber-300' : 'text-rose-300')}>
                    {status === 'ready' ? '● Ready' : status === 'cooldown' ? '○ Cooling down' : '× Disabled'}
                  </span>
                </div>
                <p className="mt-1 font-mono text-[11px] text-slate-400">{item.maskedKey}</p>
                <p className="mt-1 text-[11px] text-slate-500">
                  {item.totalCalls} requests · {item.successfulCalls ?? 0} successful
                </p>
                {remaining > 0 && (
                  <p className="mt-1 text-[11px] text-amber-200">Ready in {formatDuration(remaining)}</p>
                )}
              </div>
            );
          })}
          {!loading && !orderedKeys.length && (
            <p className="rounded-xl border border-white/10 px-3 py-3 text-xs text-slate-400">
              No Gemini accounts yet. Select Manage accounts to add your first key.
            </p>
          )}
        </div>
      )}

      {expanded && (
        <div id="gemini-account-manager" className="space-y-3 border-t border-white/10 pt-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-sm font-semibold text-white">Connected accounts</p>
              <p className="mt-1 text-xs text-slate-500">Names help you identify the Google account. The original key is never shown again.</p>
            </div>
            <button type="button" disabled={busy} onClick={() => {
              setAddOpen(value => !value);
              setEditingLabelId(null);
              setDeleteId(null);
            }} className="liquid-btn-primary px-3 py-2 text-xs">
              {addOpen ? 'Cancel' : '+ Add account'}
            </button>
          </div>

          {addOpen && (
            <form onSubmit={event => {
              event.preventDefault();
              void action('POST', { key: secret, label });
            }} className="grid gap-3 rounded-xl border border-indigo-400/20 bg-indigo-400/[0.035] p-3 sm:grid-cols-[minmax(150px,0.8fr)_minmax(200px,1.2fr)_auto] sm:items-end">
              <label className="text-xs text-slate-300">Account name
                <input aria-label="Gemini key label" value={label} maxLength={80}
                  onChange={event => setLabel(event.target.value)}
                  placeholder="Google account 1" autoComplete="off"
                  className="studio-step-input mt-2 block w-full p-3" />
              </label>
              <label className="text-xs text-slate-300">Gemini API key
                <input aria-label="New Gemini API key" type="password" value={secret}
                  autoComplete="new-password" spellCheck={false}
                  onChange={event => setSecret(event.target.value)}
                  placeholder="Paste API key" className="studio-step-input mt-2 block w-full p-3" />
              </label>
              <button type="submit" disabled={busy || !label.trim() || !secret.trim()}
                className="liquid-btn-primary px-4 py-3 text-xs">Save account</button>
            </form>
          )}

          {message && <p role="status" className="text-xs text-emerald-200">{message}</p>}
          {!loading && !orderedKeys.length && (
            <p className="rounded-xl border border-white/10 p-4 text-xs text-slate-400">
              No Gemini accounts are configured. Add your first account above or configure GEMINI_API_KEY in .env.local.
            </p>
          )}

          <div className="space-y-2">
            {orderedKeys.map(item => {
              const until = effectiveCooldownUntil(item);
              const remaining = Math.max(0, until - now);
              const status = item.status === 'invalid' ? 'invalid' :
                item.status === 'cooldown' || remaining > 0 ? 'cooldown' : 'active';
              const isEnvironment = item.source === 'environment';
              return (
                <article key={item.id} className="rounded-xl border border-white/10 bg-black/15 p-3 sm:p-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="truncate text-sm font-semibold text-white">{item.label}</p>
                        {isEnvironment && <span className="rounded-md border border-sky-400/25 bg-sky-400/10 px-2 py-0.5 text-[10px] text-sky-200">.env.local</span>}
                        <span className={'text-xs ' + (status === 'active' ? 'text-emerald-300' :
                          status === 'cooldown' ? 'text-amber-300' : 'text-rose-300')}>
                          {status === 'active' ? '● Ready' : status === 'cooldown' ? '○ Cooldown' : '× Disabled'}
                        </span>
                      </div>
                      <p className="mt-1 font-mono text-xs text-slate-400">{item.maskedKey}</p>
                      <p className="mt-1 text-xs text-slate-500">
                        {item.totalCalls} attempts · {item.successfulCalls ?? 0} successful ·
                        {' '}{item.rateLimitedCalls ?? 0} rate limited · {item.failedCalls ?? 0} other failures
                      </p>
                      {remaining > 0 && (
                        <p className="mt-2 text-xs font-medium text-amber-200">
                          Available in {formatDuration(remaining)}
                          <span className="ml-2 font-normal text-slate-500">· {new Date(until).toLocaleTimeString()}</span>
                        </p>
                      )}
                      {quotaDescription(item) && <p className="mt-1 text-[11px] text-amber-200/80">{quotaDescription(item)}</p>}
                      {item.lastOutcomeAt && <p className="mt-1 text-[11px] text-slate-500">
                        Last request: {new Date(item.lastOutcomeAt).toLocaleString()}
                        {item.lastStatusCode !== undefined ? ' · HTTP ' + (item.lastStatusCode || 'network error') : ''}
                        {item.lastModel ? ' · ' + item.lastModel : ''}
                      </p>}
                      {item.lastError && <p className="mt-1 break-words text-[11px] text-rose-200/80">{item.lastError}</p>}
                      {item.lastQuotaId && <p className="mt-1 break-all text-[10px] text-slate-500">
                        Quota: {item.lastQuotaId}{item.lastQuotaMetric ? ' · ' + item.lastQuotaMetric : ''}
                      </p>}
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {!isEnvironment && (
                        <button type="button" disabled={busy}
                          onClick={() => {
                            setEditingLabelId(item.id);
                            setLabelDraft(item.label);
                            setAddOpen(false);
                            setDeleteId(null);
                          }}
                          className="rounded-lg border border-white/15 px-3 py-2 text-xs text-slate-200">Rename</button>
                      )}
                      {!isEnvironment && (status === 'invalid' ?
                        <button type="button" disabled={busy}
                          onClick={() => void action('PATCH', { id: item.id, action: 'activate' })}
                          className="rounded-lg border border-emerald-500/30 px-3 py-2 text-xs text-emerald-200">Reactivate</button> :
                        status === 'active' ?
                          <button type="button" disabled={busy}
                            onClick={() => void action('PATCH', { id: item.id, action: 'disable' })}
                            className="rounded-lg border border-white/15 px-3 py-2 text-xs text-slate-200">Disable</button> :
                          <span className="self-center text-[11px] text-amber-200/80">Cooldown is automatic</span>)}
                      {!isEnvironment && (
                        <button type="button" disabled={busy} onClick={() => {
                          if (deleteId !== item.id) { setDeleteId(item.id); return; }
                          void action('DELETE', { id: item.id });
                        }} className="rounded-lg border border-rose-500/25 px-3 py-2 text-xs text-rose-300">
                          {deleteId === item.id ? 'Confirm delete?' : 'Delete'}
                        </button>
                      )}
                    </div>
                  </div>

                  {editingLabelId === item.id && (
                    <form onSubmit={event => {
                      event.preventDefault();
                      void action('PATCH', { id: item.id, action: 'rename', label: labelDraft });
                    }} className="mt-3 flex flex-wrap items-end gap-2 border-t border-white/5 pt-3">
                      <label className="min-w-[180px] flex-1 text-xs text-slate-400">Account name
                        <input aria-label={'Rename ' + item.label} value={labelDraft} maxLength={80}
                          onChange={event => setLabelDraft(event.target.value)}
                          className="studio-step-input mt-1 block w-full px-3 py-2 text-xs" />
                      </label>
                      <button type="submit" disabled={busy || !labelDraft.trim()}
                        className="rounded-lg border border-indigo-400/30 px-3 py-2 text-xs text-indigo-200">Save name</button>
                      <button type="button" disabled={busy} onClick={() => {
                        setEditingLabelId(null); setLabelDraft('');
                      }} className="rounded-lg border border-white/10 px-3 py-2 text-xs text-slate-400">Cancel</button>
                    </form>
                  )}
                  {isEnvironment && status === 'invalid' && <p className="mt-2 text-[11px] text-amber-200/80">
                    Correct GEMINI_API_KEY in .env.local and restart Abekyo. This environment key is read-only here.
                  </p>}
                </article>
              );
            })}
          </div>
          <p className="text-[11px] leading-relaxed text-slate-500">
            Account names are for your reference; each distinct saved API key is paced separately and used as its own quota account. API secrets remain private in .studio-private/gemini_keys.json and are never returned to the browser. Environment-key usage counters reset when the server restarts.
          </p>
        </div>
      )}
    </section>
  );
}
