/**
 * @file 管理 models.dev 开源模型元数据目录的磁盘缓存、ETag 条件刷新与运行时查询入口。
 * @implementation 原子写入精简索引至数据目录缓存，采用过期后台更新、单飞去重与离线容错策略，供多厂商模型发现与运行上下文解析复用，并提供静态发现端点的目录模型枚举。
 * @updated 2026-12-25T14:35:00+08:00
 */
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import type { ModelCapabilities } from '#shared/types.js';
import {
  listModelsDevModelIds,
  lookupModelsDevIndex,
  parseStoredModelsDevIndex,
  projectModelsDevApiPayload,
  type ModelsDevIndex,
  type ModelsDevListQuery,
  type ModelsDevLookupQuery,
} from './models-dev-index.js';

export type {
  ModelsDevIndex,
  ModelsDevListQuery,
  ModelsDevLookupQuery,
  ModelsDevModelEntry,
} from './models-dev-index.js';
export { lookupModelsDevIndex, projectModelsDevApiPayload } from './models-dev-index.js';

export const DEFAULT_MODELS_DEV_URL = 'https://models.dev/api.json';
const DEFAULT_TTL_MS = 12 * 60 * 60 * 1000;
const DEFAULT_TIMEOUT_MS = 6_000;
const FAILURE_BACKOFF_MS = 60_000;

export interface ModelsDevCatalog {
  lookup(query: ModelsDevLookupQuery): Promise<ModelCapabilities | undefined>;
  lookupSync(query: ModelsDevLookupQuery): ModelCapabilities | undefined;
  listModelIds(query: ModelsDevListQuery): string[];
  warm(): Promise<void>;
}

export interface CreateModelsDevCatalogOptions {
  cacheDir?: string;
  url?: string;
  ttlMs?: number;
  timeoutMs?: number;
  fetchEnabled?: boolean;
  fetchImpl?: typeof fetch;
  now?: () => number;
}

function defaultFetchEnabled(options: CreateModelsDevCatalogOptions): boolean {
  if (options.fetchEnabled !== undefined) return options.fetchEnabled;
  if (options.fetchImpl) return true;
  if (process.env.ATELIER_MODELS_DEV_DISABLED === '1') return false;
  if (process.env.ATELIER_MODELS_DEV_URL) return true;
  if (process.execArgv.includes('--test')) return false;
  return true;
}

export function createModelsDevCatalog(
  options: CreateModelsDevCatalogOptions = {},
): ModelsDevCatalog {
  const url = options.url ?? process.env.ATELIER_MODELS_DEV_URL ?? DEFAULT_MODELS_DEV_URL;
  const ttlMs = options.ttlMs ?? DEFAULT_TTL_MS;
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const fetchEnabled = defaultFetchEnabled(options);
  const fetchImpl = options.fetchImpl ?? fetch;
  const clock = options.now ?? Date.now;
  const cachePath = options.cacheDir ? join(options.cacheDir, 'models-dev-index.json') : undefined;

  let memoryIndex: ModelsDevIndex | undefined;
  let diskLoaded = false;
  let diskLoadPromise: Promise<void> | undefined;
  let refreshPromise: Promise<void> | undefined;
  let lastFailedAt = 0;

  async function saveDiskCache(index: ModelsDevIndex): Promise<void> {
    if (!cachePath) return;
    const tempPath = `${cachePath}.${process.pid}.${clock()}.tmp`;
    try {
      await mkdir(dirname(cachePath), { recursive: true, mode: 0o700 });
      await writeFile(tempPath, JSON.stringify(index), { mode: 0o600 });
      await rename(tempPath, cachePath);
    } catch {
      await rm(tempPath, { force: true }).catch(() => undefined);
    }
  }

  async function loadDiskCache(): Promise<void> {
    if (diskLoaded) return;
    if (diskLoadPromise) return diskLoadPromise;
    diskLoadPromise = (async () => {
      if (!cachePath) {
        diskLoaded = true;
        return;
      }
      try {
        const raw = await readFile(cachePath, 'utf8');
        const parsed = parseStoredModelsDevIndex(JSON.parse(raw));
        if (parsed && (!memoryIndex || parsed.fetchedAt > memoryIndex.fetchedAt)) {
          memoryIndex = parsed;
        }
      } catch {
        /* Cache absent or unreadable; remote refresh will populate it. */
      } finally {
        diskLoaded = true;
        diskLoadPromise = undefined;
      }
    })();
    return diskLoadPromise;
  }

  function isFresh(): boolean {
    return memoryIndex !== undefined && clock() - memoryIndex.fetchedAt < ttlMs;
  }

  async function refreshFromRemote(): Promise<void> {
    if (!fetchEnabled) return;
    if (clock() - lastFailedAt < FAILURE_BACKOFF_MS) return;
    if (refreshPromise) return refreshPromise;
    refreshPromise = (async () => {
      try {
        const headers: Record<string, string> = { Accept: 'application/json' };
        if (memoryIndex?.etag) headers['If-None-Match'] = memoryIndex.etag;
        const response = await fetchImpl(url, {
          headers,
          redirect: 'follow',
          signal: AbortSignal.timeout(timeoutMs),
        });
        if (response.status === 304 && memoryIndex) {
          memoryIndex = { ...memoryIndex, fetchedAt: clock() };
          await saveDiskCache(memoryIndex);
          return;
        }
        if (!response.ok) {
          lastFailedAt = clock();
          return;
        }
        const etag = response.headers.get('etag')?.trim() || undefined;
        const projected = projectModelsDevApiPayload(await response.json(), clock(), etag);
        if (!projected) {
          lastFailedAt = clock();
          return;
        }
        memoryIndex = projected;
        await saveDiskCache(projected);
      } catch {
        lastFailedAt = clock();
      } finally {
        refreshPromise = undefined;
      }
    })();
    return refreshPromise;
  }

  async function ensureIndex(): Promise<ModelsDevIndex | undefined> {
    await loadDiskCache();
    if (isFresh()) return memoryIndex;
    if (memoryIndex) {
      // Stale-while-revalidate: never block model lookup when a disk snapshot exists.
      void refreshFromRemote();
      return memoryIndex;
    }
    await refreshFromRemote();
    return memoryIndex;
  }

  return {
    async lookup(query: ModelsDevLookupQuery): Promise<ModelCapabilities | undefined> {
      const index = await ensureIndex();
      return index ? lookupModelsDevIndex(index, query) : undefined;
    },
    lookupSync(query: ModelsDevLookupQuery): ModelCapabilities | undefined {
      return memoryIndex ? lookupModelsDevIndex(memoryIndex, query) : undefined;
    },
    listModelIds(query: ModelsDevListQuery): string[] {
      return memoryIndex ? listModelsDevModelIds(memoryIndex, query) : [];
    },
    async warm(): Promise<void> {
      await loadDiskCache();
      if (!isFresh()) await refreshFromRemote();
    },
  };
}
