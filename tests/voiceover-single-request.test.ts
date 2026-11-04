import { describe, expect, it } from 'vitest';
import { parseVoiceoverScript } from '@/lib/studio/voiceover-script';
import { buildGeminiSingleRequestParts, preflightGeminiVoiceover } from '@/lib/studio/voiceover-single-request';

describe('single-request voiceover preflight', () => {
  it('keeps voice changes and pauses inside ordered parts of one request', () => {
    const parsed = parseVoiceoverScript(
      'First line.\n---\n[STYLE: quieter, more intimate]\n*Then softly.*\n[SILENCE: 2.5s]\nFinal line.',
    );
    const parts = buildGeminiSingleRequestParts(parsed, 'Warm narrator');
    expect(parts).toHaveLength(3);
    expect(parts[0].text).toBe('First line. <long pause>');
    expect(parts[0].style).toBe('Warm narrator');
    expect(parts[1].text).toBe('Then softly. <long pause> <long pause>');
    expect(parts[1].style).toContain('quieter, more intimate');
    expect(parts[1].style).toContain('Softer and more intimate');
    expect(parts[2].text).toBe('Final line.');
    expect(parts[2].style).toContain('quieter, more intimate');
    expect(parts[2].style).not.toContain('Softer and more intimate');
  });
  it('preserves Gemini inline vocal tags and ignores non-spoken SFX and music notes', () => {
    const parsed = parseVoiceoverScript(
      '[SFX: distant thunder]\n[STYLE: tired, breathless]\nThe climb was long. <pant> But we made it. <sigh>\n[MUSIC: soft piano]',
    );
    const parts = buildGeminiSingleRequestParts(parsed, 'Documentary narrator');
    expect(parts).toHaveLength(1);
    expect(parts[0].text).toBe('The climb was long. <pant> But we made it. <sigh>');
    expect(parts[0].style).toContain('tired, breathless');
    expect(parts[0].style).toContain('Documentary narrator');
  });
  it('preflights a 500–1,000 word English narration as one request without splitting it', () => {
    const script = ('This is a complete narration sentence for a documentary. ').repeat(180);
    const parsed = parseVoiceoverScript(script);
    const result = preflightGeminiVoiceover(parsed, 'Natural, warm narrator');
    expect(parsed.wordCount).toBeGreaterThan(500);
    expect(result.requestCount).toBe(1);
    expect(result.withinSafeLimit).toBe(true);
    expect(result.parts).toHaveLength(1);
    expect(result.estimatedTokens).toBeLessThan(7_000);
    expect(result.parts[0].text).toBe(script.trim());
  });
  it('blocks an oversized transcript locally instead of silently splitting into extra API requests', () => {
    const parsed = parseVoiceoverScript(('A very long narration line. ').repeat(2_000));
    const result = preflightGeminiVoiceover(parsed, 'Warm narrator');
    expect(result.requestCount).toBe(1);
    expect(result.withinSafeLimit).toBe(false);
    expect(result.reason).toContain('single-request');
  });
});
