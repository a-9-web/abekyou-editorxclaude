import { describe, expect, it } from 'vitest';
import { speechRequest, speechRequestFromParts, speechRequestFromDialogueTurns, extractGeminiWav, extractGeminiWavs } from '@/lib/studio/gemini-voice';

function wave() {
  const dataBytes = 24;
  const wav = Buffer.alloc(44 + dataBytes);
  wav.write('RIFF', 0, 'ascii');
  wav.writeUInt32LE(wav.length - 8, 4);
  wav.write('WAVE', 8, 'ascii');
  wav.write('fmt ', 12, 'ascii');
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(24_000, 24);
  wav.writeUInt32LE(48_000, 28);
  wav.writeUInt16LE(2, 32);
  wav.writeUInt16LE(16, 34);
  wav.write('data', 36, 'ascii');
  wav.writeUInt32LE(dataBytes, 40);
  return wav;
}

describe('Gemini 3.8 Flash TTS Interactions protocol', () => {
  it('sends verbatim speech and separate turn-level acting metadata', () => {
    const request = speechRequest('gemini-3.8-flash-tts',
      'Listen carefully. <short pause> This matters.', 'thoughtful, soft, realistic', 'Kore');
    expect(request.model).toBe('gemini-3.8-flash-tts');
    expect(request.input).toHaveLength(1);
    expect(request.input[0].type).toBe('user_input');
    expect(request.input[0].content[0]).toEqual({
      type: 'text',
      text: 'Listen carefully. <short pause> This matters.',
      annotations: [{ type: 'speech_metadata', style: 'thoughtful, soft, realistic' }],
    });
    expect(request.response_format).toEqual({ type: 'audio' });
    expect(request.generation_config.speech_config).toEqual([{ voice: 'Kore' }]);
  });
  it('supports multiple delivery turns with one selected voice in a single request', () => {
    const request = speechRequestFromParts('gemini-3.8-flash-tts', [
      { text: 'The day began quietly.', style: 'warm narrator' },
      { text: 'Then everything changed.', style: 'urgent, tense narrator' },
    ], 'Charon');
    expect(request.input).toHaveLength(1);
    expect(request.input[0].content).toHaveLength(2);
    expect(request.input[0].content[0].annotations).toEqual([{ type: 'speech_metadata', style: 'warm narrator' }]);
    expect(request.input[0].content[1].annotations).toEqual([{ type: 'speech_metadata', style: 'urgent, tense narrator' }]);
    expect(request.generation_config.speech_config).toEqual([{ voice: 'Charon' }]);
  });
  it('extracts the WAV audio block from the Interactions REST model output', () => {
    const audio = wave();
    const result = extractGeminiWav({
      steps: [{ type: 'model_output', content: [{ type: 'audio', data: audio.toString('base64') }] }],
    });
    expect(result?.subarray(0, 4).toString()).toBe('RIFF');
    expect(result).toHaveLength(audio.length);
  });
  it('extracts every audio block in response order for multi-turn narration', () => {
    const first = wave();
    const second = wave();
    const result = extractGeminiWavs({
      steps: [{ type: 'model_output', content: [
        { type: 'audio', data: first.toString('base64') },
        { type: 'audio', data: second.toString('base64') },
      ] }],
    });
    expect(result).toHaveLength(2);
    expect(result[0]).toEqual(first);
    expect(result[1]).toEqual(second);
  });
  it('rejects invalid audio and non-audio output', () => {
    expect(extractGeminiWav(null)).toBeNull();
    expect(extractGeminiWav({ steps: [] })).toBeNull();
    expect(extractGeminiWav({
      steps: [{ type: 'model_output', content: [{ type: 'audio', data: Buffer.from('not a wav').toString('base64') }] }],
    })).toBeNull();
  });
});


describe('Gemini multi-speaker Interactions request', () => {
  it('sends two configured saved voices and a speaker annotation on every dialogue turn', () => {
    const request = speechRequestFromDialogueTurns(
      'gemini-3.8-flash-tts',
      [
        { speaker: 'Narrator', text: 'The room was quiet.', style: 'warm, restrained' },
        { speaker: 'Voicemail', text: 'Please leave a message.', style: 'filtered, distant' },
        { speaker: 'Narrator', text: 'He listened again.', style: 'warm, restrained' },
      ],
      [
        { speaker: 'Narrator', voice: 'Charon' },
        { speaker: 'Voicemail', voice: 'Kore' },
      ],
    );

    expect(request.generation_config.speech_config).toEqual({
      speakers: [
        { speaker: 'Narrator', voice: 'Charon' },
        { speaker: 'Voicemail', voice: 'Kore' },
      ],
    });
    expect(request.input[0].content.map(turn => turn.annotations?.[0])).toEqual([
      { type: 'speech_metadata', speaker: 'Narrator', style: 'warm, restrained' },
      { type: 'speech_metadata', speaker: 'Voicemail', style: 'filtered, distant' },
      { type: 'speech_metadata', speaker: 'Narrator', style: 'warm, restrained' },
    ]);
    expect(request.generation_config.speech_config).not.toHaveProperty('mode');
  });

  it('uses the existing single-speaker request form for a one-profile chunk', () => {
    const request = speechRequestFromDialogueTurns(
      'gemini-3.8-flash-lite-tts',
      [{ speaker: 'Narrator', text: 'The end.', style: 'soft' }],
      [{ speaker: 'Narrator', voice: 'Charon' }],
    );
    expect(request.generation_config.speech_config).toEqual([{ voice: 'Charon' }]);
    expect(request.input[0].content[0].annotations).toEqual([
      { type: 'speech_metadata', style: 'soft' },
    ]);
  });

  it('refuses requests with more than two speakers or a turn not in the speaker map', () => {
    expect(() => speechRequestFromDialogueTurns(
      'gemini-3.8-flash-tts',
      [
        { speaker: 'A', text: 'One' },
        { speaker: 'B', text: 'Two' },
        { speaker: 'C', text: 'Three' },
      ],
      [
        { speaker: 'A', voice: 'Charon' },
        { speaker: 'B', voice: 'Kore' },
        { speaker: 'C', voice: 'Puck' },
      ],
    )).toThrow(/one or two saved voices/i);

    expect(() => speechRequestFromDialogueTurns(
      'gemini-3.8-flash-tts',
      [{ speaker: 'C', text: 'Not configured' }],
      [{ speaker: 'A', voice: 'Charon' }],
    )).toThrow(/not configured in this Gemini request/i);
  });
});
