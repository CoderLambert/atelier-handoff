/**
 * @file 实现全应用单例语音播报（TTS）播放器编排，组合状态存储、分段预取队列与播放回退链路。
 * @implementation 将 LRU 缓存/预取拆分至 tts-audio-queue.ts，状态与参数辅助拆分至 tts-playback-state.ts；本模块负责播放生命周期、HTML5/WebAudio/WAV 回退与公开单例导出。
 * @updated 2026-12-27T04:36:00-06:00
 */
import { useSyncExternalStore } from 'react';
import type { VoiceTtsConfig } from '@shared/types';
import { cleanMarkdownForTts, splitTtsChunks } from '@shared/voice';
import { synthesizeVoiceAudio } from '@/use-query/voice/use-synthesize-voice';
import type {
  TtsAudioElementLike,
  TtsPlaybackState,
  TtsPlayRequest,
  TtsSynthesizeFn,
  VoiceTtsPlayerDeps,
} from './types';
import {
  createTtsAudioQueue,
  type CachedAudioEntry,
  type TtsFetchedAudio,
} from './tts-audio-queue';
import {
  TTS_SPEED_STEPS,
  buildExcerpt,
  computePlaybackRate,
  createTtsPlaybackStore,
  defaultCreateAudio,
  defaultUrlApi,
  errorToMessage,
  isAbortError,
  isAutoPlayNotAllowedError,
  isMediaNotSupportedError,
  resolveEngineParams,
  supportsMp3Playback,
} from './tts-playback-state';
import { createWebAudioElement, readBlobMagicHex } from './web-audio-playback';

export { TTS_SPEED_STEPS } from './tts-playback-state';

