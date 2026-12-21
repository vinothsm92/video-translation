export enum AppStatus {
  IDLE = 'IDLE',
  UPLOADING = 'UPLOADING',
  AWAITING_AUTH = 'AWAITING_AUTH',
  PROCESSING = 'PROCESSING',
  COMPLETED = 'COMPLETED',
  ERROR = 'ERROR'
}

export type SourceType = 'FILE' | 'LINK' | 'INSTAGRAM';

export type GeminiModelId = 'gemini-3.8-flash' | 'gemini-3.1-flash-lite' | 'gemini-flash-latest' | string;

export interface AIModelOption {
  id: GeminiModelId;
  name: string;
  badge: string;
  tagline: string;
  description: string;
  speed: 'Ultra Fast' | 'Fast';
  availability: 'Standard' | 'Maximum (Anti-503)' | 'Stable';
}

export const AVAILABLE_AI_MODELS: AIModelOption[] = [
  {
    id: 'gemini-3.8-flash',
    name: 'Gemini 3.8 Flash',
    badge: 'Recommended',
    tagline: 'Best Accuracy & Multimodal Quality',
    description: 'High-intelligence model for video audio, dialect detection, and rich subtitle timing.',
    speed: 'Fast',
    availability: 'Standard'
  },
  {
    id: 'gemini-3.1-flash-lite',
    name: 'Gemini 3.1 Flash Lite',
    badge: 'High Availability',
    tagline: 'Instant / Bypasses 503 Spikes',
    description: 'Ultra-lightweight and fastest inference. Recommended when 3.8 experiences peak traffic.',
    speed: 'Ultra Fast',
    availability: 'Maximum (Anti-503)'
  },
  {
    id: 'gemini-flash-latest',
    name: 'Gemini 2.5 Flash',
    badge: 'Stable Flash',
    tagline: 'Rock-solid Stable Baseline',
    description: 'Reliable fallback model with consistent high-throughput rate limits.',
    speed: 'Fast',
    availability: 'Stable'
  }
];

export interface Position {
  x: number;
  y: number;
}

export type SupportedLanguage = 'english' | 'tamil' | 'hindi' | 'telugu' | 'kannada' | 'malayalam';

export interface SubtitleSegment {
  startTime: number;
  endTime: number;
  speakerGender?: 'male' | 'female';
  speakerTone?: string;
  speakerName?: string;
  translations: {
    [key in SupportedLanguage]: string;
  };
}

export interface GroundingChunk {
  web?: {
    uri?: string;
    title?: string;
  };
}

export interface TranslationResult {
  originalLanguage: string;
  detectedSpeakerGender?: 'male' | 'female' | 'mixed';
  detectedSpeakerTone?: string;
  transcription: string;
  englishTranslation: string;
  summary: string;
  summaries?: {
    [key in SupportedLanguage]: string;
  };
  subtitles: SubtitleSegment[];
  groundingChunks?: GroundingChunk[];
  usedModel?: string;
}

export interface VideoItem {
  id: string;
  name: string;
  sourceType: SourceType;
  file?: File;
  previewUrl: string;
  originalUrl?: string;
  author?: string;
  status: AppStatus;
  result?: TranslationResult;
  processedByModel?: string;
  errorMessage?: string;
  uploadedAt: number;
  progressPercent?: number;
}

export interface ProcessingLog {
  timestamp: string;
  message: string;
  type: 'info' | 'success' | 'error';
}
