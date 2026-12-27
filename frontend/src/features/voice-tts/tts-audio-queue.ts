/**
 * @file 提供 TTS 音频分段预取队列与 LRU ObjectURL 内存缓存。
 * @implementation 管理 AbortController 取消、第 i+1 段异步预取、LRU 淘汰释放 ObjectURL 以及失败缓存剔除。
 * @updated 2026-12-27T04:36:00-06:00
 */
import type { VoiceTtsConfig } from '@shared/types';
import type { VoiceTtsSynthesizeRequest } from '@shared/voice';
import type { TtsSynthesizeFn, TtsUrlApi } from './types';
import { buildCacheKey, resolveEngineParams } from './tts-playback-state';

export interface CachedAudioEntry {
  url: string;
  blob: Blob;
  contentType: string;
  size: number;
}

export interface TtsFetchedAudio extends CachedAudioEntry {
  cacheKey: string;
}

export interface TtsAudioQueue {
  fetchChunk: (params: {
    chunkIndex: number;
    text: string;
    config?: VoiceTtsConfig;
    speed: number;
    token: number;
    getCurrentToken: () => number;
    forceWavFallback: boolean;
    formatOverride?: 'mp3' | 'wav';
  }) => Promise<TtsFetchedAudio>;
  hasPrefetch: (chunkIndex: number) => boolean;
  clearPrefetch: () => void;
  abortAllInFlight: () => void;
  evict: (cacheKey: string) => void;
  clearCache: () => void;
  getCacheSize: () => number;
}

export function createTtsAudioQueue(deps: {
  synthesize: TtsSynthesizeFn;
  urlApi: TtsUrlApi;
  maxCacheEntries: number;
}): TtsAudioQueue {
  const { synthesize, urlApi, maxCacheEntries } = deps;
  const cache = new Map<string, CachedAudioEntry>();
  let activeControllers = new Set<AbortController>();
  let prefetchedPromises = new Map<number, Promise<TtsFetchedAudio>>();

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

  function evict(cacheKey: string): void {
    const badEntry = cache.get(cacheKey);
    if (badEntry) {
      cache.delete(cacheKey);
      urlApi.revokeObjectURL(badEntry.url);
    }
  }

  function clearCache(): void {
    for (const entry of cache.values()) {
      urlApi.revokeObjectURL(entry.url);
    }
    cache.clear();
  }

  function clearPrefetch(): void {
    prefetchedPromises = new Map();
  }

  function abortAllInFlight(): void {
    for (const controller of activeControllers) {
      controller.abort();
    }
    activeControllers = new Set();
    prefetchedPromises = new Map();
  }

  async function fetchChunk(params: {
    chunkIndex: number;
    text: string;
    config?: VoiceTtsConfig;
    speed: number;
    token: number;
    getCurrentToken: () => number;
    forceWavFallback: boolean;
    formatOverride?: 'mp3' | 'wav';
  }): Promise<TtsFetchedAudio> {
    const {
      chunkIndex,
      text,
      config,
      speed,
      token,
      getCurrentToken,
      forceWavFallback,
      formatOverride,
    } = params;

    if (!formatOverride) {
      const existingPromise = prefetchedPromises.get(chunkIndex);
      if (existingPromise) return existingPromise;
    }

    const resolved = resolveEngineParams(config, speed);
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
      ...(config?.stylePrompt?.trim() ? { stylePrompt: config.stylePrompt.trim() } : {}),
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
        if (token === getCurrentToken()) {
          prefetchedPromises.delete(chunkIndex);
        }
      }
    })();

    if (!formatOverride) {
      prefetchedPromises.set(chunkIndex, promise);
    }
    return promise;
  }

  return {
    fetchChunk,
    hasPrefetch: (chunkIndex: number) => prefetchedPromises.has(chunkIndex),
    clearPrefetch,
    abortAllInFlight,
    evict,
    clearCache,
    getCacheSize: () => cache.size,
  };
}
