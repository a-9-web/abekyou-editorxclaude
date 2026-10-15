import { describe, expect, it } from 'vitest';
import { speechRequest, extractGeminiWav } from '@/lib/studio/gemini-voice';

describe('Gemini 3.8 expressive voice API protocol', () => {
  it('sends verbatim speech and non-spoken acting instructions in separate metadata', () => {
    const p = speechRequest('gemini-3.8-flash-tts', 'Listen carefully. <short pause> This matters.',
      'thoughtful, soft, realistic', 'Kore');
    expect(p.input[0].content[0].text).toContain('<short pause>');
    expect(p.input[0].content[0].annotations[0]).toEqual({
      type: 'speech_metadata', style: 'thoughtful, soft, realistic',
    });
    expect(p.generation_config.speech_config[0].voice).toBe('Kore');
    expect(p.response_format).toEqual({type:'audio'});
  });

  it('extracts a RIFF WAV from an Interactions API model_output', () => {
    const wav = Buffer.alloc(60);
    wav.write('RIFF',0,'ascii'); wav.write('WAVE',8,'ascii');
    const result = extractGeminiWav({ steps: [
      { type: 'model_output', content: [{type:'audio',data:wav.toString('base64')}] },
    ] });
    expect(result?.subarray(0,4).toString()).toBe('RIFF');
    expect(result).toHaveLength(60);
  });

  it('rejects invalid samples without accidentally writing non-audio text', () => {
    expect(extractGeminiWav(null)).toBeNull();
    expect(extractGeminiWav({steps:[]})).toBeNull();
    expect(extractGeminiWav({steps:[{type:'model_output',content:[{type:'audio',data:Buffer.from('not a wav').toString('base64')}]}]})).toBeNull();
  });
});
