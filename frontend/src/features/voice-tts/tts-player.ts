/**
 * @file 实现全应用单例语音播报（TTS）播放器、分段预取队列与内存 LRU ObjectURL 缓存。
 * @implementation 支持抢占式切换与 AbortController 取消、播放第 i 段时异步预取第 i+1 段、LRU 淘汰自动释放 ObjectURL、结构化错误归类与当前消息重试、变速后丢弃旧语速预取，以及自动播放受限降级。
 * @updated 2026-12-16T01:15:00+08:00
 */
import { useSyncExternalStore } from 'react';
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
import { cleanMarkdownForTts, splitTtsChunks, type VoiceTtsSynthesizeRequest } from '@shared/voice';
import { synthesizeVoiceAudio } from '@/use-query/voice/use-synthesize-voice';
import type {
  TtsAudioElementLike,
  TtsPlaybackState,
  TtsPlayRequest,
  TtsSynthesizeFn,
  TtsUrlApi,
  VoiceTtsPlayerDeps,
} from './types';
import { classifyTtsError } from './tts-error';
import { createWebAudioElement, readBlobMagicHex } from './web-audio-playback';

interface CachedAudioEntry {
  url: string;
  blob: Blob;
  contentType: string;
  size: number;
}

export const TTS_SPEED_STEPS = [0.75, 1, 1.25, 1.5, 2] as const;
const DEFAULT_MAX_CACHE_ENTRIES = 24;
const EXCERPT_MAX_CHARS = 72;

function isAbortError(error: unknown): boolean {
  if (error instanceof DOMException && error.name === 'AbortError') return true;
  if (error instanceof Error && error.name === 'AbortError') return true;
  return false;
}

function isAutoPlayNotAllowedError(error: unknown): boolean {
  if (error instanceof DOMException && error.name === 'NotAllowedError') return true;
  if (error instanceof Error && error.name === 'NotAllowedError') return true;
  return false;
}

function isMediaNotSupportedError(error: unknown): boolean {
  if (error instanceof DOMException && error.name === 'NotSupportedError') return true;
  if (error instanceof Error && error.name === 'NotSupportedError') return true;
  if (error instanceof Error && /no supported source was found/i.test(error.message)) return true;
  return false;
}

function supportsMp3Playback(): boolean {
  if (typeof Audio === 'undefined') return true;
  try {
    return new Audio().canPlayType('audio/mpeg') !== '';
  } catch {
    return true;
  }
}

function errorToMessage(error: unknown): string {
  if (error instanceof Error && error.message.trim()) return error.message.trim();
  return 'Speech synthesis failed';
}

