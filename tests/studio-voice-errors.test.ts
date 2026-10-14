import { describe, expect, it } from 'vitest';
import { explainVoiceFailure } from '@/lib/studio/voice-errors';

describe('explainVoiceFailure', () => {
  it('identifies missing python executable without exposing narration', () => {
    const result = explainVoiceFailure({ code: 'ENOENT', message: 'python --text PRIVATE SCRIPT' });
    expect(result.code).toBe('PYTHON_NOT_FOUND');
    expect(result.error).not.toContain('PRIVATE SCRIPT');
  });

  it('recognizes missing python module', () => {
    const result = explainVoiceFailure({ code: 1, stderr: "ModuleNotFoundError: No module named 'edge_tts'" });
    expect(result.code).toBe('EDGE_TTS_NOT_INSTALLED');
  });

  it('recognizes speech API error and no-audio responses', () => {
    expect(explainVoiceFailure({ code: 1, stderr: 'aiohttp WSServerHandshakeError: 403 Forbidden' }).code).toBe('SERVICE_REJECTED');
    expect(explainVoiceFailure({ code: 1, stderr: 'edge_tts.exceptions.NoAudioReceived: No audio was received' }).code).toBe('NO_AUDIO_RECEIVED');
  });

  it('recognizes a rate-limit response before generic rejected response', () => {
    expect(explainVoiceFailure({ code: 1, stderr: '429 Too Many Requests' }).code).toBe('RATE_LIMITED');
  });

  it('recognizes network failures and certificate problems', () => {
    expect(explainVoiceFailure({ code: 1, stderr: 'ClientConnectorError: Cannot connect' }).code).toBe('NETWORK_ERROR');
    expect(explainVoiceFailure({ code: 1, stderr: 'SSLCertVerificationError: CERTIFICATE_VERIFY_FAILED' }).code).toBe('CERTIFICATE_ERROR');
  });

  it('returns next-step instructions for unknown errors', () => {
    const result = explainVoiceFailure({ code: 1, stderr: 'Traceback: unknown cause' });
    expect(result.code).toBe('UNKNOWN');
    expect(result.error).toContain('python -m edge_tts');
  });
});
