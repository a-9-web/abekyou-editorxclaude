import { describe, expect, it } from 'vitest';
import { describeGeminiVisionFailure } from '@/lib/studio/vision-errors';

const model = 'gemini-3.1-flash-lite';

describe('Gemini image-analysis error classifier', () => {
  it('reports missing model without returning provider user content', () => {
    const failure = describeGeminiVisionFailure(404, {
      error: { status: 'NOT_FOUND', code: 404, message: 'Sensitive user prompt echo' },
    }, model);
    expect(failure.code).toBe('MODEL_NOT_AVAILABLE');
    expect(failure.message).toContain('gemini-2.5-flash-lite');
    expect(failure.message).not.toContain('Sensitive user');
  });

  it('distinguishes exhausted free tier and invalid requests', () => {
    expect(describeGeminiVisionFailure(429, { error: { status: 'RESOURCE_EXHAUSTED' } }, model).code)
      .toBe('QUOTA_EXCEEDED');
    expect(describeGeminiVisionFailure(400, { error: { status: 'INVALID_ARGUMENT' } }, model).code)
      .toBe('INVALID_REQUEST');
  });

  it('reports API key and temporary upstream failures', () => {
    expect(describeGeminiVisionFailure(403, { error: { status: 'PERMISSION_DENIED' } }, model).code)
      .toBe('KEY_OR_ACCESS_DENIED');
    expect(describeGeminiVisionFailure(503, null, model).code).toBe('PROVIDER_FAILURE');
  });
});
