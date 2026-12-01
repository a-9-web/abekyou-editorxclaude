import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, writeFile, chmod, rm } from 'node:fs/promises';
import path from 'node:path';
import {
  diagnoseGeminiResponse,
  type GeminiProviderDiagnostic,
  type GeminiQuotaKind,
} from './gemini-quota-diagnostics';

const storeFolder = process.env.NODE_ENV === 'test'
  ? path.join('.studio-private-test', String(process.env.VITEST_WORKER_ID || process.pid))
  : '.studio-private';
export const GEMINI_VAULT_PATH = path.join(process.cwd(), storeFolder, 'gemini_keys.json');

export type GeminiKeyStatus = 'active' | 'cooldown' | 'invalid';
export type GeminiRequestOutcome = 'ok' | 'rate-limited' | 'invalid' | 'transient' | 'failure';
export interface QuotaCooldown {
  cooldownUntil: number;
  quotaKind: GeminiQuotaKind;
  quotaId?: string;
  quotaMetric?: string;
}
export interface StoredGeminiKey {
  id: string;
  key: string;
  label: string;
  maskedKey: string;
  status: GeminiKeyStatus;
  cooldownUntil?: number;
  projectId?: string;
  quotaCooldowns?: Record<string, QuotaCooldown>;
  totalCalls: number;
  successfulCalls?: number;
  rateLimitedCalls?: number;
  failedCalls?: number;
  lastUsedAt?: number;
  lastOutcomeAt?: number;
  lastStatusCode?: number;
  lastError?: string;
  lastQuotaKind?: GeminiQuotaKind;
  lastQuotaId?: string;
  lastQuotaMetric?: string;
  lastModel?: string;
  createdAt: number;
}
export type PublicGeminiKey = Omit<StoredGeminiKey, 'key'> & {
  source?: 'vault' | 'environment';
};

// Keep each separately configured Google account below the observed 3 RPM free-tier ceiling.
// 20.5 seconds leaves a small safety margin beneath one request per 20 seconds.
export const GEMINI_KEY_INTERVAL_MS = 20_500;
export const DEFAULT_GEMINI_PROJECT_INTERVAL_MS = 20_500;
const MAX_KEYS = 30;
const ENV_KEY_ID = 'env-key';

export function normalizeGeminiKeyInput(input: string): string {
  let key = input.trim();
  key = key.replace(/^(?:export\s+)?(?:GEMINI_API_KEY|GOOGLE_API_KEY)\s*=\s*/, '').trim();
  if ((key.startsWith('"') && key.endsWith('"')) ||
      (key.startsWith("'") && key.endsWith("'"))) key = key.slice(1, -1);
  return key.trim();
}
export function isPlausibleGeminiKey(value: string): boolean {
  return value.length >= 20 && value.length <= 512 && /^[\x21-\x7e]+$/.test(value);
}
export function maskGeminiKey(key: string): string {
  return key.length > 12 ? key.slice(0, 6) + '…' + key.slice(-4) : '••••••';
}

interface SessionStats {
  status: 'active' | 'invalid';
  lastUsedAt: number;
  totalCalls: number;
  successfulCalls: number;
  rateLimitedCalls: number;
  failedCalls: number;
  cooldownUntil: number;
  quotaCooldowns: Record<string, QuotaCooldown>;
  lastOutcomeAt?: number;
  lastStatusCode?: number;
  lastError?: string;
  lastQuotaKind?: GeminiQuotaKind;
  lastQuotaId?: string;
  lastQuotaMetric?: string;
  lastModel?: string;
}
const envStats: SessionStats = {
  status: 'active',
  lastUsedAt: 0, totalCalls: 0, successfulCalls: 0, rateLimitedCalls: 0,
  failedCalls: 0, cooldownUntil: 0, quotaCooldowns: {},
};
const inflight = new Set<string>();
let serial: Promise<void> = Promise.resolve();