const DEFAULT_MAX_CACHE_ENTRIES = 24;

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

  const store = createTtsPlaybackStore();
  const queue = createTtsAudioQueue({ synthesize, urlApi, maxCacheEntries });

  let playbackToken = 0;
  let activeAudio: TtsAudioElementLike | null = null;
  let activeAudioIsAutoPlay = false;
  let activeChunkSynthesizedSpeed = 1.0;
  let activeConfig: VoiceTtsConfig | undefined;
  let lastRequest: TtsPlayRequest | null = null;
  let activeChunks: string[] = [];
  let forceWavFallback = !supportsMp3Playback();
  let preferWebAudio = false;

  const getCurrentToken = () => playbackToken;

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
    queue.abortAllInFlight();
    detachAudio();
    activeChunks = [];
    activeConfig = undefined;
    activeAudioIsAutoPlay = false;
    activeChunkSynthesizedSpeed = 1.0;
    if (resetToIdle) {
      lastRequest = null;
      store.resetToIdle();
    }
  }

  function fetchChunkAt(
    chunkIndex: number,
    token: number,
    speed: number,
    formatOverride?: 'mp3' | 'wav',
  ): Promise<TtsFetchedAudio> {
    const text = activeChunks[chunkIndex];
    if (!text) {
      return Promise.reject(new Error('Missing TTS chunk'));
    }
    return queue.fetchChunk({
      chunkIndex,
      text,
      config: activeConfig,
      speed,
      token,
      getCurrentToken,
      forceWavFallback,
      formatOverride,
    });
  }

  function schedulePrefetch(nextChunkIndex: number, token: number) {
    if (token !== playbackToken) return;
    if (nextChunkIndex >= activeChunks.length) return;
    if (queue.hasPrefetch(nextChunkIndex)) return;
    void fetchChunkAt(nextChunkIndex, token, store.getSnapshot().speed).catch(() => {
      // Errors for prefetched chunks are handled when playback advances to them.
    });
  }

  async function playChunk(chunkIndex: number, token: number, isAutoPlay: boolean): Promise<void> {
    if (token !== playbackToken) return;
    if (chunkIndex >= activeChunks.length) {
      stopInternal(true);
      return;
    }

    store.setState({
      status: 'loading',
      currentChunkIndex: chunkIndex,
      autoPlayBlocked: false,
      error: null,
      errorCode: null,
    });

    const chunkSpeedAtFetch = store.getSnapshot().speed;
    const resolved = resolveEngineParams(activeConfig, chunkSpeedAtFetch);
    let retriedWithWav = false;

    const bindAndPlayAudio = async (
      audio: TtsAudioElementLike,
      fetched: CachedAudioEntry,
    ): Promise<void> => {
      detachAudio();
      activeChunkSynthesizedSpeed = resolved.engine === 'google-gemini' ? 1.0 : chunkSpeedAtFetch;
      audio.playbackRate = computePlaybackRate(
        resolved.engine,
        store.getSnapshot().speed,
        activeChunkSynthesizedSpeed,
      );
      activeAudio = audio;
      audio.onended = () => {
        if (token !== playbackToken) return;
        void playChunk(chunkIndex + 1, token, isAutoPlay);
      };
      audio.onerror = () => {
        if (token !== playbackToken) return;
        const detail = `Audio playback error (${fetched.contentType || 'unknown'}, ${fetched.size}B)`;
        store.setErrorState(
          new DOMException(detail, 'NotSupportedError'),
          lastRequest !== null,
          detail,
        );
      };
      await audio.play();
    };

    const markPlaying = () => {
      store.setState({
        status: 'playing',
        currentChunkIndex: chunkIndex,
        autoPlayBlocked: false,
        error: null,
        errorCode: null,
      });
      schedulePrefetch(chunkIndex + 1, token);
    };

    const markAutoPlayBlocked = () => {
      store.setState({
        status: 'paused',
        currentChunkIndex: chunkIndex,
        autoPlayBlocked: true,
        error: null,
        errorCode: null,
      });
    };

    while (true) {
      let fetched: TtsFetchedAudio;
      try {
        fetched = await fetchChunkAt(
          chunkIndex,
          token,
          chunkSpeedAtFetch,
          retriedWithWav ? 'wav' : undefined,
        );
      } catch (error) {
        if (token !== playbackToken || isAbortError(error)) return;
        store.setErrorState(error, lastRequest !== null);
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
          markPlaying();
          return;
        } catch (error) {
          if (token !== playbackToken || isAbortError(error)) return;
          if (isAutoPlayNotAllowedError(error)) {
            markAutoPlayBlocked();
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
          markPlaying();
          return;
        } catch (webAudioErr) {
          if (token !== playbackToken || isAbortError(webAudioErr)) return;
          if (isAutoPlayNotAllowedError(webAudioErr)) {
            markAutoPlayBlocked();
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
        queue.evict(fetched.cacheKey);
        forceWavFallback = true;
        retriedWithWav = true;
        continue;
      }

      const magic = await readBlobMagicHex(fetched.blob);
      const detail = fetched.contentType
        ? ` [${fetched.contentType}, ${fetched.size}B${magic ? `, magic:${magic}` : ''}]`
        : '';
      store.setErrorState(playError, lastRequest !== null, `${errorToMessage(playError)}${detail}`);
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

    const nextSpeed = request.config?.speed ?? store.getSnapshot().speed;
    store.setState({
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
    const current = store.getSnapshot();
    if (
      current.messageId === request.messageId &&
      (current.status === 'loading' || current.status === 'playing' || current.status === 'paused')
    ) {
      stopInternal(true);
      return;
    }
    await play(request);
  }

  function pause(): void {
    if (!activeAudio || store.getSnapshot().status !== 'playing') return;
    activeAudio.pause();
    store.setState({ status: 'paused', autoPlayBlocked: false });
  }

  async function resume(): Promise<void> {
    const current = store.getSnapshot();
    if (current.status !== 'paused' || !activeAudio) return;
    const token = playbackToken;
    try {
      await activeAudio.play();
      if (token !== playbackToken) return;
      store.setState({ status: 'playing', autoPlayBlocked: false, error: null, errorCode: null });
      schedulePrefetch(current.currentChunkIndex + 1, token);
    } catch (error) {
      if (token !== playbackToken || isAbortError(error)) return;
      if (isAutoPlayNotAllowedError(error)) {
        store.setState({ status: 'paused', autoPlayBlocked: true, error: null, errorCode: null });
        return;
      }
      store.setErrorState(error, lastRequest !== null);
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
    const current = store.getSnapshot();
    const clamped = Math.min(2, Math.max(0.75, Number(nextSpeed.toFixed(2))));
    const resolved = resolveEngineParams(activeConfig, clamped);
    if (activeAudio) {
      activeAudio.playbackRate = computePlaybackRate(
        resolved.engine,
        clamped,
        activeChunkSynthesizedSpeed,
      );
    }
    if (clamped !== current.speed && resolved.engine !== 'google-gemini') {
      // Server-side speed engines must not reuse a prefetch synthesized at the old speed.
      queue.clearPrefetch();
    }
    store.setState({ speed: clamped });
  }

  function cycleSpeed(): number {
    const current = store.getSnapshot();
    const currentIndex = TTS_SPEED_STEPS.findIndex((step) => Math.abs(step - current.speed) < 0.05);
    const nextStep = TTS_SPEED_STEPS[(currentIndex + 1) % TTS_SPEED_STEPS.length] ?? 1;
    setSpeed(nextStep);
    return nextStep;
  }

  function setMuted(muted: boolean): void {
    if (muted && activeAudioIsAutoPlay && store.getSnapshot().status !== 'idle') {
      stopInternal(true);
    }
    store.setState({ muted });
  }

  function toggleMuted(): boolean {
    const next = !store.getSnapshot().muted;
    setMuted(next);
    return next;
  }

  return {
    getSnapshot: store.getSnapshot,
    subscribe: store.subscribe,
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
    clearCache: queue.clearCache,
    getCacheSize: queue.getCacheSize,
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
