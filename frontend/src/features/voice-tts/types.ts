/**
 * @file 定义前端语音播报（TTS）全局播放器的状态、请求参数与可注入依赖契约。
 * @implementation 抽离 Audio 与 ObjectURL 适配接口，扩展结构化错误码与重试能力字段，便于在浏览器环境运行及在 Node 单元测试中无 DOM 桩测。
 * @updated 2026-12-16T00:36:00+08:00
 */
import type { VoiceTtsConfig } from '@shared/types';
import type { VoiceTtsSynthesizeRequest } from '@shared/voice';
import type { TtsErrorCode } from './tts-error';

export type TtsPlaybackStatus = 'idle' | 'loading' | 'playing' | 'paused' | 'error';

export interface TtsPlaybackState {
  status: TtsPlaybackStatus;
  messageId: string | null;
  sessionId: string | null;
  excerpt: string;
  currentChunkIndex: number;
  totalChunks: number;
  speed: number;
  autoPlayBlocked: boolean;
  error: string | null;
  errorCode: TtsErrorCode | null;
  canRetry: boolean;
  muted: boolean;
}

export interface TtsPlayRequest {
  messageId: string;
  sessionId?: string;
  rawText: string;
  config?: VoiceTtsConfig;
  codeBlockAnnouncement?: string;
  isAutoPlay?: boolean;
}

export interface TtsAudioElementLike {
  playbackRate: number;
  onended: (() => void) | null;
  onerror: (() => void) | null;
  play: () => Promise<void>;
  pause: () => void;
  currentTime: number;
  src: string;
}

export interface TtsUrlApi {
  createObjectURL: (blob: Blob) => string;
  revokeObjectURL: (url: string) => void;
}

export type TtsSynthesizeFn = (params: {
  input: VoiceTtsSynthesizeRequest;
  signal?: AbortSignal;
}) => Promise<{ blob: Blob; contentType: string }>;

export interface VoiceTtsPlayerDeps {
  synthesize?: TtsSynthesizeFn;
  createAudio?: (url: string) => TtsAudioElementLike;
  createWebAudio?: (blob: Blob) => Promise<TtsAudioElementLike>;
  urlApi?: TtsUrlApi;
  maxCacheEntries?: number;
}