function transaction<T>(action: () => Promise<T>): Promise<T> {
  const pending = serial.then(action, action);
  serial = pending.then(() => {}, () => {});
  return pending;
}
function configuredEnvironmentKey(): string | undefined {
  const value = process.env.GEMINI_API_KEY?.trim();
  return value || undefined;
}
function environmentProjectId(): string | undefined {
  const value = process.env.GEMINI_PROJECT_ID?.trim();
  return value ? value.slice(0, 120) : undefined;
}
export function geminiProjectIntervalMs(): number {
  const value = Number(process.env.GEMINI_PROJECT_INTERVAL_MS);
  if (!Number.isFinite(value) || value <= 0) return DEFAULT_GEMINI_PROJECT_INTERVAL_MS;
  return Math.max(GEMINI_KEY_INTERVAL_MS, Math.min(120_000, Math.floor(value)));
}
function modelKey(model?: string): string {
  return model || 'default';
}
function groupId(id: string, projectId: string | undefined, model?: string): string {
  return (projectId ? 'project:' + projectId : 'key:' + id) + ':' + modelKey(model);
}
function cooldownFor(cooldowns: Record<string, QuotaCooldown> | undefined, model?: string): number {
  return cooldowns?.[modelKey(model)]?.cooldownUntil ?? 0;
}
async function loadUnsafe(): Promise<StoredGeminiKey[]> {
  try {
    const raw = JSON.parse(await readFile(GEMINI_VAULT_PATH, 'utf8')) as unknown;
    if (!Array.isArray(raw)) throw new Error('Gemini vault is not an array.');
    return raw as StoredGeminiKey[];
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    await mkdir(path.dirname(GEMINI_VAULT_PATH), { recursive: true, mode: 0o700 });
    try { await writeFile(GEMINI_VAULT_PATH, '[]\n', { flag: 'wx', mode: 0o600 }); }
    catch (err) { if ((err as NodeJS.ErrnoException).code !== 'EEXIST') throw err; }
    return JSON.parse(await readFile(GEMINI_VAULT_PATH, 'utf8')) as StoredGeminiKey[];
  }
}
async function saveUnsafe(keys: StoredGeminiKey[]): Promise<void> {
  await mkdir(path.dirname(GEMINI_VAULT_PATH), { recursive: true, mode: 0o700 });
  const tmp = GEMINI_VAULT_PATH + '.' + randomUUID() + '.tmp';
  try {
    await writeFile(tmp, JSON.stringify(keys, null, 2) + '\n', { mode: 0o600 });
    await chmod(tmp, 0o600).catch(() => {});
    await rename(tmp, GEMINI_VAULT_PATH);
  } finally { await rm(tmp, { force: true }).catch(() => {}); }
}
function normalizeExpired(keys: StoredGeminiKey[], now: number): boolean {
  let changed = false;
  for (const key of keys) {
    if (key.status === 'cooldown' && (key.cooldownUntil ?? 0) <= now) {
      key.status = 'active';
      delete key.cooldownUntil;
      changed = true;
    }
    if (key.quotaCooldowns) {
      for (const [model, cooldown] of Object.entries(key.quotaCooldowns)) {
        if (cooldown.cooldownUntil <= now) { delete key.quotaCooldowns[model]; changed = true; }
      }
      if (!Object.keys(key.quotaCooldowns).length) { delete key.quotaCooldowns; changed = true; }
    }
  }
  for (const [model, cooldown] of Object.entries(envStats.quotaCooldowns)) {
    if (cooldown.cooldownUntil <= now) delete envStats.quotaCooldowns[model];
  }
  if (envStats.cooldownUntil <= now) envStats.cooldownUntil = 0;
  return changed;
}
function safeKey(key: StoredGeminiKey): PublicGeminiKey {
  const { key: secret, ...metadata } = key;
  void secret;
  const now = Date.now();
  const activeCooldowns = Object.values(key.quotaCooldowns ?? {}).filter(item => item.cooldownUntil > now);
  const cooldownUntil = Math.max(key.cooldownUntil ?? 0, ...activeCooldowns.map(item => item.cooldownUntil), 0);
  return {
    ...metadata,
    status: key.status === 'invalid' ? 'invalid' : cooldownUntil > now ? 'cooldown' : 'active',
    ...(cooldownUntil > now ? { cooldownUntil } : {}),
    source: 'vault',
  };
}
function envPublicKey(now: number): PublicGeminiKey | null {
  const secret = configuredEnvironmentKey();
  if (!secret) return null;
  const quotaCooldowns = Object.keys(envStats.quotaCooldowns).length
    ? { ...envStats.quotaCooldowns } : undefined;
  const allCooldowns = Object.values(quotaCooldowns ?? {});
  const cooldownUntil = Math.max(envStats.cooldownUntil, ...allCooldowns.map(item => item.cooldownUntil), 0);
  return {
    id: ENV_KEY_ID,
    label: 'Default environment key',
    maskedKey: maskGeminiKey(secret),
    status: envStats.status === 'invalid' ? 'invalid' : cooldownUntil > now ? 'cooldown' : 'active',
    ...(cooldownUntil > now ? { cooldownUntil } : {}),
    ...(environmentProjectId() ? { projectId: environmentProjectId() } : {}),
    ...(quotaCooldowns ? { quotaCooldowns } : {}),
    totalCalls: envStats.totalCalls,
    successfulCalls: envStats.successfulCalls,
    rateLimitedCalls: envStats.rateLimitedCalls,
    failedCalls: envStats.failedCalls,
    ...(envStats.lastUsedAt ? { lastUsedAt: envStats.lastUsedAt } : {}),
    ...(envStats.lastOutcomeAt ? { lastOutcomeAt: envStats.lastOutcomeAt } : {}),
    ...(envStats.lastStatusCode !== undefined ? { lastStatusCode: envStats.lastStatusCode } : {}),
    ...(envStats.lastError ? { lastError: envStats.lastError } : {}),
    ...(envStats.lastQuotaKind ? { lastQuotaKind: envStats.lastQuotaKind } : {}),
    ...(envStats.lastQuotaId ? { lastQuotaId: envStats.lastQuotaId } : {}),
    ...(envStats.lastQuotaMetric ? { lastQuotaMetric: envStats.lastQuotaMetric } : {}),
    ...(envStats.lastModel ? { lastModel: envStats.lastModel } : {}),
    createdAt: 0,
    source: 'environment',
  };
}

