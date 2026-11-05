import type { GeminiPrebuiltVoice, GeminiVoiceModel } from './gemini-voice-constants';

export interface VoiceoverHistoryProfile {
  id?: string;
  name: string;
  model: GeminiVoiceModel;
  voice: GeminiPrebuiltVoice;
  style: string;
}

export interface VoiceoverHistoryChunk {
  index: number;
  speakers: string[];
  model: GeminiVoiceModel;
  turns: number;
  estimatedTokens: number;
  promptCharacters: number;
}

export interface VoiceoverHistoryRecord {
  id: string;
  createdAt: string;
  script: string;
  selectedProfileName: string;
  voiceProfiles: VoiceoverHistoryProfile[];
  outputUrl: string;
  durationSeconds: number;
  size: number;
  wordCount: number;
  speechRequests: number;
  speechParts: number;
  audioBlocks: number;
  estimatedInputTokens: number;
  maxChunkEstimatedInputTokens: number;
  providerAttempts: number;
  chunksReused: number;
  chunkPlan: VoiceoverHistoryChunk[];
  provider: 'gemini';
}
