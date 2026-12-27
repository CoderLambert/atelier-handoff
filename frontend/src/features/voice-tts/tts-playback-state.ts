/**
 * @file 提供 TTS 播放器的状态存储、引擎参数解析、错误分类辅助与默认音频/URL 适配器。
 * @implementation 将无副作用的参数与状态管理逻辑从 tts-player.ts 抽离，便于单测与复用。
 * @updated 2026-12-27T04:36:00-06:00
 */
import {
  GEMINI_TTS_DEFAULT_MODEL,
  GEMINI_TTS_DEFAULT_VOICE,
  OPENAI_COMPATIBLE_TTS_DEFAULT_MODEL,
  OPENAI_COMPATIBLE_TTS_DEFAULT_VOICE,
  VOLCENGINE_TTS_DEFAULT_VOICE,
  VOLCENGINE_TTS_RESOURCE_ID,
  type VoiceTtsConfig,
  type VoiceTtsEngine,
} from '@shared/types';
import type { TtsAudioElementLike, TtsPlaybackState, TtsUrlApi } from './types';
import { classifyTtsError } from './tts-error';

export const TTS_SPEED_STEPS = [0.75, 1, 1.25, 1.5, 2] as const;
const EXCERPT_MAX_CHARS = 72;

export const INITIAL_TTS_PLAYBACK_STATE: TtsPlaybackState = {
  status: 'idle',
  messageId: null,
  sessionId: null,
  excerpt: '',
  currentChunkIndex: 0,
  totalChunks: 0,
  speed: 1.0,
  autoPlayBlocked: false,
  error: null,
  errorCode: null,
  canRetry: false,
  muted: false,
};

export interface ResolvedTtsEngineParams {
  engine: VoiceTtsEngine;
  model: string;
  voice: string;
  speed: number;
  stylePrompt: string;
}

export function isAbortError(error: unknown): boolean {
  if (error instanceof DOMException && error.name === 'AbortError') return true;
  if (error instanceof Error && error.name === 'AbortError') return true;
  return false;
}

export function isAutoPlayNotAllowedError(error: unknown): boolean {
  if (error instanceof DOMException && error.name === 'NotAllowedError') return true;
  if (error instanceof Error && error.name === 'NotAllowedError') return true;
  return false;
}

export function isMediaNotSupportedError(error: unknown): boolean {
  if (error instanceof DOMException && error.name === 'NotSupportedError') return true;
  if (error instanceof Error && error.name === 'NotSupportedError') return true;
  if (error instanceof Error && /no supported source was found/i.test(error.message)) return true;
  return false;
}

export function supportsMp3Playback(): boolean {
  if (typeof Audio === 'undefined') return true;
  try {
    return new Audio().canPlayType('audio/mpeg') !== '';
  } catch {
    return true;
  }
}

export function errorToMessage(error: unknown): string {
  if (error instanceof Error && error.message.trim()) return error.message.trim();
  return 'Speech synthesis failed';
}

export function resolveEngineParams(
  config?: VoiceTtsConfig,
  overrideSpeed?: number,
): ResolvedTtsEngineParams {
  const engine: VoiceTtsEngine = config?.engine ?? 'google-gemini';
  const defaultModel =
    engine === 'volcengine-agent-plan'
      ? VOLCENGINE_TTS_RESOURCE_ID
      : engine === 'openai-compatible'
        ? OPENAI_COMPATIBLE_TTS_DEFAULT_MODEL
        : GEMINI_TTS_DEFAULT_MODEL;
  const defaultVoice =
    engine === 'volcengine-agent-plan'
      ? VOLCENGINE_TTS_DEFAULT_VOICE
      : engine === 'openai-compatible'
        ? OPENAI_COMPATIBLE_TTS_DEFAULT_VOICE
        : GEMINI_TTS_DEFAULT_VOICE;
  const model = config?.model?.trim() || defaultModel;
  const voice = config?.voice?.trim() || defaultVoice;
  const speed = overrideSpeed ?? config?.speed ?? 1.0;
  const stylePrompt = config?.stylePrompt?.trim() || '';
  return { engine, model, voice, speed, stylePrompt };
}