export async function listGeminiKeys(): Promise<PublicGeminiKey[]> {
  return transaction(async () => {
    const keys = await loadUnsafe();
    if (normalizeExpired(keys, Date.now())) await saveUnsafe(keys);
    const result = keys.map(safeKey);
    const env = envPublicKey(Date.now());
    if (env) result.unshift(env);
    return result;
  });
}
export async function addGeminiKey(value: string, label: string, projectId?: string): Promise<PublicGeminiKey> {
  const secret = normalizeGeminiKeyInput(value);
  if (!isPlausibleGeminiKey(secret))
    throw new Error('Paste a complete Gemini API key (20–512 characters, no spaces or line breaks).');
  if (!label.trim() || label.trim().length > 80) throw new Error('Label must be 1–80 characters.');
  const cleanProjectId = projectId?.trim();
  if (cleanProjectId && (cleanProjectId.length > 120 || /[\r\n]/.test(cleanProjectId)))
    throw new Error('Google project ID must be 1–120 characters on one line.');
  return transaction(async () => {
    const keys = await loadUnsafe();
    if (keys.length >= MAX_KEYS) throw new Error('Key vault supports at most 30 saved keys.');
    if (keys.some(item => item.key === secret) || configuredEnvironmentKey() === secret)
      throw new Error('This Gemini key is already stored or configured.');
    const item: StoredGeminiKey = {
      id: randomUUID(), key: secret, label: label.trim(), maskedKey: maskGeminiKey(secret),
      status: 'active', totalCalls: 0, successfulCalls: 0, rateLimitedCalls: 0, failedCalls: 0,
      ...(cleanProjectId ? { projectId: cleanProjectId } : {}),
      createdAt: Date.now(),
    };
    keys.push(item);
    await saveUnsafe(keys);
    return safeKey(item);
  });
}
export async function deleteGeminiKey(id: string): Promise<boolean> {
  if (id === ENV_KEY_ID) return false;
  return transaction(async () => {
    const keys = await loadUnsafe();
    const index = keys.findIndex(item => item.id === id);
    if (index < 0) return false;
    if (inflight.has(id)) throw new Error('This key is processing a request. Try again after it finishes.');
    keys.splice(index, 1);
    await saveUnsafe(keys);
    return true;
  });
}
export async function updateGeminiKey(
  id: string,
  action: 'activate' | 'disable' | 'set-project' | 'rename',
  projectId?: string,
): Promise<PublicGeminiKey | null> {
  if (id === ENV_KEY_ID) return null;
  return transaction(async () => {
    const keys = await loadUnsafe();
    const found = keys.find(item => item.id === id);
    if (!found) return null;
    if (inflight.has(id)) throw new Error('Cannot modify a key during synthesis.');
    if (action === 'rename') {
      const clean = projectId?.trim() ?? '';
      if (!clean || clean.length > 80 || /[\r\n]/.test(clean)) throw new Error('Account name must be 1–80 characters on one line.');
      found.label = clean;
    } else if (action === 'set-project') {
      const clean = projectId?.trim() ?? '';
      if (clean.length > 120 || /[\r\n]/.test(clean)) throw new Error('Google project ID must be at most 120 characters.');
      if (clean) found.projectId = clean;
      else delete found.projectId;
      delete found.quotaCooldowns;
      found.status = 'active';
      delete found.cooldownUntil;
    } else {
      found.status = action === 'activate' ? 'active' : 'invalid';
      delete found.cooldownUntil;
      if (action === 'activate') delete found.quotaCooldowns;
    }
    await saveUnsafe(keys);
    return safeKey(found);
  });
}

