/**
 * Convert Edge TTS subprocess failures into safe, actionable UI messages.
 * Never return the failed execFile command or unredacted stderr: the command
 * contains the user's entire (possibly private) narration script.
 */
export type VoiceFailureCode =
  | 'PYTHON_NOT_FOUND'
  | 'EDGE_TTS_NOT_INSTALLED'
  | 'SERVICE_REJECTED'
  | 'RATE_LIMITED'
  | 'NETWORK_ERROR'
  | 'CERTIFICATE_ERROR'
  | 'NO_AUDIO_RECEIVED'
  | 'TIMED_OUT'
  | 'UNKNOWN';

export interface VoiceFailure {
  code: VoiceFailureCode;
  error: string;
}

export function explainVoiceFailure(problem: unknown): VoiceFailure {
  const value = problem && typeof problem === 'object' ? problem as Record<string, unknown> : {};
  // Node execFile Error.message includes --text followed by the entire narration.
  // Classify using stderr and exit code; never expose the full error message.
  const stderr = typeof value.stderr === 'string' ? value.stderr : '';
  const code = typeof value.code === 'string' || typeof value.code === 'number' ? String(value.code) : '';
  const details = stderr + '\n' + code;
  if (/No module named [\x27"]?edge_tts|ModuleNotFoundError:\s*No module named edge_tts/i.test(details)) {
    return { code: 'EDGE_TTS_NOT_INSTALLED', error: 'Edge TTS is not installed in the Python used by Studio. Run python -m pip install --upgrade edge-tts, then restart the dev server.' };
  }
  if (/ENOENT|WinError 2|Python was not found|not recognized as an internal or external command|Unable to create process using/i.test(details) || code === 'ENOENT') {
    return { code: 'PYTHON_NOT_FOUND', error: 'Studio could not start Python. Verify that python --version works, or set EDGE_TTS_PYTHON in .env.local to the full path of python.exe and restart npm run dev.' };
  }
  if (value.killed === true || value.signal === 'SIGTERM' || value.signal === 'SIGKILL' || code === 'ETIMEDOUT') {
    return { code: 'TIMED_OUT', error: 'Narration took too long. Check your Internet connection, then retry a short voice sample.' };
  }
  if (/CERTIFICATE_VERIFY_FAILED|SSLCertVerificationError|certificate verify failed|SSL:\s/i.test(details)) {
    return { code: 'CERTIFICATE_ERROR', error: 'Secure connection to the speech service failed (SSL/certificate). Verify system date, proxy, VPN and certificate settings.' };
  }
  if (/NoAudioReceived|No audio was received|no audio received|UnexpectedResponse|audio was not received/i.test(details)) {
    return { code: 'NO_AUDIO_RECEIVED', error: 'The Edge speech service returned no audio. Try another voice, update edge-tts, or upload recorded narration instead.' };
  }
  if (/\b429\b|Too Many Requests|rate.limit|throttl/i.test(details)) {
    return { code: 'RATE_LIMITED', error: 'The speech service is rate-limiting requests. Wait a few minutes before trying a short voice sample.' };
  }
  if (/\b(401|403)\b|Forbidden|Unauthorized|HandshakeError|Invalid response status/i.test(details)) {
    return { code: 'SERVICE_REJECTED', error: 'The Edge speech service rejected the connection (403). edge-tts 7.2.8 uses an outdated handshake; run python -m pip install --upgrade edge-tts==7.3.1, then test again. If it still fails, try another network or upload MP3/WAV narration.' };
  }
  if (/ClientConnectorError|ClientOSError|ConnectionResetError|ConnectionError|Name or service not known|socket|WebSocket|TimeoutError|network is unreachable|Temporary failure in name resolution|ServerDisconnectedError/i.test(details)) {
    return { code: 'NETWORK_ERROR', error: 'Could not connect reliably to the Edge speech service. Check Internet, DNS, firewall, VPN or proxy settings.' };
  }
  return {
    code: 'UNKNOWN',
    error: 'Edge TTS could not generate audio. Run python -m edge_tts --voice en-US-GuyNeural --text "Hello" --write-media test-voice.mp3 in PowerShell to see the underlying error. You may also upload narration manually.',
  };
}
