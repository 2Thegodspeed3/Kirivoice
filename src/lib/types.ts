export type TtsEngineId =
  | 'kiri-tts'
  | 'mms-bilingual'
  | 'mms-tts-khm'
  | 'mms-tts-eng'
  | 'coqui-xtts-v2'
  | 'f5-tts'
  | 'piper-khmer';

export type PrebuiltGeminiVoice = 'Puck' | 'Charon' | 'Kore' | 'Fenrir' | 'Zephyr';

export interface TtsEngineSpec {
  id: TtsEngineId;
  name: string;
  architecture: string;
  languageFocus: string;
  supportsCloning: boolean;
  supportsCustomEndpoint: boolean;
  defaultBaseVoice: PrebuiltGeminiVoice;
  defaultStylePrompt: string;
  description: string;
}

export interface VoiceProfile {
  id: string;
  name: string;
  khmerLabel: string;
  gender: 'Female' | 'Male' | 'Neutral';
  tone: string;
  baseVoice: PrebuiltGeminiVoice;
  stylePrompt: string;
  pitchHint: string;
  cadenceHint: string;
  isCloned: boolean;
  sampleDurationSec?: number;
  createdAt: string;
  sampleText: string;
  engineAffinity?: TtsEngineId;
}

export interface SubtitleCue {
  id: string;
  index: number;
  startMs: number;
  endMs: number;
  sourceText: string;
  translatedText: string;
  speaker: string;
  confidence?: number;
}

export type SubtitleExportFormat = 'srt' | 'vtt' | 'ass' | 'txt' | 'json';

export type SubtitleLanguageMode = 'km' | 'en' | 'bilingual';

export interface CustomEndpointConfig {
  enabled: boolean;
  endpointUrl: string;
}

export interface TtsGenerationResult {
  audioBase64: string;
  mimeType: string;
  durationSec: number;
  engineUsed: TtsEngineId;
  voiceName: string;
  normalizedKhmerText: string;
  romanization?: string;
}

export type SrtSpeechTimingMode = 'srt-timed' | 'sequential';

export type SrtSpeechTextSource = 'km' | 'en';

export interface CueTimingFit {
  cueId: string;
  index: number;
  slotMs: number;
  synthesizedMs: number;
  overflowMs: number;
  fitsSlot: boolean;
}

export interface SrtToSpeechResult {
  audioBase64: string;
  mimeType: string;
  durationSec: number;
  timingMode: SrtSpeechTimingMode;
  engineUsed: TtsEngineId;
  synthesizedCueCount: number;
  overflowCount: number;
  alignedCues?: SubtitleCue[];
}

