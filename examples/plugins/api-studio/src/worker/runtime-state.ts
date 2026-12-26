/**
 * @file examples/plugins/api-studio/src/worker/runtime-state.ts
 * @implementation API Studio Worker 共享运行时状态容器、SQLite 持久化挂载、集合索引/历史记录维护与工作区扫描服务。
 * @updated 2026-12-26
 */

import { join } from 'node:path';
import { inferSchemaRootType } from '../shared/data-models.js';
import { sanitizeCookieJarEntries } from '../shared/cookie-jar.js';
import { mergeImportedCollection } from '../shared/importers.js';
import {
  HTTP_METHODS,
  MAX_HISTORY_ENTRIES,
  type ApiCollection,
  type ApiEndpoint,
  type ApiEnvironment,
  type ApifoxConfig,
  type CollectionIndexPayload,
  type CollectionRunStreamChunk,
  type CollectionRunSummary,
  type CollectionSummary,
  type CookieJarEntry,
  type HistoryEntry,
  type WorkspaceCliTool,
} from '../shared/types.js';
import { createHostBridge } from './host-bridge.js';
import { createPkceSessionManager } from './oauth2-service.js';
import { createOfficialHubSpecCache } from './http-executor.js';
import { createLocalMockServer } from './mock-server.js';
import { createSseClientManager } from './sse-client.js';
import { createWsClientManager } from './ws-client.js';
import { scanWorkspaceSpecs } from './workspace-scanner.js';
import { openApiStudioDb, toEndpointIndexItem, type ApiStudioDb } from './storage/sqlite-store.js';

export const PROJECT_ID = process.env.ATELIER_PROJECT_ID || 'global';
export const STREAM_WINDOW_BYTES = 262_144;
export const METHOD_SET = new Set<string>(HTTP_METHODS);
export const MAX_PENDING_SYNC_BUFFERS = 4;
export const MAX_PENDING_SYNC_BYTES = 50 * 1024 * 1024;
export const PENDING_SYNC_TTL_MS = 60_000;

export interface PendingSyncBuffer {
  total: number;
  chunks: Array<string | undefined>;
  received: number;
  totalBytes: number;
  updatedAt: number;
}

export interface ActiveStreamState {
  streamId: string;
  cancelled: boolean;
  sentBytes: number;
  ackedBytes: number;
  queue: CollectionRunStreamChunk[];
  pendingEnd: { hasEnd: boolean; result?: CollectionRunSummary };
}

export const bridge = createHostBridge();
export const pkceSessions = createPkceSessionManager();
export const pendingSyncBuffers = new Map<string, PendingSyncBuffer>();
export const officialHubSpecCache = createOfficialHubSpecCache({
  ttlMs: 30 * 60 * 1000,
  maxEntries: 4,
});
export const activeStreams = new Map<string, ActiveStreamState>();

export const mockServer = createLocalMockServer((mockState) => {
  bridge.emitEvent('mock.status', mockState);
});

export const wsClient = createWsClientManager((wsEvent) => {
  bridge.emitEvent('ws.event', wsEvent);
});

export const sseClient = createSseClientManager((sseEvent) => {
  bridge.emitEvent('sse.event', sseEvent);
});

export const workerState: {
  collections: ApiCollection[];
  environments: ApiEnvironment[];
  activeEnvId: string | null;
  history: HistoryEntry[];
  cookies: CookieJarEntry[];
  cliTools: WorkspaceCliTool[];
  apifoxConfig: ApifoxConfig;
  activeCollectionId: string | null;
  studioDb: ApiStudioDb | null;
  activeLoadTestController: AbortController | null;
} = {
  collections: [],
  environments: [],
  activeEnvId: null,
  history: [],
  cookies: [],
  cliTools: [],
  apifoxConfig: {
    baseUrl: 'https://api.apifox.com',
    projectId: '',
    locale: 'zh-CN',
    hasToken: false,
  },
  activeCollectionId: null,
  studioDb: null,
  activeLoadTestController: null,
};

export function prunePendingSyncBuffers(now = Date.now()): void {
  for (const [key, buf] of Array.from(pendingSyncBuffers.entries())) {
    if (now - buf.updatedAt > PENDING_SYNC_TTL_MS) {
      pendingSyncBuffers.delete(key);
    }
  }
}

export function hydrateMemoryFromDb(db: ApiStudioDb): void {
  workerState.collections = db.loadAllFullCollections();
  workerState.environments = db.listEnvironments();
  workerState.activeEnvId = db.getMeta<string>('activeEnvironmentId');
  workerState.activeCollectionId = db.getMeta<string>('activeCollectionId');
  const savedCookies = db.getMeta<CookieJarEntry[]>('cookieJar');
  if (Array.isArray(savedCookies)) {
    workerState.cookies = sanitizeCookieJarEntries(savedCookies);
  }
  const savedApifox = db.getMeta<ApifoxConfig>('apifoxConfig');
  if (savedApifox && typeof savedApifox === 'object') {
    workerState.apifoxConfig = { ...workerState.apifoxConfig, ...savedApifox };
  }
  workerState.history = db.listHistory(MAX_HISTORY_ENTRIES);
  if (
    !workerState.activeCollectionId ||
    !workerState.collections.some((c) => c.id === workerState.activeCollectionId)
  ) {
    workerState.activeCollectionId = workerState.collections[0]?.id ?? null;
  }
}