export interface KeyLease {
  id: string;
  apiKey: string;
  label: string;
  projectId?: string;
  groupId: string;
}
export interface KeyAvailability {
  nextRetryMs: number;
  configured: number;
  diagnostic?: GeminiProviderDiagnostic;
}
export type AcquireResult =
  | { lease: KeyLease; availability?: never }
  | { lease?: never; availability: KeyAvailability };

interface Candidate {
  id: string;
  projectId?: string;
  groupId: string;
  lastUsedAt: number;
  cooldownUntil: number;
  projectCooldownUntil: number;
  quotaCooldown?: QuotaCooldown;
  secret: string;
  label: string;
}
function candidatesFor(keys: StoredGeminiKey[], model?: string): Candidate[] {
  const candidates: Candidate[] = keys.filter(item => item.status !== 'invalid').map(item => ({
    id: item.id,
    projectId: item.projectId,
    groupId: groupId(item.id, item.projectId, model),
    lastUsedAt: item.lastUsedAt ?? 0,
    cooldownUntil: item.cooldownUntil ?? 0,
    projectCooldownUntil: cooldownFor(item.quotaCooldowns, model),
    quotaCooldown: item.quotaCooldowns?.[modelKey(model)],
    secret: item.key,
    label: item.label,
  }));
  const envKey = configuredEnvironmentKey();
  if (envKey && envStats.status !== 'invalid') candidates.push({
    id: ENV_KEY_ID,
    projectId: environmentProjectId(),
    groupId: groupId(ENV_KEY_ID, environmentProjectId(), model),
    lastUsedAt: envStats.lastUsedAt,
    cooldownUntil: envStats.cooldownUntil,
    projectCooldownUntil: cooldownFor(envStats.quotaCooldowns, model),
    quotaCooldown: envStats.quotaCooldowns[modelKey(model)],
    secret: envKey,
    label: 'Default environment key',
  });
  return candidates;
}
function groupReadyAt(candidates: Candidate[], group: string): number {
  const members = candidates.filter(item => item.groupId === group);
  const latestUse = Math.max(0, ...members.map(item => item.lastUsedAt));
  const hasKnownProject = members.some(item => item.projectId);
  const projectIntervalUntil = hasKnownProject && latestUse ? latestUse + geminiProjectIntervalMs() : 0;
  const projectQuotaUntil = Math.max(0, ...members.map(item => item.projectCooldownUntil));
  return Math.max(projectIntervalUntil, projectQuotaUntil);
}
function nextAvailability(
  candidates: Candidate[],
  now: number,
): { nextRetryMs: number; diagnostic?: GeminiProviderDiagnostic } {
  const groups = Array.from(new Set(candidates.map(item => item.groupId)));
  if (!groups.length) return { nextRetryMs: 0 };
  const options = groups.map(group => {
    const groupTime = groupReadyAt(candidates, group);
    const members = candidates.filter(item => item.groupId === group);
    const memberReady = members
      .filter(item => !inflight.has(item.id))
      .map(item => Math.max(groupTime, item.cooldownUntil, item.projectCooldownUntil,
        item.lastUsedAt ? item.lastUsedAt + GEMINI_KEY_INTERVAL_MS : 0));
    const inflightDelay = members.some(item => inflight.has(item.id)) ? 1_500 : 0;
    const earliestMember = memberReady.length ? Math.min(...memberReady) : now + inflightDelay;
    return { group, members, delay: Math.max(0, earliestMember - now) };
  });
  const selected = options.sort((a, b) => a.delay - b.delay)[0];
  const cooling = selected.members.filter(item => item.projectCooldownUntil > now && item.quotaCooldown)
    .sort((a, b) => a.projectCooldownUntil - b.projectCooldownUntil)[0];
  const diagnostic = cooling?.quotaCooldown ? {
    statusCode: 429,
    providerStatus: 'RESOURCE_EXHAUSTED',
    message: cooling.quotaCooldown.quotaKind === 'daily'
      ? 'The daily project quota for this model is still exhausted.'
      : cooling.quotaCooldown.quotaKind === 'minute'
        ? 'The per-minute project quota for this model is still active.'
        : 'The provider quota cooldown for this model is still active.',
    quotaKind: cooling.quotaCooldown.quotaKind,
    ...(cooling.quotaCooldown.quotaId ? { quotaId: cooling.quotaCooldown.quotaId } : {}),
    ...(cooling.quotaCooldown.quotaMetric ? { quotaMetric: cooling.quotaCooldown.quotaMetric } : {}),
    retryAfterMs: cooling.projectCooldownUntil - now,
    cooldownUntil: cooling.projectCooldownUntil,
  } satisfies GeminiProviderDiagnostic : undefined;
  return {
    nextRetryMs: selected.delay > 0 ? selected.delay : 1_000,
    ...(diagnostic ? { diagnostic } : {}),
  };
}
export async function acquireGeminiKey(
  excludeGroups: ReadonlySet<string> = new Set(),
  model?: string,
): Promise<AcquireResult> {
  return transaction(async () => {
    const keys = await loadUnsafe();
    const now = Date.now();
    if (normalizeExpired(keys, now)) await saveUnsafe(keys);
    const candidates = candidatesFor(keys, model);
    const ready = candidates.filter(candidate => {
      const groupReady = groupReadyAt(candidates, candidate.groupId);
      const perKeyReadyAt = candidate.lastUsedAt
        ? candidate.lastUsedAt + GEMINI_KEY_INTERVAL_MS : 0;
      return !excludeGroups.has(candidate.groupId) &&
        candidate.cooldownUntil <= now &&
        candidate.projectCooldownUntil <= now &&
        groupReady <= now &&
        perKeyReadyAt <= now &&
        !inflight.has(candidate.id);
    }).sort((a, b) => a.lastUsedAt - b.lastUsedAt);
    const selected = ready[0];
    if (!selected) {
      const availability = nextAvailability(candidates, now);
      return { availability: { ...availability, configured: candidates.length } };
    }
    inflight.add(selected.id);
    if (selected.id === ENV_KEY_ID) {
      envStats.lastUsedAt = now;
      envStats.totalCalls += 1;
    } else {
      const found = keys.find(item => item.id === selected.id);
      if (found) { found.lastUsedAt = now; found.totalCalls += 1; }
      await saveUnsafe(keys);
    }
    return { lease: {
      id: selected.id, apiKey: selected.secret, label: selected.label,
      ...(selected.projectId ? { projectId: selected.projectId } : {}),
      groupId: selected.groupId,
    } };
  });
}

