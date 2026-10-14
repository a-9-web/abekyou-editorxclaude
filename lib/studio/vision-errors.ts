export interface GeminiFailure {
  status: number;
  code: string;
  message: string;
}

/** Keep provider errors actionable without reflecting prompts, images or secrets. */
export function describeGeminiVisionFailure(httpStatus: number, body: unknown, model: string): GeminiFailure {
  const obj = body && typeof body === 'object' && !Array.isArray(body) ? body as Record<string, unknown> : {};
  const err = obj.error && typeof obj.error === 'object' && !Array.isArray(obj.error) ? obj.error as Record<string, unknown> : {};
  const providerStatus = typeof err.status === 'string' ? err.status.slice(0, 80) : '';
  const providerCode = typeof err.code === 'number' ? err.code : httpStatus;
  const suffix = ' (model: ' + model + ', status: ' + httpStatus + (providerStatus ? ', ' + providerStatus : '') + ')';
  if (httpStatus === 404 || providerStatus === 'NOT_FOUND') {
    return { status: httpStatus, code: 'MODEL_NOT_AVAILABLE', message: 'The selected Gemini vision model is not available for this API key. Try GEMINI_VISION_MODEL=gemini-2.5-flash-lite in .env.local and restart the server.' + suffix };
  }
  if (httpStatus === 429 || providerStatus === 'RESOURCE_EXHAUSTED') {
    return { status: httpStatus, code: 'QUOTA_EXCEEDED', message: 'Gemini free-tier quota or rate limit reached. Wait and retry with fewer images, or use manual matching.' + suffix };
  }
  if (httpStatus === 400 || providerStatus === 'INVALID_ARGUMENT') {
    return { status: httpStatus, code: 'INVALID_REQUEST', message: 'Gemini rejected the image-analysis request. Try fewer assets; if the issue persists, send the model/status shown here.' + suffix };
  }
  if (httpStatus === 401 || httpStatus === 403 || providerStatus === 'PERMISSION_DENIED') {
    return { status: httpStatus, code: 'KEY_OR_ACCESS_DENIED', message: 'The Gemini API denied the request. Verify your new API key, project API access, model availability and any regional restrictions.' + suffix };
  }
  if (httpStatus >= 500) {
    return { status: httpStatus, code: 'PROVIDER_FAILURE', message: 'Gemini is temporarily unavailable or its request failed upstream. Try again later.' + suffix };
  }
  return { status: providerCode, code: 'UNKNOWN', message: 'Gemini visual analysis request failed.' + suffix };
}
