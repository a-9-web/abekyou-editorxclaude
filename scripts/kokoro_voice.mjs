/**
 * CPU-only Kokoro 82M worker. Initial launch downloads the q8 model into the
 * Hugging Face/Transformers cache; future launches reuse the local cache.
 * No remote TTS inference/API service is contacted.
 *
 * Invoke with argv [voice, text, absolute_output_wav_path], no shell.
 */
import { KokoroTTS } from 'kokoro-js';

const [voice, text, output] = process.argv.slice(2);
if (!['af_heart', 'am_adam', 'am_michael', 'bf_emma'].includes(voice) ||
    !text?.trim() || text.length > 3000 || !output?.endsWith('.wav')) {
  process.stderr.write('Invalid Kokoro worker input.\n');
  process.exit(2);
}
try {
  const tts = await KokoroTTS.from_pretrained('onnx-community/Kokoro-82M-v1.0-ONNX', {
    dtype: 'q8', device: 'cpu',
  });
  const audio = await tts.generate(text, { voice });
  await audio.save(output);
  process.stdout.write('Kokoro WAV ready.\n');
} catch (error) {
  // Never log the supplied narration or user material.
  process.stderr.write('Kokoro inference failed: ' +
    (error?.name === 'Error' ? 'Model load or CPU inference error.' : 'Unsupported environment.') + '\n');
  process.exit(1);
}