function applyOutcome(
  stats: { successfulCalls?: number; rateLimitedCalls?: number; failedCalls?: number },
  outcome: GeminiRequestOutcome,
): void {
  if (outcome === 'ok') stats.successfulCalls = (stats.successfulCalls ?? 0) + 1;
  else if (outcome === 'rate-limited') stats.rateLimitedCalls = (stats.rateLimitedCalls ?? 0) + 1;
  else stats.failedCalls = (stats.failedCalls ?? 0) + 1;
}
function diagnosticCooldown(diagnostic: GeminiProviderDiagnostic): QuotaCooldown {
  return {
    cooldownUntil: diagnostic.cooldownUntil,
    quotaKind: diagnostic.quotaKind,
    ...(diagnostic.quotaId ? { quotaId: diagnostic.quotaId } : {}),
    ...(diagnostic.quotaMetric ? { quotaMetric: diagnostic.quotaMetric } : {}),
  };
}
export async function finishGeminiKey(
  id: string,
  outcome: GeminiRequestOutcome,
  cooldownMs = 60_000,
  diagnostic?: GeminiProviderDiagnostic,
  model?: string,
): Promise<void> {
  await transaction(async () => {
    inflight.delete(id);
    const now = Date.now();
    const cooldown = diagnostic ? diagnosticCooldown(diagnostic) : undefined;
    if (id === ENV_KEY_ID) {
      envStats.lastOutcomeAt = now;
      envStats.lastStatusCode = diagnostic?.statusCode ?? (outcome === 'ok' ? 200 : undefined);
      envStats.lastError = outcome === 'ok' ? undefined : diagnostic?.message ?? outcome;
      envStats.lastQuotaKind = diagnostic?.quotaKind;
      envStats.lastQuotaId = diagnostic?.quotaId;
      envStats.lastQuotaMetric = diagnostic?.quotaMetric;
      envStats.lastModel = model;
      applyOutcome(envStats, outcome);
      if (outcome === 'invalid') {
        envStats.status = 'invalid';
        envStats.cooldownUntil = 0;
      } else if (outcome === 'rate-limited' && cooldown) {
        envStats.quotaCooldowns[modelKey(model)] = cooldown;
        const projectId = environmentProjectId();
        if (projectId) {
          const keys = await loadUnsafe();
          for (const sibling of keys) {
            if (sibling.projectId === projectId) {
              sibling.quotaCooldowns = { ...sibling.quotaCooldowns, [modelKey(model)]: cooldown };
            }
          }
          await saveUnsafe(keys);
        }
      } else if (outcome === 'rate-limited' && !cooldown) {
        envStats.cooldownUntil = now + Math.max(5_000, Math.min(300_000, cooldownMs));
      } else if (outcome === 'transient') {
        envStats.cooldownUntil = now + Math.max(5_000, Math.min(300_000, cooldownMs));
      } else if (outcome === 'ok') {
        envStats.status = 'active';
        envStats.cooldownUntil = 0;
      }
      return;
    }

    const keys = await loadUnsafe();
    const found = keys.find(item => item.id === id);
    if (!found) return;
    found.lastOutcomeAt = now;
    found.lastStatusCode = diagnostic?.statusCode ?? (outcome === 'ok' ? 200 : undefined);
    found.lastError = outcome === 'ok' ? undefined : diagnostic?.message ?? outcome;
    found.lastQuotaKind = diagnostic?.quotaKind;
    found.lastQuotaId = diagnostic?.quotaId;
    found.lastQuotaMetric = diagnostic?.quotaMetric;
    found.lastModel = model;
    applyOutcome(found, outcome);

    if (outcome === 'invalid') {
      found.status = 'invalid';
      delete found.cooldownUntil;
    } else if (outcome === 'transient') {
      found.status = 'cooldown';
      found.cooldownUntil = now + Math.max(5_000, Math.min(300_000, cooldownMs));
    } else if (outcome === 'rate-limited' && !cooldown) {
      // Compatibility for callers without a structured provider response.
      found.status = 'cooldown';
      found.cooldownUntil = now + Math.max(5_000, Math.min(300_000, cooldownMs));
    } else if (outcome === 'rate-limited' && cooldown) {
      if (found.projectId) {
        for (const sibling of keys) {
          if (sibling.projectId === found.projectId) {
            sibling.quotaCooldowns = { ...sibling.quotaCooldowns, [modelKey(model)]: cooldown };
          }
        }
        if (environmentProjectId() === found.projectId && configuredEnvironmentKey()) {
          envStats.quotaCooldowns[modelKey(model)] = cooldown;
          envStats.lastQuotaKind = cooldown.quotaKind;
          envStats.lastQuotaId = cooldown.quotaId;
          envStats.lastQuotaMetric = cooldown.quotaMetric;
        }
      } else {
        found.quotaCooldowns = { ...found.quotaCooldowns, [modelKey(model)]: cooldown };
      }
    } else if (outcome === 'ok') {
      found.status = 'active';
      delete found.cooldownUntil;
    }
    await saveUnsafe(keys);
  });
}