function resolveEngineParams(config?: VoiceTtsConfig, overrideSpeed?: number) {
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

function buildCacheKey(params: {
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

function buildExcerpt(cleanedText: string): string {
  if (cleanedText.length <= EXCERPT_MAX_CHARS) return cleanedText;
  return `${cleanedText.slice(0, EXCERPT_MAX_CHARS).trimEnd()}…`;
}

function defaultCreateAudio(url: string): TtsAudioElementLike {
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

function defaultUrlApi(): TtsUrlApi {
  return {
    createObjectURL: (blob: Blob) => URL.createObjectURL(blob),
    revokeObjectURL: (url: string) => URL.revokeObjectURL(url),
  };
}

export interface VoiceTtsPlayer {
  getSnapshot: () => TtsPlaybackState;
  subscribe: (listener: () => void) => () => void;
  play: (request: TtsPlayRequest) => Promise<void>;
  toggleMessage: (request: TtsPlayRequest) => Promise<void>;
  pause: () => void;
  resume: () => Promise<void>;
  retry: (configOverride?: VoiceTtsConfig) => Promise<void>;
  stop: () => void;
  setSpeed: (speed: number) => void;
  cycleSpeed: () => number;
  setMuted: (muted: boolean) => void;
  toggleMuted: () => boolean;
  clearCache: () => void;
  getCacheSize: () => number;
}

export function createVoiceTtsPlayer(deps: VoiceTtsPlayerDeps = {}): VoiceTtsPlayer {
  const synthesize: TtsSynthesizeFn = deps.synthesize ?? synthesizeVoiceAudio;
  const createAudio = deps.createAudio ?? defaultCreateAudio;
  const createWebAudio = deps.createWebAudio ?? createWebAudioElement;
  const urlApi = deps.urlApi ?? defaultUrlApi();
  const maxCacheEntries = Math.max(1, deps.maxCacheEntries ?? DEFAULT_MAX_CACHE_ENTRIES);

  const listeners = new Set<() => void>();
  const cache = new Map<string, CachedAudioEntry>();

  let state: TtsPlaybackState = {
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

  let playbackToken = 0;
  let activeAudio: TtsAudioElementLike | null = null;
  let activeAudioIsAutoPlay = false;
  let activeChunkSynthesizedSpeed = 1.0;
  let activeConfig: VoiceTtsConfig | undefined;
  let lastRequest: TtsPlayRequest | null = null;
  let activeChunks: string[] = [];
  let forceWavFallback = !supportsMp3Playback();
  let preferWebAudio = false;
  let activeControllers = new Set<AbortController>();
  let prefetchedPromises = new Map<number, Promise<CachedAudioEntry & { cacheKey: string }>>();

  function emit() {
    for (const listener of listeners) {
      listener();
    }
  }

  function setState(patch: Partial<TtsPlaybackState>) {
    state = { ...state, ...patch };
    emit();
  }

  function setErrorState(error: unknown, detail?: string) {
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
      canRetry: lastRequest !== null,
    });
  }

  function cacheGet(key: string): CachedAudioEntry | undefined {
    const existing = cache.get(key);
    if (existing === undefined) return undefined;
    cache.delete(key);
    cache.set(key, existing);
    return existing;
  }

  function cacheSet(key: string, entry: CachedAudioEntry): void {
    const existing = cache.get(key);
    if (existing !== undefined) {
      cache.delete(key);
      if (existing.url !== entry.url) {
        urlApi.revokeObjectURL(existing.url);
      }
    } else if (cache.size >= maxCacheEntries) {
      const oldestKey = cache.keys().next().value;
      if (oldestKey !== undefined) {
        const oldestEntry = cache.get(oldestKey);
        cache.delete(oldestKey);
        if (oldestEntry) urlApi.revokeObjectURL(oldestEntry.url);
      }
    }
    cache.set(key, entry);
  }

  function abortAllInFlight() {
    for (const controller of activeControllers) {
      controller.abort();
    }
    activeControllers = new Set();
    prefetchedPromises = new Map();
  }

  function detachAudio() {
    if (!activeAudio) return;
    activeAudio.onended = null;
    activeAudio.onerror = null;
    try {
      activeAudio.pause();
      activeAudio.currentTime = 0;
    } catch {
      // Ignore audio teardown errors in non-standard environments.
    }
    activeAudio = null;
  }

  function stopInternal(resetToIdle = true) {
    playbackToken += 1;
    abortAllInFlight();
    detachAudio();
    activeChunks = [];
    activeConfig = undefined;
    activeAudioIsAutoPlay = false;
    activeChunkSynthesizedSpeed = 1.0;
    if (resetToIdle) {
      lastRequest = null;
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
  }

  async function fetchChunkUrl(
    chunkIndex: number,
    token: number,
    speedOverride?: number,
    formatOverride?: 'mp3' | 'wav',
  ): Promise<CachedAudioEntry & { cacheKey: string }> {
    if (!formatOverride) {
      const existingPromise = prefetchedPromises.get(chunkIndex);
      if (existingPromise) return existingPromise;
    }

    const text = activeChunks[chunkIndex];
    if (!text) {
      throw new Error('Missing TTS chunk');
    }

    const resolved = resolveEngineParams(activeConfig, speedOverride ?? state.speed);
    const desiredFormat: 'mp3' | 'wav' =
      formatOverride ??
      ((resolved.engine === 'volcengine-agent-plan' || resolved.engine === 'openai-compatible') &&
      forceWavFallback
        ? 'wav'
        : 'mp3');
    const cacheKey = buildCacheKey({ ...resolved, format: desiredFormat, text });
    const cached = cacheGet(cacheKey);
    if (cached) {
      return { ...cached, cacheKey };
    }

    const controller = new AbortController();
    activeControllers.add(controller);

    const requestBody: VoiceTtsSynthesizeRequest = {
      text,
      speed: resolved.speed,
      ...(desiredFormat === 'wav' ? { format: 'wav' as const } : {}),
      ...(activeConfig?.stylePrompt?.trim()
        ? { stylePrompt: activeConfig.stylePrompt.trim() }
        : {}),
    };

    const promise = (async () => {
      try {
        const { blob, contentType } = await synthesize({
          input: requestBody,
          signal: controller.signal,
        });
        const objectUrl = urlApi.createObjectURL(blob);
        const entry: CachedAudioEntry = {
          url: objectUrl,
          blob,
          contentType,
          size: blob.size,
        };
        cacheSet(cacheKey, entry);
        return { ...entry, cacheKey };
      } finally {
        activeControllers.delete(controller);
        if (token === playbackToken) {
          prefetchedPromises.delete(chunkIndex);
        }
      }
    })();

    if (!formatOverride) {
      prefetchedPromises.set(chunkIndex, promise);
    }
    return promise;
  }

  function schedulePrefetch(nextChunkIndex: number, token: number) {
    if (token !== playbackToken) return;
    if (nextChunkIndex >= activeChunks.length) return;
    if (prefetchedPromises.has(nextChunkIndex)) return;
    void fetchChunkUrl(nextChunkIndex, token).catch(() => {
      // Errors for prefetched chunks are handled when playback advances to them.
    });
  }

  async function playChunk(chunkIndex: number, token: number, isAutoPlay: boolean): Promise<void> {
    if (token !== playbackToken) return;
    if (chunkIndex >= activeChunks.length) {
      stopInternal(true);
      return;
    }

    setState({
      status: 'loading',
      currentChunkIndex: chunkIndex,
      autoPlayBlocked: false,
      error: null,
      errorCode: null,
    });

    const chunkSpeedAtFetch = state.speed;
    const resolved = resolveEngineParams(activeConfig, state.speed);
    let retriedWithWav = false;

    const computeRate = () =>
      resolved.engine === 'google-gemini'
        ? state.speed
        : Math.min(2.5, Math.max(0.5, state.speed / activeChunkSynthesizedSpeed));

    const bindAndPlayAudio = async (
      audio: TtsAudioElementLike,
      fetched: CachedAudioEntry,
    ): Promise<void> => {
      detachAudio();
      activeChunkSynthesizedSpeed = resolved.engine === 'google-gemini' ? 1.0 : chunkSpeedAtFetch;
      audio.playbackRate = computeRate();
      activeAudio = audio;
      audio.onended = () => {
        if (token !== playbackToken) return;
        void playChunk(chunkIndex + 1, token, isAutoPlay);
      };
      audio.onerror = () => {
        if (token !== playbackToken) return;
        const detail = `Audio playback error (${fetched.contentType || 'unknown'}, ${fetched.size}B)`;
        setErrorState(new DOMException(detail, 'NotSupportedError'), detail);
      };
      await audio.play();
    };

    while (true) {
      let fetched: CachedAudioEntry & { cacheKey: string };
      try {
        fetched = await fetchChunkUrl(
          chunkIndex,
          token,
          chunkSpeedAtFetch,
          retriedWithWav ? 'wav' : undefined,
        );
      } catch (error) {
        if (token !== playbackToken || isAbortError(error)) return;
        setErrorState(error);
        return;
      }

      if (token !== playbackToken) return;

      let playError: unknown = null;
      if (!preferWebAudio) {
        try {
          await bindAndPlayAudio(createAudio(fetched.url), fetched);
          if (token !== playbackToken) {
            detachAudio();
            return;
          }
          setState({
            status: 'playing',
            currentChunkIndex: chunkIndex,
            autoPlayBlocked: false,
            error: null,
            errorCode: null,
          });
          schedulePrefetch(chunkIndex + 1, token);
          return;
        } catch (error) {
          if (token !== playbackToken || isAbortError(error)) return;
          if (isAutoPlayNotAllowedError(error)) {
            setState({
              status: 'paused',
              currentChunkIndex: chunkIndex,
              autoPlayBlocked: true,
              error: null,
              errorCode: null,
            });
            return;
          }
          playError = error;
        }
      }

      if (preferWebAudio || isMediaNotSupportedError(playError)) {
        try {
          const webAudio = await createWebAudio(fetched.blob);
          if (token !== playbackToken) return;
          await bindAndPlayAudio(webAudio, fetched);
          if (token !== playbackToken) {
            detachAudio();
            return;
          }
          preferWebAudio = true;
          setState({
            status: 'playing',
            currentChunkIndex: chunkIndex,
            autoPlayBlocked: false,
            error: null,
            errorCode: null,
          });
          schedulePrefetch(chunkIndex + 1, token);
          return;
        } catch (webAudioErr) {
          if (token !== playbackToken || isAbortError(webAudioErr)) return;
          if (isAutoPlayNotAllowedError(webAudioErr)) {
            setState({
              status: 'paused',
              currentChunkIndex: chunkIndex,
              autoPlayBlocked: true,
              error: null,
              errorCode: null,
            });
            return;
          }
          playError = playError ?? webAudioErr;
        }
      }

      if (
        !retriedWithWav &&
        (resolved.engine === 'volcengine-agent-plan' || resolved.engine === 'openai-compatible') &&
        (isMediaNotSupportedError(playError) || preferWebAudio)
      ) {
        const badEntry = cache.get(fetched.cacheKey);
        if (badEntry) {
          cache.delete(fetched.cacheKey);
          urlApi.revokeObjectURL(badEntry.url);
        }
        forceWavFallback = true;
        retriedWithWav = true;
        continue;
      }

      const magic = await readBlobMagicHex(fetched.blob);
      const detail = fetched.contentType
        ? ` [${fetched.contentType}, ${fetched.size}B${magic ? `, magic:${magic}` : ''}]`
        : '';
      setErrorState(playError, `${errorToMessage(playError)}${detail}`);
      return;
    }
  }

  async function play(request: TtsPlayRequest): Promise<void> {
    const cleaned = cleanMarkdownForTts(request.rawText, {
      codeBlockMode: request.config?.codeBlockMode ?? 'skip',
      codeBlockAnnouncement: request.codeBlockAnnouncement,
      stripLinks: request.config?.stripLinks ?? true,
    });
    const chunks = splitTtsChunks(
      cleaned,
      request.config?.engine === 'openai-compatible'
        ? { firstChunkMinChars: 28, firstChunkMaxChars: 68, chunkMaxChars: 110 }
        : undefined,
    );
    if (chunks.length === 0) return;

    stopInternal(false);
    const token = playbackToken;
    activeConfig = request.config;
    lastRequest = request;
    activeChunks = chunks;
    activeAudioIsAutoPlay = Boolean(request.isAutoPlay);

    const nextSpeed = request.config?.speed ?? state.speed;
    setState({
      status: 'loading',
      messageId: request.messageId,
      sessionId: request.sessionId ?? null,
      excerpt: buildExcerpt(cleaned),
      currentChunkIndex: 0,
      totalChunks: chunks.length,
      speed: nextSpeed,
      autoPlayBlocked: false,
      error: null,
      errorCode: null,
      canRetry: true,
    });

    await playChunk(0, token, Boolean(request.isAutoPlay));
  }

  async function toggleMessage(request: TtsPlayRequest): Promise<void> {
    if (
      state.messageId === request.messageId &&
      (state.status === 'loading' || state.status === 'playing' || state.status === 'paused')
    ) {
      stopInternal(true);
      return;
    }
    await play(request);
  }

  function pause(): void {
    if (!activeAudio || state.status !== 'playing') return;
    activeAudio.pause();
    setState({ status: 'paused', autoPlayBlocked: false });
  }

  async function resume(): Promise<void> {
    if (state.status !== 'paused' || !activeAudio) return;
    const token = playbackToken;
    try {
      await activeAudio.play();
      if (token !== playbackToken) return;
      setState({ status: 'playing', autoPlayBlocked: false, error: null, errorCode: null });
      schedulePrefetch(state.currentChunkIndex + 1, token);
    } catch (error) {
      if (token !== playbackToken || isAbortError(error)) return;
      if (isAutoPlayNotAllowedError(error)) {
        setState({ status: 'paused', autoPlayBlocked: true, error: null, errorCode: null });
        return;
      }
      setErrorState(error);
    }
  }

  async function retry(configOverride?: VoiceTtsConfig): Promise<void> {
    if (!lastRequest) return;
    await play({
      ...lastRequest,
      config: configOverride ?? lastRequest.config,
      isAutoPlay: false,
    });
  }

  function setSpeed(nextSpeed: number): void {
    const clamped = Math.min(2, Math.max(0.75, Number(nextSpeed.toFixed(2))));
    const resolved = resolveEngineParams(activeConfig, clamped);
    if (activeAudio) {
      activeAudio.playbackRate =
        resolved.engine === 'google-gemini'
          ? clamped
          : Math.min(2.5, Math.max(0.5, clamped / activeChunkSynthesizedSpeed));
    }
    if (clamped !== state.speed && resolved.engine !== 'google-gemini') {
      // Server-side speed engines must not reuse a prefetch synthesized at the old speed.
      prefetchedPromises = new Map();
    }
    setState({ speed: clamped });
  }

  function cycleSpeed(): number {
    const currentIndex = TTS_SPEED_STEPS.findIndex((step) => Math.abs(step - state.speed) < 0.05);
    const nextStep = TTS_SPEED_STEPS[(currentIndex + 1) % TTS_SPEED_STEPS.length] ?? 1;
    setSpeed(nextStep);
    return nextStep;
  }

  function setMuted(muted: boolean): void {
    if (muted && activeAudioIsAutoPlay && state.status !== 'idle') {
      stopInternal(true);
    }
    setState({ muted });
  }

  function toggleMuted(): boolean {
    const next = !state.muted;
    setMuted(next);
    return next;
  }

  function clearCache(): void {
    for (const entry of cache.values()) {
      urlApi.revokeObjectURL(entry.url);
    }
    cache.clear();
  }

  return {
    getSnapshot: () => state,
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    play,
    toggleMessage,
    pause,
    resume,
    retry,
    stop: () => stopInternal(true),
    setSpeed,
    cycleSpeed,
    setMuted,
    toggleMuted,
    clearCache,
    getCacheSize: () => cache.size,
  };
}

export const voiceTtsPlayer = createVoiceTtsPlayer();

export function useVoiceTtsState(): TtsPlaybackState {
  return useSyncExternalStore(
    voiceTtsPlayer.subscribe,
    voiceTtsPlayer.getSnapshot,
    voiceTtsPlayer.getSnapshot,
  );
}

export function stopVoiceTtsPlayback(): void {
  voiceTtsPlayer.stop();
}
