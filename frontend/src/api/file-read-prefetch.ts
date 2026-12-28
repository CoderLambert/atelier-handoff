/**
 * @file 提供编辑器文件读取的单飞短 TTL 意图预读缓存（支持一次消费、容量淘汰、AbortSignal 协作与细粒度保存失效）。
 * @implementation 用于文件树 pointerdown 意图预读：若 click 到达时预读仍在途则直接复用同一 Promise 且响应调用方 AbortSignal，命中即消费避免脏数据；通过最大条目、总字节上限与条目级 invalidated 标记防止内存膨胀和竞态回写，同时不误伤无关在途预读。
 * @updated 2026-12-28T14:34:00-08:00
 */
import type { ReadProjectFileResponse } from '@shared/lsp';

export const DEFAULT_PREFETCH_MAX_ENTRIES = 4;
export const DEFAULT_PREFETCH_MAX_TOTAL_BYTES = 2 * 1024 * 1024;
export const DEFAULT_PREFETCH_TTL_MS = 5_000;

export interface FileReadPrefetchCacheOptions {
  readonly maxEntries?: number;
  readonly maxTotalBytes?: number;
  readonly ttlMs?: number;
  readonly now?: () => number;
}

export interface FileReadPrefetchCache {
  prefetch(projectId: string, path: string): Promise<void>;
  readThrough(
    projectId: string,
    path: string,
    signal?: AbortSignal,
  ): Promise<ReadProjectFileResponse>;
  invalidate(projectId: string, path?: string): void;
  clear(): void;
}

interface CachedEntry {
  readonly data: ReadProjectFileResponse;
  readonly bytes: number;
  readonly expiresAt: number;
}

interface InflightEntry {
  readonly promise: Promise<ReadProjectFileResponse>;
  consumed: boolean;
  invalidated: boolean;
}

function makeKey(projectId: string, path: string): string {
  return `${projectId}\0${path}`;
}

function estimateBytes(data: ReadProjectFileResponse): number {
  if (typeof data.byteSize === 'number' && Number.isFinite(data.byteSize) && data.byteSize >= 0) {
    return data.byteSize;
  }
  return data.text.length * 2;
}

function createAbortError(signal: AbortSignal): unknown {
  if (signal.reason !== undefined) return signal.reason;
  return new DOMException('The operation was aborted.', 'AbortError');
}

function raceWithAbortSignal<T>(promise: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) return promise;
  if (signal.aborted) return Promise.reject(createAbortError(signal));

  return new Promise<T>((resolve, reject) => {
    const onAbort = () => {
      reject(createAbortError(signal));
    };
    signal.addEventListener('abort', onAbort, { once: true });
    promise.then(
      (value) => {
        signal.removeEventListener('abort', onAbort);
        resolve(value);
      },
      (err: unknown) => {
        signal.removeEventListener('abort', onAbort);
        reject(err);
      },
    );
  });
}

/**
 * Creates a bounded, single-flight, one-shot prefetch cache for project file reads.
 */
export function createFileReadPrefetchCache(
  fetcher: (
    projectId: string,
    path: string,
    signal?: AbortSignal,
  ) => Promise<ReadProjectFileResponse>,
  options?: FileReadPrefetchCacheOptions,
): FileReadPrefetchCache {
  const maxEntries = Math.max(1, options?.maxEntries ?? DEFAULT_PREFETCH_MAX_ENTRIES);
  const maxTotalBytes = Math.max(1, options?.maxTotalBytes ?? DEFAULT_PREFETCH_MAX_TOTAL_BYTES);
  const ttlMs = Math.max(1, options?.ttlMs ?? DEFAULT_PREFETCH_TTL_MS);
  const now = options?.now ?? (() => Date.now());

  const entries = new Map<string, CachedEntry>();
  const inflight = new Map<string, InflightEntry>();
  let totalBytes = 0;

  const deleteEntry = (key: string) => {
    const existing = entries.get(key);
    if (!existing) return;
    entries.delete(key);
    totalBytes = Math.max(0, totalBytes - existing.bytes);
  };

  const pruneExpired = () => {
    const ts = now();
    for (const [key, entry] of entries) {
      if (entry.expiresAt <= ts) {
        deleteEntry(key);
      }
    }
  };

  const storeEntry = (key: string, data: ReadProjectFileResponse) => {
    const bytes = estimateBytes(data);
    if (bytes > maxTotalBytes) {
      deleteEntry(key);
      return;
    }
    deleteEntry(key);
    pruneExpired();
    while (entries.size >= maxEntries || totalBytes + bytes > maxTotalBytes) {
      const oldestKey = entries.keys().next().value;
      if (oldestKey === undefined) break;
      deleteEntry(oldestKey);
    }
    entries.set(key, { data, bytes, expiresAt: now() + ttlMs });
    totalBytes += bytes;
  };

  return {
    async prefetch(projectId, path) {
      if (!projectId || !path) return;
      const key = makeKey(projectId, path);
      pruneExpired();
      if (entries.has(key) || inflight.has(key)) return;

      const promise = fetcher(projectId, path);
      const record: InflightEntry = { promise, consumed: false, invalidated: false };
      inflight.set(key, record);

      try {
        const data = await promise;
        if (inflight.get(key) === record) {
          inflight.delete(key);
        }
        if (!record.consumed && !record.invalidated) {
          storeEntry(key, data);
        }
      } catch {
        if (inflight.get(key) === record) {
          inflight.delete(key);
        }
      }
    },

    async readThrough(projectId, path, signal) {
      if (signal?.aborted) {
        return fetcher(projectId, path, signal);
      }
      const key = makeKey(projectId, path);
      const cached = entries.get(key);
      if (cached) {
        deleteEntry(key);
        if (cached.expiresAt > now()) {
          return cached.data;
        }
      }

      const active = inflight.get(key);
      if (active) {
        active.consumed = true;
        inflight.delete(key);
        return raceWithAbortSignal(active.promise, signal);
      }

      return fetcher(projectId, path, signal);
    },

    invalidate(projectId, path) {
      if (path !== undefined) {
        const key = makeKey(projectId, path);
        deleteEntry(key);
        const active = inflight.get(key);
        if (active) {
          active.invalidated = true;
          inflight.delete(key);
        }
        return;
      }
      const prefix = `${projectId}\0`;
      for (const key of [...entries.keys()]) {
        if (key.startsWith(prefix)) deleteEntry(key);
      }
      for (const [key, active] of [...inflight.entries()]) {
        if (key.startsWith(prefix)) {
          active.invalidated = true;
          inflight.delete(key);
        }
      }
    },

    clear() {
      entries.clear();
      for (const active of inflight.values()) {
        active.invalidated = true;
      }
      inflight.clear();
      totalBytes = 0;
    },
  };
}