export interface GeminiPoolResult {
  response: Response | null;
  retryAfterMs: number;
  configured: number;
  diagnostic?: GeminiProviderDiagnostic;
}
export async function runGeminiKeyPool(
  request: (apiKey: string) => Promise<Response>,
  model?: string,
): Promise<GeminiPoolResult> {
  const attemptedGroups = new Set<string>();
  let lastDiagnostic: GeminiProviderDiagnostic | undefined;
  for (let attempts = 0; attempts < MAX_KEYS + 1; attempts++) {
    const candidate = await acquireGeminiKey(attemptedGroups, model);
    if (!candidate.lease) {
      const availability = candidate.availability;
      const diagnostic = availability?.diagnostic ??
        (availability?.configured === 0 ? lastDiagnostic :
          lastDiagnostic && lastDiagnostic.cooldownUntil - Date.now() <= (availability?.nextRetryMs ?? 0) + 1_000
            ? lastDiagnostic : undefined);
      return {
        response: null,
        retryAfterMs: availability?.nextRetryMs ?? 60_000,
        configured: availability?.configured ?? 0,
        ...(diagnostic ? { diagnostic } : {}),
      };
    }
    const lease = candidate.lease;
    attemptedGroups.add(lease.groupId);
    try {
      const response = await request(lease.apiKey);
      if (response.status === 429) {
        const diagnostic = await diagnoseGeminiResponse(response, model, Date.now(), lease.apiKey);
        lastDiagnostic = diagnostic;
        await finishGeminiKey(lease.id, 'rate-limited', diagnostic.retryAfterMs, diagnostic, model);
        continue;
      }
      if (response.status === 401 || response.status === 403) {
        const diagnostic = await diagnoseGeminiResponse(response, model, Date.now(), lease.apiKey);
        lastDiagnostic = diagnostic;
        await finishGeminiKey(lease.id, 'invalid', 0, diagnostic, model);
        continue;
      }
      if (response.status >= 500) {
        const diagnostic = await diagnoseGeminiResponse(response, model, Date.now(), lease.apiKey);
        lastDiagnostic = diagnostic;
        await finishGeminiKey(lease.id, 'transient', diagnostic.retryAfterMs, diagnostic, model);
        continue;
      }
      if (!response.ok) {
        const diagnostic = await diagnoseGeminiResponse(response, model, Date.now(), lease.apiKey);
        await finishGeminiKey(lease.id, 'failure', 0, diagnostic, model);
        return { response, retryAfterMs: 0, configured: attemptedGroups.size, diagnostic };
      }
      await finishGeminiKey(lease.id, 'ok', 0, undefined, model);
      return { response, retryAfterMs: 0, configured: attemptedGroups.size };
    } catch (error) {
      const diagnostic: GeminiProviderDiagnostic = {
        statusCode: 0,
        message: error instanceof Error ? error.message.slice(0, 300) : 'Network request failed.',
        quotaKind: 'unknown',
        retryAfterMs: 15_000,
        cooldownUntil: Date.now() + 15_000,
      };
      await finishGeminiKey(lease.id, 'transient', 15_000, diagnostic, model);
      lastDiagnostic = diagnostic;
    }
  }
  const availability = await acquireGeminiKey(attemptedGroups, model);
  const next = availability.availability;
  const diagnostic = next?.diagnostic ??
    (next?.configured === 0 ? lastDiagnostic :
      lastDiagnostic && lastDiagnostic.cooldownUntil - Date.now() <= (next?.nextRetryMs ?? 0) + 1_000
        ? lastDiagnostic : undefined);
  return {
    response: null,
    retryAfterMs: availability.lease ? 1_000 : next?.nextRetryMs ?? 60_000,
    configured: availability.lease ? attemptedGroups.size + 1 : next?.configured ?? attemptedGroups.size,
    ...(diagnostic ? { diagnostic } : {}),
  };
}