const PLUGIN_DATA_DIR = (process.env.ATELIER_PLUGIN_DATA_DIR || '').trim();
if (PLUGIN_DATA_DIR) {
  try {
    workerState.studioDb = openApiStudioDb(join(PLUGIN_DATA_DIR, 'studio.db'));
    hydrateMemoryFromDb(workerState.studioDb);
  } catch {
    workerState.studioDb = null;
  }
}

export function buildCollectionSummaryFromMemory(col: ApiCollection): CollectionSummary {
  return {
    id: col.id,
    name: col.name,
    ...(col.version ? { version: col.version } : {}),
    ...(col.description ? { description: col.description } : {}),
    ...(col.servers ? { servers: col.servers } : {}),
    ...(col.defaults ? { defaults: col.defaults } : {}),
    folders: col.folders,
    ...(col.wsSessions ? { wsSessions: col.wsSessions } : {}),
    ...(col.source ? { source: col.source } : {}),
    endpointCount: col.endpoints.length,
    schemaCount: (col.schemas ?? []).length,
    updatedAt: col.updatedAt,
  };
}

export function getCollectionIndexPayload(collectionId: string): CollectionIndexPayload | null {
  if (workerState.studioDb) {
    return workerState.studioDb.getCollectionIndex(collectionId);
  }
  const col = workerState.collections.find((c) => c.id === collectionId);
  if (!col) return null;
  return {
    collection: buildCollectionSummaryFromMemory(col),
    endpoints: col.endpoints.map(toEndpointIndexItem),
    schemas: (col.schemas ?? []).map((sc) => ({
      id: sc.id,
      collectionId: sc.collectionId,
      name: sc.name,
      ...(sc.folderPath ? { folderPath: sc.folderPath } : {}),
      ...(sc.description ? { description: sc.description.slice(0, 160) } : {}),
      rootType: inferSchemaRootType(sc.schema),
      updatedAt: sc.updatedAt,
    })),
  };
}

export function persistMergedCollection(collectionId: string): void {
  if (!workerState.studioDb) return;
  const col = workerState.collections.find((c) => c.id === collectionId);
  if (col) {
    workerState.studioDb.upsertCollection(col);
  }
}

export function listAllCollectionSummaries(): CollectionSummary[] {
  if (workerState.studioDb) {
    return workerState.studioDb.listCollectionSummaries();
  }
  return workerState.collections.map(buildCollectionSummaryFromMemory);
}

export function pushHistory(entry: HistoryEntry): void {
  workerState.history.unshift(entry);
  if (workerState.history.length > MAX_HISTORY_ENTRIES) {
    workerState.history = workerState.history.slice(0, MAX_HISTORY_ENTRIES);
  }
  workerState.studioDb?.appendHistory(entry);
}

export function findEndpointById(
  endpointId: string,
): { collection: ApiCollection; endpoint: ApiEndpoint } | null {
  for (const col of workerState.collections) {
    const ep = col.endpoints.find((e) => e.id === endpointId);
    if (ep) return { collection: col, endpoint: ep };
  }
  return null;
}

export function resolveActiveEnvironment(envId?: string | null): ApiEnvironment | null {
  const targetId = envId ?? workerState.activeEnvId;
  if (!targetId) return workerState.environments[0] ?? null;
  return workerState.environments.find((e) => e.id === targetId) ?? null;
}

export async function runWorkspaceScan(): Promise<{
  added: number;
  updated: number;
  discoveredFiles: string[];
  cliTools: WorkspaceCliTool[];
  errors: Array<{ file: string; message: string }>;
}> {
  const result = await scanWorkspaceSpecs({
    readdir: async (path) => {
      const raw = await bridge.hostCall<
        Array<{ name: string; type?: string; isDirectory?: boolean }>
      >('fs', 'readdir', path ? { path } : {});
      return Array.isArray(raw) ? raw : [];
    },
    readFile: async (path) => {
      const raw = await bridge.hostCall<string>('fs', 'readFile', { path });
      return typeof raw === 'string' ? raw : String(raw ?? '');
    },
  });

  let added = 0;
  let updated = 0;
  for (const col of result.collections) {
    const merged = mergeImportedCollection(workerState.collections, col);
    workerState.collections = merged.collections;
    persistMergedCollection(merged.collectionId);
    added += merged.added;
    updated += merged.updated;
  }
  workerState.cliTools = result.cliTools;
  if (mockServer.getState().running) {
    mockServer.updateRoutes(workerState.collections);
  }
  return {
    added,
    updated,
    discoveredFiles: result.discoveredFiles,
    cliTools: workerState.cliTools,
    errors: result.errors,
  };
}

export async function shutdownWorkerResources(): Promise<void> {
  bridge.dispose('Worker shutting down.');
  pkceSessions.disposeAll();
  wsClient.dispose();
  sseClient.dispose();
  try {
    await mockServer.stop();
  } catch {
    /* ignore */
  }
  workerState.studioDb?.close();
  workerState.studioDb = null;
}
