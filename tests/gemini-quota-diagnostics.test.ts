import { describe, expect, it } from 'vitest';
import { diagnoseGeminiResponse, nextPacificMidnight } from '@/lib/studio/gemini-quota-diagnostics';

describe('Gemini quota diagnostics', () => {
  it('extracts a 286-second minute retry and quota identifiers from structured Google error details', async () => {
    const response = new Response(JSON.stringify({
      error: {
        code: 429,
        status: 'RESOURCE_EXHAUSTED',
        message: 'You exceeded the current quota.',
        details: [
          {
            '@type': 'type.googleapis.com/google.rpc.RetryInfo',
            retryDelay: '286s',
          },
          {
            '@type': 'type.googleapis.com/google.rpc.QuotaFailure',
            violations: [{
              quotaMetric: 'generativelanguage.googleapis.com/generate_requests',
              quotaId: 'GenerateRequestsPerMinutePerProjectPerModel-FreeTier',
              description: 'Requests per minute per project per model.',
            }],
          },
        ],
      },
    }), { status: 429 });

    const diagnostic = await diagnoseGeminiResponse(response, 'gemini-3.8-flash-tts', 1_000_000);
    expect(diagnostic).toMatchObject({
      statusCode: 429,
      providerStatus: 'RESOURCE_EXHAUSTED',
      quotaKind: 'minute',
      quotaId: 'GenerateRequestsPerMinutePerProjectPerModel-FreeTier',
      retryAfterMs: 286_000,
      cooldownUntil: 1_286_000,
    });
    expect(diagnostic.quotaMetric).toContain('generate_requests');
  });

  it('locks a daily project quota until the next Pacific midnight, not an arbitrary five-minute cap', async () => {
    const now = Date.parse('2026-01-15T20:00:00.000Z');
    const response = new Response(JSON.stringify({
      error: {
        status: 'RESOURCE_EXHAUSTED',
        message: 'Requests per day quota exhausted.',
        details: [{
          '@type': 'type.googleapis.com/google.rpc.QuotaFailure',
          violations: [{
            quotaMetric: 'generativelanguage.googleapis.com/generate_requests',
            quotaId: 'GenerateRequestsPerDayPerProjectPerModel-FreeTier',
            description: 'Requests per day per project per model.',
          }],
        }],
      },
    }), { status: 429 });

    const diagnostic = await diagnoseGeminiResponse(response, 'gemini-3.8-flash-tts', now);
    expect(diagnostic.quotaKind).toBe('daily');
    expect(diagnostic.cooldownUntil).toBe(Date.parse('2026-01-16T08:00:00.000Z'));
    expect(diagnostic.retryAfterMs).toBe(diagnostic.cooldownUntil - now);
    expect(nextPacificMidnight(now)).toBe(diagnostic.cooldownUntil);
  });

  it('redacts the API credential from provider diagnostics', async () => {
    const secret = 'AQ.Ab-secret-test-key';
    const response = new Response(JSON.stringify({
      error: { status: 'PERMISSION_DENIED', message: 'Invalid credential ' + secret },
    }), { status: 403 });
    const diagnostic = await diagnoseGeminiResponse(response, undefined, 1000, secret);
    expect(diagnostic.message).not.toContain(secret);
    expect(diagnostic.message).toContain('[redacted]');
  });
});