export function buildCacheKey(params: {
  engine: VoiceTtsEngine;
  model: string;
  voice: string;
  speed: number;
  stylePrompt: string;
  format: 'mp3' | 'wav';
  text: string;
}): string {
  const speedKey = params.engine === 'google-gemini' ? 'client' : String(params.speed);
  return `${params.engine}|${params.model}|${params.voice}|${params.format}|${speedKey}|${params.stylePrompt}|${params.text}`;
}

export function buildExcerpt(cleanedText: string): string {
  if (cleanedText.length <= EXCERPT_MAX_CHARS) return cleanedText;
  return `${cleanedText.slice(0, EXCERPT_MAX_CHARS).trimEnd()}…`;
}

export function computePlaybackRate(
  engine: VoiceTtsEngine,
  targetSpeed: number,
  synthesizedSpeed: number,
): number {
  return engine === 'google-gemini'
    ? targetSpeed
    : Math.min(2.5, Math.max(0.5, targetSpeed / synthesizedSpeed));
}

export function defaultCreateAudio(url: string): TtsAudioElementLike {
  const audio = new Audio(url);
  let endedHandler: (() => void) | null = null;
  let errorHandler: (() => void) | null = null;
  return {
    get playbackRate() {
      return audio.playbackRate;
    },
    set playbackRate(value: number) {
      audio.playbackRate = value;
    },
    get currentTime() {
      return audio.currentTime;
    },
    set currentTime(value: number) {
      audio.currentTime = value;
    },
    get src() {
      return audio.src;
    },
    set src(value: string) {
      audio.src = value;
    },
    get onended() {
      return endedHandler;
    },
    set onended(handler: (() => void) | null) {
      endedHandler = handler;
      audio.onended = handler ? () => handler() : null;
    },
    get onerror() {
      return errorHandler;
    },
    set onerror(handler: (() => void) | null) {
      errorHandler = handler;
      audio.onerror = handler ? () => handler() : null;
    },
    play: () => audio.play(),
    pause: () => audio.pause(),
  };
}

export function defaultUrlApi(): TtsUrlApi {
  return {
    createObjectURL: (blob: Blob) => URL.createObjectURL(blob),
    revokeObjectURL: (url: string) => URL.revokeObjectURL(url),
  };
}

export interface TtsPlaybackStore {
  getSnapshot: () => TtsPlaybackState;
  subscribe: (listener: () => void) => () => void;
  setState: (patch: Partial<TtsPlaybackState>) => void;
  setErrorState: (error: unknown, canRetry: boolean, detail?: string) => void;
  resetToIdle: () => void;
}

export function createTtsPlaybackStore(): TtsPlaybackStore {
  const listeners = new Set<() => void>();
  let state: TtsPlaybackState = { ...INITIAL_TTS_PLAYBACK_STATE };

  function emit(): void {
    for (const listener of listeners) {
      listener();
    }
  }

  function setState(patch: Partial<TtsPlaybackState>): void {
    state = { ...state, ...patch };
    emit();
  }

  function setErrorState(error: unknown, canRetry: boolean, detail?: string): void {
    const classified = classifyTtsError(error);
    const rawDetail = detail ?? errorToMessage(error);
    if (detail) {
      console.debug('[voice-tts] playback error:', rawDetail);
    }
    setState({
      status: 'error',
      error: rawDetail,
      errorCode: classified.code,
      autoPlayBlocked: false,
      canRetry,
    });
  }

  function resetToIdle(): void {
    setState({
      status: 'idle',
      messageId: null,
      sessionId: null,
      excerpt: '',
      currentChunkIndex: 0,
      totalChunks: 0,
      autoPlayBlocked: false,
      error: null,
      errorCode: null,
      canRetry: false,
    });
  }

  return {
    getSnapshot: () => state,
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    setState,
    setErrorState,
    resetToIdle,
  };
}
