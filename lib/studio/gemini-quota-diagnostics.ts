export type GeminiQuotaKind = 'minute' | 'daily' | 'unknown';

export interface GeminiProviderDiagnostic {
  statusCode: number;
  providerStatus?: string;
  message: string;
  quotaKind: GeminiQuotaKind;
  quotaId?: string;
  quotaMetric?: string;
  retryAfterMs: number;
  cooldownUntil: number;
}

type JsonRecord = Record<string, unknown>;
function asRecord(value: unknown): JsonRecord | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as JsonRecord : null;
}
function parseDurationMs(value: unknown): number | undefined {
  if (typeof value === 'string') {
    const match = /^\s*(\d+(?:\.\d+)?)\s*(?:s|sec|secs|second|seconds)\s*$/i.exec(value);
    if (!match) return undefined;
    const amount = Number(match[1]);
    return Number.isFinite(amount) && amount >= 0 ? Math.ceil(amount * 1000) : undefined;
  }
  const item = asRecord(value);
  if (!item) return undefined;
  const seconds = Number(item.seconds ?? 0);
  const nanos = Number(item.nanos ?? 0);
  if (!Number.isFinite(seconds) || !Number.isFinite(nanos) || seconds < 0 || nanos < 0) return undefined;
  const result = Math.ceil(seconds * 1000 + nanos / 1_000_000);
  return result <= 7 * 24 * 60 * 60 * 1000 ? result : undefined;
}
function retryHeaderMs(response: Response, now: number): number | undefined {
  const header = response.headers.get('retry-after');
  if (!header) return undefined;
  const seconds = Number(header);
  if (Number.isFinite(seconds) && seconds >= 0) return Math.ceil(seconds * 1000);
  const date = Date.parse(header);
  return Number.isFinite(date) ? Math.max(0, date - now) : undefined;
}
function pacificOffsetMs(timestamp: number): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Los_Angeles', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
  }).formatToParts(new Date(timestamp));
  const value = (name: string) => Number(parts.find(part => part.type === name)?.value);
  return Date.UTC(value('year'), value('month') - 1, value('day'), value('hour'), value('minute'), value('second')) - timestamp;
}
/** Gemini's documented daily request-quota reset is midnight America/Los_Angeles. */
export function nextPacificMidnight(now = Date.now()): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Los_Angeles', year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(new Date(now));
  const value = (name: string) => Number(parts.find(part => part.type === name)?.value);
  const nextLocalMidnightAsUtc = Date.UTC(value('year'), value('month') - 1, value('day') + 1);
  let result = nextLocalMidnightAsUtc - pacificOffsetMs(now);
  // Re-evaluate the offset at the candidate to handle daylight-saving boundaries.
  result = nextLocalMidnightAsUtc - pacificOffsetMs(result);
  return result;
}
function collectQuotaFields(value: unknown): { strings: string[]; retryDelays: number[]; quotaIds: string[]; metrics: string[] } {
  const strings: string[] = [];
  const retryDelays: number[] = [];
  const quotaIds: string[] = [];
  const metrics: string[] = [];
  const visited = new Set<object>();
  const walk = (input: unknown, depth: number) => {
    if (depth > 10) return;
    if (typeof input === 'string') { strings.push(input); return; }
    if (Array.isArray(input)) { input.forEach(item => walk(item, depth + 1)); return; }
    const item = asRecord(input);
    if (!item || visited.has(item)) return;
    visited.add(item);
    for (const [key, child] of Object.entries(item)) {
      const normalized = key.toLowerCase().replace(/[^a-z]/g, '');
      if (normalized === 'retrydelay') {
        const parsed = parseDurationMs(child);
        if (parsed !== undefined) retryDelays.push(parsed);
      }
      if (normalized === 'quotaid' || normalized === 'quotaidentifier') {
        if (typeof child === 'string') quotaIds.push(child);
      }
      if (normalized === 'quotametric') {
        if (typeof child === 'string') metrics.push(child);
      }
      if (['description', 'reason', 'subject', 'type', 'status', 'message'].includes(normalized) && typeof child === 'string') {
        strings.push(child);
      }
      if (child && typeof child === 'object') walk(child, depth + 1);
    }
  };
  walk(value, 0);
  return { strings, retryDelays, quotaIds, metrics };
}
export async function diagnoseGeminiResponse(
  response: Response,
  model?: string,
  now = Date.now(),
  secretToRedact?: string,
): Promise<GeminiProviderDiagnostic> {
  let body: JsonRecord | null = null;
  try { body = asRecord(await response.clone().json()); } catch { body = null; }
  const error = asRecord(body?.error) ?? body;
  const fields = collectQuotaFields(error?.details ?? body);
  const providerStatus = typeof error?.status === 'string' ? error.status : undefined;
  const rawMessage = typeof error?.message === 'string' ? error.message : 'Gemini request failed with HTTP ' + response.status + '.';
  const message = (secretToRedact ? rawMessage.split(secretToRedact).join('[redacted]') : rawMessage).slice(0, 500);
  const quotaText = [rawMessage, providerStatus ?? '', ...fields.strings, ...fields.quotaIds, ...fields.metrics]
    .join(' ').toLowerCase().replace(/[^a-z0-9]+/g, '_');
  const daily = /requests?_per_day|tokens?_per_day|(^|_)rpd($|_)|daily_(quota|limit)|per_day|requestsperday|tokensperday/.test(quotaText);
  const minute = /requests?_per_minute|tokens?_per_minute|(^|_)(rpm|tpm)($|_)|per_minute|requestsperminute|tokensperminute/.test(quotaText);
  const quotaKind: GeminiQuotaKind = daily ? 'daily' : minute ? 'minute' : 'unknown';
  const providerRetry = fields.retryDelays.length ? Math.max(...fields.retryDelays) : undefined;
  const headerRetry = retryHeaderMs(response, now);
  const suppliedRetry = [providerRetry, headerRetry].filter((value): value is number => value !== undefined);
  const retry = suppliedRetry.length ? Math.max(...suppliedRetry) : undefined;
  let cooldownUntil: number;
  if (daily) {
    cooldownUntil = Math.max(nextPacificMidnight(now), retry === undefined ? 0 : now + retry);
  } else {
    // Avoid speculative rapid retries when Google omits RetryInfo.
    const conservativeFallback = quotaKind === 'minute' ? 60_000 : 60_000;
    cooldownUntil = now + Math.max(1_000, retry ?? conservativeFallback);
  }
  return {
    statusCode: response.status,
    ...(providerStatus ? { providerStatus } : {}),
    message: (model ? '[' + model + '] ' : '') + message,
    quotaKind,
    ...(fields.quotaIds[0] ? { quotaId: fields.quotaIds[0] } : {}),
    ...(fields.metrics[0] ? { quotaMetric: fields.metrics[0] } : {}),
    retryAfterMs: Math.max(0, cooldownUntil - now),
    cooldownUntil,
  };
}
