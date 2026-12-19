/**
 * @file API Studio Tier 2 ExtensionHost Worker 入口。
 * @implementation 承担无 CORS HTTP 代理执行、AES-256-GCM 凭据存取、cURL/OpenAPI/Swagger/Postman 解析、工作区扫描、Apifox 开放 API 同步、流式 Collection Runner（stream.runCollection）、本地 127.0.0.1 Mock Server，以及 MCP 工具与斜杠命令调度。
 * @updated 2026-12-19T07:26:00-08:00
 */
import { randomUUID } from 'node:crypto';
import { expandRunTargetsWithCases } from '../shared/cases.js';
import { applySetCookiesToJar, normalizeCookieDomain, normalizeCookiePath, sanitizeCookieJarEntries } from '../shared/cookie-jar.js';
import { GRAPHQL_INTROSPECTION_QUERY, parseGraphqlIntrospection } from '../shared/graphql.js';
import { autoImportSpec, computeCollectionMergeDiff, filterIncomingCollectionByKeys, mergeImportedCollection } from '../shared/importers.js';
import { redactAssertions, redactEndpointForExternal, redactSchemaViolations, redactSecretsInString, redactUrl } from '../shared/redaction.js';
import {
  HTTP_METHODS,
  MAX_HISTORY_ENTRIES,
  PLUGIN_ID,
  createEmptyEndpoint,
  type ApiCollection,
  type ApiEndpoint,
  type ApiEnvironment,
  type ApifoxConfig,
  type CollectionRunItemResult,
  type CollectionRunStreamChunk,
  type CollectionRunSummary,
  type CookieJarEntry,
  type HistoryEntry,
  type HttpMethod,
  type WorkspaceCliTool,
  type WorkspaceSnapshot,
  type WsHeartbeatConfig,
  type WsReconnectConfig,
} from '../shared/types.js';
import { syncApifoxProject } from './apifox-sync.js';
import {
  apifoxTokenCredentialKey,
  createHostBridge,
  envSecretCredentialKey,
} from './host-bridge.js';
import { findHubTemplateById } from '../shared/hub-templates.js';
import {
  buildRedactedResponseForMcp,
  createOfficialHubSpecCache,
  executeHttpRequest,
  fetchRemoteSpecSafely,
  MAX_OFFICIAL_HUB_SPEC_BYTES,
  MAX_OFFICIAL_HUB_SPEC_TIMEOUT_MS,
  type SecretResolver,
} from './http-executor.js';
import { createLocalMockServer } from './mock-server.js';
import { createSseClientManager } from './sse-client.js';
import { createWsClientManager } from './ws-client.js';
import { scanWorkspaceSpecs } from './workspace-scanner.js';

const PROJECT_ID = process.env.ATELIER_PROJECT_ID || 'global';
const STREAM_WINDOW_BYTES = 262_144;
const METHOD_SET = new Set<string>(HTTP_METHODS);

const bridge = createHostBridge();

let collections: ApiCollection[] = [];
let environments: ApiEnvironment[] = [];
let activeEnvId: string | null = null;
let history: HistoryEntry[] = [];
let cookies: CookieJarEntry[] = [];
let cliTools: WorkspaceCliTool[] = [];
interface PendingSyncBuffer {
  total: number;
  chunks: Array<string | undefined>;
  received: number;
  totalBytes: number;
  updatedAt: number;
}
const MAX_PENDING_SYNC_BUFFERS = 4;
const MAX_PENDING_SYNC_BYTES = 50 * 1024 * 1024;
const PENDING_SYNC_TTL_MS = 60_000;
const pendingSyncBuffers = new Map<string, PendingSyncBuffer>();

function prunePendingSyncBuffers(now = Date.now()): void {
  for (const [key, buf] of Array.from(pendingSyncBuffers.entries())) {
    if (now - buf.updatedAt > PENDING_SYNC_TTL_MS) {
      pendingSyncBuffers.delete(key);
    }
  }
}

let apifoxConfig: ApifoxConfig = {
  baseUrl: 'https://api.apifox.com',
  projectId: '',
  locale: 'zh-CN',
  hasToken: false,
};

const officialHubSpecCache = createOfficialHubSpecCache({ ttlMs: 30 * 60 * 1000, maxEntries: 4 });

const mockServer = createLocalMockServer((mockState) => {
  bridge.emitEvent('mock.status', mockState);
});

const wsClient = createWsClientManager((wsEvent) => {
  bridge.emitEvent('ws.event', wsEvent);
});

const sseClient = createSseClientManager((sseEvent) => {
  bridge.emitEvent('sse.event', sseEvent);
});

/* ── Credentials & Secret Helpers ── */

async function listCredentialKeys(): Promise<Set<string>> {
  try {
    const keys = await bridge.hostCall<string[]>('credentials', 'listKeys', {});
    return new Set(Array.isArray(keys) ? keys.filter((k) => typeof k === 'string') : []);
  } catch {
    return new Set();
  }
}

function endpointAuthCredentialKey(projectId: string, endpointId: string): string {
  return `epauth:${projectId}:${endpointId}`;
}

const secretResolver: SecretResolver = {
  async getEnvSecret(envId: string, varKey: string): Promise<string | null> {
    try {
      const val = await bridge.hostCall<string | null>('credentials', 'get', {
        key: envSecretCredentialKey(PROJECT_ID, envId, varKey),
      });
      return typeof val === 'string' ? val : null;
    } catch {
      return null;
    }
  },
  async setEnvSecret(envId: string, varKey: string, value: string): Promise<void> {
    await bridge.hostCall('credentials', 'set', {
      key: envSecretCredentialKey(PROJECT_ID, envId, varKey),
      value,
    });
    const env = environments.find((e) => e.id === envId);
    if (env) {
      const existing = env.variables.find((v) => v.key === varKey);
      if (existing) {
        existing.secret = true;
        existing.value = '';
        existing.hasSecret = true;
      } else {
        env.variables.push({
          id: `var-${randomUUID().slice(0, 8)}`,
          key: varKey,
          value: '',
          secret: true,
          enabled: true,
          hasSecret: true,
        });
      }
      env.updatedAt = new Date().toISOString();
    }
  },
  async getEndpointAuthSecret(endpointId: string): Promise<string | null> {
    try {
      const val = await bridge.hostCall<string | null>('credentials', 'get', {
        key: endpointAuthCredentialKey(PROJECT_ID, endpointId),
      });
      return typeof val === 'string' ? val : null;
    } catch {
      return null;
    }
  },
};

function upsertNonSecretEnvVar(envId: string, varKey: string, value: string): void {
  const env = environments.find((e) => e.id === envId);
  if (!env) return;
  const existing = env.variables.find((v) => v.key === varKey);
  if (existing) {
    existing.value = value;
    existing.secret = false;
  } else {
    env.variables.push({
      id: `var-${randomUUID().slice(0, 8)}`,
      key: varKey,
      value,
      secret: false,
      enabled: true,
    });
  }
  env.updatedAt = new Date().toISOString();
}

function pushHistory(entry: HistoryEntry): void {
  history.unshift(entry);
  if (history.length > MAX_HISTORY_ENTRIES) {
    history = history.slice(0, MAX_HISTORY_ENTRIES);
  }
}

async function buildSafeSnapshot(): Promise<WorkspaceSnapshot> {
  const keySet = await listCredentialKeys();
  const safeEnvs = environments.map((env) => ({
    ...env,
    variables: env.variables.map((v) => ({
      ...v,
      value: v.secret ? '' : v.value,
      hasSecret: v.secret ? keySet.has(envSecretCredentialKey(PROJECT_ID, env.id, v.key)) : undefined,
    })),
  }));
  const hasApifoxToken = keySet.has(apifoxTokenCredentialKey(PROJECT_ID));
  apifoxConfig = { ...apifoxConfig, hasToken: hasApifoxToken };

  return {
    collections,
    environments: safeEnvs,
    activeEnvId,
    history,
    cookies,
    apifox: apifoxConfig,
    mock: mockServer.getState(),
    cliTools,
  };
}

function findEndpointById(endpointId: string): { collection: ApiCollection; endpoint: ApiEndpoint } | null {
  for (const col of collections) {
    const ep = col.endpoints.find((e) => e.id === endpointId);
    if (ep) return { collection: col, endpoint: ep };
  }
  return null;
}

function resolveActiveEnvironment(envId?: string | null): ApiEnvironment | null {
  const targetId = envId ?? activeEnvId;
  if (!targetId) return environments[0] ?? null;
  return environments.find((e) => e.id === targetId) ?? null;
}

async function runWorkspaceScan(): Promise<{
  added: number;
  updated: number;
  discoveredFiles: string[];
  cliTools: WorkspaceCliTool[];
  errors: Array<{ file: string; message: string }>;
}> {
  const result = await scanWorkspaceSpecs({
    readdir: async (path) => {
      const raw = await bridge.hostCall<Array<{ name: string; type?: string; isDirectory?: boolean }>>(
        'fs',
        'readdir',
        path ? { path } : {},
      );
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
    const merged = mergeImportedCollection(collections, col);
    collections = merged.collections;
    added += merged.added;
    updated += merged.updated;
  }
  cliTools = result.cliTools;
  if (mockServer.getState().running) {
    mockServer.updateRoutes(collections);
  }
  return {
    added,
    updated,
    discoveredFiles: result.discoveredFiles,
    cliTools,
    errors: result.errors,
  };
}

/* ── Collection Runner (Shared between Stream, Slash Command & MCP Tool) ── */

interface RunCollectionParams {
  collectionId?: string | null;
  folderId?: string | null;
  endpointIds?: string[];
  envId?: string | null;
  stopOnError?: boolean;
  blockCloudMetadata?: boolean;
  onChunk?: (chunk: CollectionRunStreamChunk) => void;
  isCancelled?: () => boolean;
  maxDurationMs?: number;
  allowLongTimeout?: boolean;
}

async function executeCollectionRun(params: RunCollectionParams): Promise<CollectionRunSummary> {
  if (collections.length === 0) {
    await runWorkspaceScan();
  }

  const col = params.collectionId
    ? collections.find(
        (c) =>
          c.id === params.collectionId ||
          c.name.toLowerCase() === params.collectionId!.toLowerCase(),
      )
    : collections[0];

  if (!col) {
    throw new Error(
      params.collectionId
        ? `Collection "${params.collectionId}" not found.`
        : 'No collections available. Import an OpenAPI/Postman spec or run /api-scan first.',
    );
  }

  const folder = params.folderId
    ? col.folders.find(
        (f) => f.id === params.folderId || f.name.toLowerCase() === params.folderId!.toLowerCase(),
      )
    : null;

  const baseEndpoints = params.folderId
    ? col.endpoints.filter((ep) => ep.folderId === (folder?.id ?? params.folderId))
    : col.endpoints;
  const endpointFilter =
    params.endpointIds && params.endpointIds.length > 0 ? new Set(params.endpointIds) : null;
  const targetEndpoints = endpointFilter
    ? baseEndpoints.filter((ep) => endpointFilter.has(ep.id))
    : baseEndpoints;
  const runTargets = expandRunTargetsWithCases(targetEndpoints, true);

  const runId = `run-${randomUUID().slice(0, 10)}`;
  const startedAt = new Date().toISOString();
  const startMs = Date.now();
  const env = resolveActiveEnvironment(params.envId);

  params.onChunk?.({
    kind: 'start',
    runId,
    collectionId: col.id,
    collectionName: col.name,
    folderId: folder?.id ?? params.folderId ?? null,
    folderName: folder?.name ?? null,
    total: runTargets.length,
  });

  const items: CollectionRunItemResult[] = [];
  let passedCount = 0;
  let failedCount = 0;

  for (let i = 0; i < runTargets.length; i++) {
    if (params.isCancelled?.()) break;
    let remainingTimeoutMs: number | undefined;
    if (typeof params.maxDurationMs === 'number') {
      const elapsed = Date.now() - startMs;
      const remaining = params.maxDurationMs - elapsed;
      if (remaining < 500) break;
      remainingTimeoutMs = remaining;
    }
    const target = runTargets[i]!;
    const ep = target.endpoint;
    const execRes = await executeHttpRequest({
      endpoint: ep,
      environment: env,
      secrets: secretResolver,
      cookieJar: cookies,
      resolveEndpointById: (id) => findEndpointById(id)?.endpoint ?? null,
      timeoutMs: remainingTimeoutMs,
      allowLongTimeout: params.allowLongTimeout,
      blockCloudMetadata: params.blockCloudMetadata ?? false,
      onNonSecretExtracted: upsertNonSecretEnvVar,
    });
    if (execRes.updatedCookieJar) {
      cookies = execRes.updatedCookieJar;
    }
    pushHistory(execRes.historyEntry);

    const safeAssertions = redactAssertions(execRes.response.assertions, execRes.secretValues);
    const failedAssertions = safeAssertions.filter((a) => !a.passed);
    const schemaValid = execRes.response.schemaValidation?.checked
      ? execRes.response.schemaValidation.valid
      : undefined;
    const safeViolations = execRes.response.schemaValidation?.violations
      ? redactSchemaViolations(execRes.response.schemaValidation.violations, execRes.secretValues)
      : undefined;
    const itemPassed =
      !execRes.response.error &&
      execRes.response.ok &&
      failedAssertions.length === 0 &&
      schemaValid !== false;

    if (itemPassed) passedCount += 1;
    else failedCount += 1;

    const item: CollectionRunItemResult = {
      index: i + 1,
      total: runTargets.length,
      endpointId: ep.id,
      endpointName: target.caseName ? `${ep.name} · ${target.caseName}` : ep.name,
      ...(target.caseId ? { caseId: target.caseId } : {}),
      ...(target.caseName ? { caseName: target.caseName } : {}),
      method: ep.method,
      url: redactUrl(execRes.response.resolvedUrl || ep.url, execRes.secretValues),
      status: execRes.response.status,
      ok: execRes.response.ok,
      passed: itemPassed,
      durationMs: execRes.response.durationMs,
      sizeBytes: execRes.response.sizeBytes,
      error: execRes.response.error
        ? redactSecretsInString(execRes.response.error, execRes.secretValues)
        : undefined,
      assertionsPassed: safeAssertions.length - failedAssertions.length,
      assertionsTotal: safeAssertions.length,
      failedAssertions,
      schemaValid,
      schemaViolations: safeViolations,
    };
    items.push(item);
    params.onChunk?.({ kind: 'item', runId, item });

    if (!itemPassed && params.stopOnError) {
      break;
    }
  }

  const summary: CollectionRunSummary = {
    runId,
    collectionId: col.id,
    collectionName: col.name,
    folderId: folder?.id ?? params.folderId ?? null,
    folderName: folder?.name ?? null,
    startedAt,
    finishedAt: new Date().toISOString(),
    durationMs: Math.max(0, Date.now() - startMs),
    total: runTargets.length,
    passed: passedCount,
    failed: failedCount,
    items,
  };

  params.onChunk?.({ kind: 'summary', runId, summary });
  return summary;
}

/* ── Stream Management (Credit-Window Backpressure) ── */

interface ActiveStreamState {
  streamId: string;
  cancelled: boolean;
  sentBytes: number;
  ackedBytes: number;
  queue: CollectionRunStreamChunk[];
  pendingEnd: { hasEnd: boolean; result?: unknown };
}

const activeStreams = new Map<string, ActiveStreamState>();

function drainStream(state: ActiveStreamState): void {
  if (state.cancelled) return;
  while (state.queue.length > 0 && state.sentBytes - state.ackedBytes < STREAM_WINDOW_BYTES) {
    const chunk = state.queue.shift()!;
    const bytes = Math.max(1, Buffer.byteLength(JSON.stringify(chunk), 'utf8'));
    state.sentBytes += bytes;
    process.send?.({ kind: 'stream.chunk', streamId: state.streamId, data: chunk });
  }
  if (state.queue.length === 0 && state.pendingEnd.hasEnd) {
    activeStreams.delete(state.streamId);
    process.send?.({
      kind: 'stream.end',
      streamId: state.streamId,
      result: state.pendingEnd.result ?? null,
    });
  }
}

function enqueueStreamChunk(state: ActiveStreamState, chunk: CollectionRunStreamChunk): void {
  if (state.cancelled) return;
  state.queue.push(chunk);
  drainStream(state);
}

async function handleStreamOpen(streamId: string, method: string, rawParams: unknown): Promise<void> {
  if (method !== 'stream.runCollection') {
    process.send?.({
      kind: 'stream.error',
      streamId,
      error: { code: 'UNKNOWN_STREAM', message: `Unknown stream method: ${method}` },
    });
    return;
  }

  const input = (rawParams && typeof rawParams === 'object' ? rawParams : {}) as Record<string, unknown>;
  const state: ActiveStreamState = {
    streamId,
    cancelled: false,
    sentBytes: 0,
    ackedBytes: 0,
    queue: [],
    pendingEnd: { hasEnd: false },
  };
  activeStreams.set(streamId, state);
  process.send?.({ kind: 'stream.opened', streamId });

  try {
    const endpointIds = Array.isArray(input.endpointIds)
      ? input.endpointIds.filter((x): x is string => typeof x === 'string' && x.trim().length > 0)
      : undefined;
    const summary = await executeCollectionRun({
      collectionId: typeof input.collectionId === 'string' ? input.collectionId : undefined,
      folderId: typeof input.folderId === 'string' ? input.folderId : undefined,
      endpointIds: endpointIds && endpointIds.length > 0 ? endpointIds : undefined,
      envId: typeof input.envId === 'string' ? input.envId : undefined,
      stopOnError: Boolean(input.stopOnError),
      blockCloudMetadata: false,
      onChunk: (chunk) => enqueueStreamChunk(state, chunk),
      isCancelled: () => state.cancelled,
    });

    if (state.cancelled) return;
    state.pendingEnd = { hasEnd: true, result: summary };
    drainStream(state);
    bridge.emitEvent('state.updated', { reason: 'collection.run', runId: summary.runId });
  } catch (err) {
    activeStreams.delete(streamId);
    process.send?.({
      kind: 'stream.error',
      streamId,
      error: {
        code: 'COLLECTION_RUN_FAILED',
        message: err instanceof Error ? err.message : String(err),
      },
    });
  }
}

/* ── RPC Dispatcher ── */

async function handleRpc(method: string, rawParams: unknown): Promise<unknown> {
  const input = (rawParams && typeof rawParams === 'object' ? rawParams : {}) as Record<string, unknown>;

  switch (method) {
    case 'ping':
      return {
        ok: true,
        pluginId: PLUGIN_ID,
        collectionCount: collections.length,
        environmentCount: environments.length,
        mock: mockServer.getState(),
      };

    case 'state.get':
      return await buildSafeSnapshot();

    case 'state.syncChunk': {
      const syncId = typeof input.syncId === 'string' ? input.syncId.trim() : '';
      const index = typeof input.index === 'number' && Number.isInteger(input.index) ? input.index : -1;
      const total = typeof input.total === 'number' && Number.isInteger(input.total) ? input.total : 0;
      const data = typeof input.data === 'string' ? input.data : '';
      if (!syncId || total < 1 || total > 500 || index < 0 || index >= total) {
        throw new Error('Invalid state.syncChunk payload.');
      }
      const now = Date.now();
      prunePendingSyncBuffers(now);
      let buf = pendingSyncBuffers.get(syncId);
      if (!buf) {
        if (pendingSyncBuffers.size >= MAX_PENDING_SYNC_BUFFERS) {
          const oldest = pendingSyncBuffers.keys().next().value;
          if (oldest !== undefined) pendingSyncBuffers.delete(oldest);
        }
        buf = { total, chunks: new Array(total), received: 0, totalBytes: 0, updatedAt: now };
        pendingSyncBuffers.set(syncId, buf);
      } else if (buf.total !== total) {
        throw new Error('Mismatched chunk total for state.syncChunk.');
      }
      const prevLen = buf.chunks[index]?.length ?? 0;
      const nextBytes = buf.totalBytes - prevLen + data.length;
      if (nextBytes > MAX_PENDING_SYNC_BYTES) {
        pendingSyncBuffers.delete(syncId);
        throw new Error('Chunked state.sync payload exceeds safety limit.');
      }
      if (buf.chunks[index] === undefined) {
        buf.received += 1;
      }
      buf.chunks[index] = data;
      buf.totalBytes = nextBytes;
      buf.updatedAt = now;
      return { ok: true, received: buf.received, total: buf.total };
    }

    case 'state.sync': {
      const syncId = typeof input.syncId === 'string' ? input.syncId.trim() : '';
      if (syncId) {
        const buf = pendingSyncBuffers.get(syncId);
        pendingSyncBuffers.delete(syncId);
        if (!buf || buf.received !== buf.total || buf.chunks.some((c) => typeof c !== 'string')) {
          throw new Error('Incomplete chunked state.sync buffer.');
        }
        const parsedCols = JSON.parse(buf.chunks.join('')) as unknown;
        if (!Array.isArray(parsedCols)) {
          throw new Error('Chunked state.sync collections payload must be an array.');
        }
        collections = parsedCols as ApiCollection[];
      } else if (Array.isArray(input.collections)) {
        collections = input.collections as ApiCollection[];
      }
      if (Array.isArray(input.environments)) {
        environments = (input.environments as ApiEnvironment[]).map((env) => ({
          ...env,
          variables: (env.variables ?? []).map((v) => ({
            ...v,
            value: v.secret ? '' : v.value,
          })),
        }));
      }
      if (typeof input.activeEnvId === 'string' || input.activeEnvId === null) {
        activeEnvId = input.activeEnvId;
      }
      if (Array.isArray(input.history)) {
        history = (input.history as HistoryEntry[]).slice(0, MAX_HISTORY_ENTRIES);
      }
      if (Array.isArray(input.cookies)) {
        cookies = sanitizeCookieJarEntries(input.cookies);
      }
      if (input.apifox && typeof input.apifox === 'object') {
        const cfg = input.apifox as Partial<ApifoxConfig>;
        apifoxConfig = {
          baseUrl: cfg.baseUrl || apifoxConfig.baseUrl || 'https://api.apifox.com',
          projectId: cfg.projectId ?? apifoxConfig.projectId,
          branchId: cfg.branchId,
          folderId: cfg.folderId,
          locale: cfg.locale || 'zh-CN',
          hasToken: apifoxConfig.hasToken,
          lastSyncedAt: cfg.lastSyncedAt ?? apifoxConfig.lastSyncedAt,
        };
      }
      if (mockServer.getState().running) {
        mockServer.updateRoutes(collections);
      }
      return await buildSafeSnapshot();
    }

    case 'secrets.setEndpointAuth': {
      const endpointId = String(input.endpointId ?? '').trim();
      const value = String(input.value ?? '');
      if (!endpointId) throw new Error('endpointId is required.');
      const credKey = endpointAuthCredentialKey(PROJECT_ID, endpointId);
      if (value) {
        await bridge.hostCall('credentials', 'set', { key: credKey, value });
      } else {
        await bridge.hostCall('credentials', 'delete', { key: credKey });
      }
      return { ok: true, hasStoredSecret: Boolean(value) };
    }

    case 'env.setSecret': {
      const envId = String(input.envId ?? '').trim();
      const key = String(input.key ?? '').trim();
      const value = String(input.value ?? '');
      if (!envId || !key) {
        throw new Error('envId and key are required.');
      }
      if (value.trim()) {
        await secretResolver.setEnvSecret(envId, key, value);
      } else {
        await bridge.hostCall('credentials', 'delete', {
          key: envSecretCredentialKey(PROJECT_ID, envId, key),
        });
      }
      return await buildSafeSnapshot();
    }

    case 'env.deleteSecret': {
      const envId = String(input.envId ?? '').trim();
      const key = String(input.key ?? '').trim();
      if (!envId || !key) throw new Error('envId and key are required.');
      await bridge.hostCall('credentials', 'delete', {
        key: envSecretCredentialKey(PROJECT_ID, envId, key),
      });
      return await buildSafeSnapshot();
    }

    case 'apifox.setConfig': {
      const projectId = String(input.projectId ?? '').trim();
      const baseUrl = String(input.baseUrl ?? 'https://api.apifox.com').trim() || 'https://api.apifox.com';
      const branchId = typeof input.branchId === 'string' && input.branchId.trim() ? input.branchId.trim() : undefined;
      const folderId = typeof input.folderId === 'string' && input.folderId.trim() ? input.folderId.trim() : undefined;
      const locale = typeof input.locale === 'string' && input.locale.trim() ? input.locale.trim() : 'zh-CN';
      apifoxConfig = { ...apifoxConfig, baseUrl, projectId, branchId, folderId, locale };

      if (typeof input.token === 'string') {
        const trimmed = input.token.trim();
        if (trimmed) {
          await bridge.hostCall('credentials', 'set', {
            key: apifoxTokenCredentialKey(PROJECT_ID),
            value: trimmed,
          });
        } else {
          await bridge.hostCall('credentials', 'delete', {
            key: apifoxTokenCredentialKey(PROJECT_ID),
          });
        }
      }
      return await buildSafeSnapshot();
    }

    case 'apifox.sync': {
      const token = await bridge.hostCall<string | null>('credentials', 'get', {
        key: apifoxTokenCredentialKey(PROJECT_ID),
      });
      if (typeof token !== 'string' || !token.trim()) {
        throw new Error('Please configure your Apifox Access Token in Settings first.');
      }
      const syncResult = await syncApifoxProject({
        config: apifoxConfig,
        token,
        existingCollections: collections,
      });
      collections = syncResult.collections;
      apifoxConfig = { ...apifoxConfig, lastSyncedAt: syncResult.syncedAt, hasToken: true };
      if (mockServer.getState().running) {
        mockServer.updateRoutes(collections);
      }
      const snapshot = await buildSafeSnapshot();
      bridge.emitEvent('state.updated', { reason: 'apifox.sync', collectionId: syncResult.collectionId });
      return {
        ...syncResult,
        snapshot,
      };
    }

    case 'import.previewParse': {
      const content = String(input.content ?? '');
      const origin = typeof input.origin === 'string' && input.origin.trim() ? input.origin.trim() : 'import';
      const parsed = autoImportSpec(content, origin);
      if (parsed.kind === 'curl') {
        throw new Error('Diff preview is only available for OpenAPI, Swagger, or Postman collections.');
      }
      const diff = computeCollectionMergeDiff(collections, parsed.collection);
      return {
        kind: parsed.kind,
        content,
        origin,
        diff,
      };
    }

    case 'import.previewUrl': {
      const rawUrl = String(input.url ?? '').trim();
      if (!rawUrl) {
        throw new Error('Remote spec URL is required.');
      }
      const fetched = await fetchRemoteSpecSafely({
        url: rawUrl,
        blockCloudMetadata: true,
      });
      const safeFinalUrl = redactUrl(fetched.finalUrl);
      const origin = `url:${safeFinalUrl}`;
      const parsed = autoImportSpec(fetched.text, origin);
      if (parsed.kind === 'curl') {
        throw new Error('Remote URL did not return an OpenAPI, Swagger, or Postman specification.');
      }
      const diff = computeCollectionMergeDiff(collections, parsed.collection);
      return {
        kind: parsed.kind,
        finalUrl: safeFinalUrl,
        content: fetched.text,
        origin,
        diff,
      };
    }

    case 'import.parse': {
      const content = String(input.content ?? '');
      const origin = typeof input.origin === 'string' && input.origin.trim() ? input.origin.trim() : 'import';
      const parsed = autoImportSpec(content, origin);
      if (parsed.kind === 'curl') {
        return parsed;
      }
      const selectedKeys = Array.isArray(input.selectedKeys)
        ? input.selectedKeys.filter((k): k is string => typeof k === 'string' && k.length > 0)
        : null;
      const collectionToMerge = selectedKeys
        ? filterIncomingCollectionByKeys(parsed.collection, new Set(selectedKeys))
        : parsed.collection;
      if (selectedKeys && collectionToMerge.endpoints.length === 0) {
        throw new Error('No endpoints selected to import.');
      }
      const merged = mergeImportedCollection(
        collections,
        collectionToMerge,
        selectedKeys ? { preserveUnmatched: true } : undefined,
      );
      collections = merged.collections;
      if (mockServer.getState().running) {
        mockServer.updateRoutes(collections);
      }
      const snapshot = await buildSafeSnapshot();
      return {
        kind: parsed.kind,
        collectionId: merged.collectionId,
        collectionName: parsed.collection.name,
        added: merged.added,
        updated: merged.updated,
        snapshot,
      };
    }

    case 'import.fetchUrl': {
      const rawUrl = String(input.url ?? '').trim();
      if (!rawUrl) {
        throw new Error('Remote spec URL is required.');
      }
      const fetched = await fetchRemoteSpecSafely({
        url: rawUrl,
        blockCloudMetadata: true,
      });
      const safeFinalUrl = redactUrl(fetched.finalUrl);
      const parsed = autoImportSpec(fetched.text, `url:${safeFinalUrl}`);
      if (parsed.kind === 'curl') {
        throw new Error('Remote URL did not return an OpenAPI, Swagger, or Postman specification.');
      }
      const merged = mergeImportedCollection(collections, parsed.collection);
      collections = merged.collections;
      if (mockServer.getState().running) {
        mockServer.updateRoutes(collections);
      }
      const snapshot = await buildSafeSnapshot();
      bridge.emitEvent('state.updated', { reason: 'import.fetchUrl', collectionId: merged.collectionId });
      return {
        kind: parsed.kind,
        collectionId: merged.collectionId,
        collectionName: parsed.collection.name,
        added: merged.added,
        updated: merged.updated,
        finalUrl: safeFinalUrl,
        snapshot,
      };
    }

    case 'hub.importOfficialSpec': {
      const templateId = String(input.templateId ?? '').trim();
      const forceRefresh = input.forceRefresh === true;
      const tpl = findHubTemplateById(templateId);
      if (!tpl) {
        throw new Error(`Unknown API Hub template: ${templateId || '(empty)'}.`);
      }
      if (!tpl.officialSpecUrl) {
        throw new Error(`Template "${tpl.name}" does not have an official remote OpenAPI URL.`);
      }

      let cached = false;
      let specText: string;
      let safeFinalUrl: string;
      let sizeBytes: number;

      const cacheHit = !forceRefresh ? officialHubSpecCache.get(tpl.id) : null;
      if (cacheHit) {
        cached = true;
        specText = cacheHit.text;
        safeFinalUrl = cacheHit.finalUrl;
        sizeBytes = cacheHit.sizeBytes;
      } else {
        const fetched = await fetchRemoteSpecSafely({
          url: tpl.officialSpecUrl,
          blockCloudMetadata: true,
          maxBytes: MAX_OFFICIAL_HUB_SPEC_BYTES,
          timeoutMs: MAX_OFFICIAL_HUB_SPEC_TIMEOUT_MS,
        });
        specText = fetched.text;
        safeFinalUrl = redactUrl(fetched.finalUrl);
        sizeBytes = fetched.sizeBytes;
      }

      const parsed = autoImportSpec(specText, `api-hub-official:${tpl.id}`);
      if (parsed.kind === 'curl') {
        throw new Error('Official Hub spec URL did not return an OpenAPI, Swagger, or Postman specification.');
      }
      if (!cached) {
        officialHubSpecCache.set(tpl.id, {
          text: specText,
          finalUrl: safeFinalUrl,
          sizeBytes,
        });
      }
      const merged = mergeImportedCollection(collections, parsed.collection);
      collections = merged.collections;
      if (mockServer.getState().running) {
        mockServer.updateRoutes(collections);
      }
      const snapshot = await buildSafeSnapshot();
      bridge.emitEvent('state.updated', {
        reason: 'hub.importOfficialSpec',
        templateId: tpl.id,
        collectionId: merged.collectionId,
      });
      return {
        kind: parsed.kind,
        templateId: tpl.id,
        collectionId: merged.collectionId,
        collectionName: parsed.collection.name,
        added: merged.added,
        updated: merged.updated,
        endpointCount: parsed.collection.endpoints.length,
        folderCount: parsed.collection.folders.length,
        finalUrl: safeFinalUrl,
        sizeBytes,
        cached,
        snapshot,
      };
    }

    case 'workspace.scan': {
      const scanResult = await runWorkspaceScan();
      const snapshot = await buildSafeSnapshot();
      bridge.emitEvent('state.updated', { reason: 'workspace.scan' });
      return {
        ...scanResult,
        snapshot,
      };
    }

    case 'cookies.upsert': {
      const domain = normalizeCookieDomain(String(input.domain ?? ''));
      const name = String(input.name ?? '').trim();
      const value = String(input.value ?? '');
      const path = normalizeCookiePath(typeof input.path === 'string' ? input.path : '/');
      if (!domain || !name) {
        throw new Error('domain and name are required.');
      }
      const entry: CookieJarEntry = {
        id: typeof input.id === 'string' && input.id.trim() ? input.id.trim() : `ck:${domain}:${path}:${name}`,
        domain,
        hostOnly: input.hostOnly === true,
        path,
        name,
        value,
        ...(typeof input.expires === 'string' && input.expires.trim() ? { expires: input.expires.trim() } : {}),
        ...(input.httpOnly === true ? { httpOnly: true } : {}),
        ...(input.secure === true ? { secure: true } : {}),
        ...(typeof input.sameSite === 'string' && input.sameSite.trim() ? { sameSite: input.sameSite.trim() } : {}),
        enabled: input.enabled !== false,
        updatedAt: new Date().toISOString(),
      };
      cookies = applySetCookiesToJar(cookies, [{ entry, deleted: false }]);
      return await buildSafeSnapshot();
    }

    case 'cookies.delete': {
      const id = String(input.id ?? '').trim();
      if (id) {
        cookies = cookies.filter((c) => c.id !== id);
      }
      return await buildSafeSnapshot();
    }

    case 'cookies.clear': {
      const domain = typeof input.domain === 'string' ? normalizeCookieDomain(input.domain) : '';
      cookies = domain ? cookies.filter((c) => normalizeCookieDomain(c.domain) !== domain) : [];
      return await buildSafeSnapshot();
    }

    case 'http.send': {
      const endpoint = input.endpoint as ApiEndpoint | undefined;
      if (!endpoint || typeof endpoint !== 'object') {
        throw new Error('endpoint object is required.');
      }
      const envId = typeof input.envId === 'string' ? input.envId : activeEnvId;
      const env = resolveActiveEnvironment(envId);
      const result = await executeHttpRequest({
        endpoint,
        environment: env,
        secrets: secretResolver,
        cookieJar: cookies,
        resolveEndpointById: (id) => findEndpointById(id)?.endpoint ?? null,
        timeoutMs: typeof input.timeoutMs === 'number' ? input.timeoutMs : undefined,
        blockCloudMetadata: Boolean(input.blockCloudMetadata),
        onNonSecretExtracted: upsertNonSecretEnvVar,
      });
      if (result.updatedCookieJar) {
        cookies = result.updatedCookieJar;
      }
      pushHistory(result.historyEntry);
      const snapshot = await buildSafeSnapshot();
      return {
        response: buildRedactedResponseForMcp(result.response, result.secretValues),
        historyEntry: result.historyEntry,
        extractedNonSecrets: result.extractedNonSecrets,
        extractedSecrets: result.extractedSecrets,
        snapshot,
      };
    }

    case 'graphql.introspect': {
      const endpoint = input.endpoint as ApiEndpoint | undefined;
      if (!endpoint || typeof endpoint !== 'object' || !String(endpoint.url ?? '').trim()) {
        throw new Error('endpoint object with a non-empty url is required.');
      }
      const envId = typeof input.envId === 'string' ? input.envId : activeEnvId;
      const env = resolveActiveEnvironment(envId);
      const introspectEndpoint: ApiEndpoint = {
        ...endpoint,
        method: 'POST',
        body: {
          mode: 'graphql',
          content: '',
          graphql: {
            query: GRAPHQL_INTROSPECTION_QUERY,
            operationName: 'IntrospectionQuery',
            variables: '',
          },
        },
        assertions: [],
        extractions: [],
      };
      const result = await executeHttpRequest({
        endpoint: introspectEndpoint,
        environment: env,
        secrets: secretResolver,
        timeoutMs:
          typeof input.timeoutMs === 'number' && Number.isFinite(input.timeoutMs)
            ? Math.min(Math.max(Math.round(input.timeoutMs), 1_000), 60_000)
            : 15_000,
        blockCloudMetadata: true,
      });
      const sourceUrl = redactUrl(result.response.resolvedUrl || endpoint.url, result.secretValues);
      if (result.response.error) {
        return {
          ok: false,
          error: redactSecretsInString(result.response.error, result.secretValues),
          status: result.response.status,
          sourceUrl,
        };
      }
      const parsed = parseGraphqlIntrospection(result.response.body);
      if (!parsed.ok) {
        const statusPrefix =
          (result.response.status ?? 0) >= 400
            ? `HTTP ${result.response.status} ${result.response.statusText}: `
            : '';
        return {
          ok: false,
          error: redactSecretsInString(`${statusPrefix}${parsed.error}`, result.secretValues),
          status: result.response.status,
          sourceUrl,
        };
      }
      return {
        ok: true,
        schema: parsed.schema,
        durationMs: result.response.durationMs,
        status: result.response.status,
        sourceUrl,
        fetchedAt: new Date().toISOString(),
      };
    }

    case 'mock.start': {
      const port = typeof input.port === 'number' ? input.port : 0;
      return await mockServer.start(collections, port);
    }

    case 'mock.stop': {
      return await mockServer.stop();
    }

    case 'mock.status':
    case 'mock.keepalive': {
      return mockServer.getState();
    }

    /* ── WebSocket Real-Time Debugger ── */

    case 'ws.getState':
    case 'ws.keepalive': {
      return wsClient.getState();
    }

    case 'ws.connect': {
      const url = typeof input.url === 'string' ? input.url : '';
      const headers = Array.isArray(input.headers)
        ? (input.headers as Array<{ id: string; key: string; value: string; enabled: boolean }>)
        : [];
      const protocols = Array.isArray(input.protocols)
        ? input.protocols.filter((p): p is string => typeof p === 'string')
        : [];
      const heartbeat =
        input.heartbeat && typeof input.heartbeat === 'object'
          ? (input.heartbeat as Partial<WsHeartbeatConfig>)
          : undefined;
      const reconnect =
        input.reconnect && typeof input.reconnect === 'object'
          ? (input.reconnect as Partial<WsReconnectConfig>)
          : undefined;
      const env = resolveActiveEnvironment(typeof input.envId === 'string' ? input.envId : undefined);
      return await wsClient.connect({
        url,
        headers,
        protocols,
        heartbeat,
        reconnect,
        environment: env,
        secrets: secretResolver,
        blockCloudMetadata: true,
      });
    }

    case 'ws.send': {
      const payload = typeof input.payload === 'string' ? input.payload : '';
      return wsClient.send(payload);
    }

    case 'ws.disconnect': {
      const code = typeof input.code === 'number' ? input.code : undefined;
      const reason = typeof input.reason === 'string' ? input.reason : undefined;
      return wsClient.disconnect(code, reason);
    }

    case 'ws.clear': {
      return wsClient.clear();
    }

    /* ── SSE Real-Time Stream Debugger ── */

    case 'sse.getState':
    case 'sse.keepalive': {
      return sseClient.getState();
    }

    case 'sse.connect': {
      const rawMethod = typeof input.method === 'string' ? input.method.toUpperCase() : 'GET';
      const method = (METHOD_SET.has(rawMethod) ? rawMethod : 'GET') as HttpMethod;
      const url = typeof input.url === 'string' ? input.url : '';
      const params = Array.isArray(input.params)
        ? (input.params as Array<{ id: string; key: string; value: string; enabled: boolean }>)
        : [];
      const headers = Array.isArray(input.headers)
        ? (input.headers as Array<{ id: string; key: string; value: string; enabled: boolean }>)
        : [];
      const auth = input.auth && typeof input.auth === 'object' ? (input.auth as ApiEndpoint['auth']) : undefined;
      const body = input.body && typeof input.body === 'object' ? (input.body as ApiEndpoint['body']) : undefined;
      const env = resolveActiveEnvironment(typeof input.envId === 'string' ? input.envId : undefined);
      return await sseClient.connect({
        method,
        url,
        params,
        headers,
        auth,
        body,
        environment: env,
        secrets: secretResolver,
        blockCloudMetadata: input.blockCloudMetadata !== false,
      });
    }

    case 'sse.stop': {
      return sseClient.stop();
    }

    case 'sse.clear': {
      return sseClient.clear();
    }

    /* ── Slash Commands ── */

    case 'commands.apiScan': {
      const res = await runWorkspaceScan();
      const totalEndpoints = collections.reduce((sum, c) => sum + c.endpoints.length, 0);
      const lines = [
        `Discovered spec files: ${res.discoveredFiles.length ? res.discoveredFiles.join(', ') : '(none)'}`,
        `Imported: +${res.added} new, ${res.updated} updated (${totalEndpoints} total endpoints across ${collections.length} collections)`,
      ];
      if (res.cliTools.length > 0) {
        lines.push(`External CLI configs: ${res.cliTools.map((t) => `${t.kind} (${t.configPath})`).join(', ')}`);
      }
      if (res.errors.length > 0) {
        lines.push(`Parse errors: ${res.errors.map((e) => `${e.file}: ${e.message}`).join('; ')}`);
      }
      return {
        message: `API Studio scan · ${res.discoveredFiles.length} specs · ${totalEndpoints} endpoints`,
        detail: lines.join('\n'),
      };
    }

    case 'commands.apiRun': {
      const rawArgs = typeof input.args === 'string' ? input.args.trim() : '';
      const summary = await executeCollectionRun({
        collectionId: rawArgs || undefined,
        blockCloudMetadata: true,
      });
      const detailLines = summary.items.map((item) => {
        const statusStr = item.status !== null ? `HTTP ${item.status}` : 'ERR';
        const assertStr =
          item.assertionsTotal > 0 ? ` · assertions ${item.assertionsPassed}/${item.assertionsTotal}` : '';
        const schemaStr =
          item.schemaValid === false
            ? ` · schema ${item.schemaViolations?.length ?? 0} issues`
            : item.schemaValid === true
              ? ' · schema OK'
              : '';
        return `[${item.passed ? 'PASS' : 'FAIL'}] ${item.method} ${item.url} · ${statusStr} · ${item.durationMs}ms${assertStr}${schemaStr}${item.error ? ` — ${item.error}` : ''}`;
      });
      return {
        message: `API Run (${summary.collectionName}) · ${summary.passed}/${summary.total} passed · ${summary.durationMs}ms`,
        detail: detailLines.join('\n') || '(no endpoints executed)',
      };
    }

    /* ── MCP Worker Tools ── */

    case 'tools.listEndpoints': {
      if (collections.length === 0) {
        await runWorkspaceScan();
      }
      const query = typeof input.query === 'string' ? input.query.trim().toLowerCase() : '';
      const collectionId = typeof input.collectionId === 'string' ? input.collectionId.trim() : '';
      const methodFilter = typeof input.method === 'string' ? input.method.trim().toUpperCase() : '';

      const list: Array<{
        collectionId: string;
        collectionName: string;
        endpointId: string;
        name: string;
        method: HttpMethod;
        url: string;
        description?: string;
        hasResponseSchema: boolean;
      }> = [];

      for (const col of collections) {
        if (collectionId && col.id !== collectionId && col.name !== collectionId) continue;
        for (const ep of col.endpoints) {
          if (methodFilter && ep.method !== methodFilter) continue;
          if (
            query &&
            !ep.name.toLowerCase().includes(query) &&
            !ep.url.toLowerCase().includes(query) &&
            !(ep.description ?? '').toLowerCase().includes(query)
          ) {
            continue;
          }
          list.push({
            collectionId: col.id,
            collectionName: col.name,
            endpointId: ep.id,
            name: ep.name,
            method: ep.method,
            url: redactUrl(ep.url),
            description: ep.description,
            hasResponseSchema: Boolean(ep.responseSchema),
          });
        }
      }

      return {
        total: list.length,
        collections: collections.map((c) => ({
          id: c.id,
          name: c.name,
          endpointCount: c.endpoints.length,
        })),
        endpoints: list.slice(0, 100),
      };
    }

    case 'tools.getEndpoint': {
      const endpointId = String(input.endpointId ?? '').trim();
      if (!endpointId) throw new Error('endpointId is required.');
      if (collections.length === 0) await runWorkspaceScan();
      const found = findEndpointById(endpointId);
      if (!found) throw new Error(`Endpoint "${endpointId}" not found.`);
      return {
        collectionId: found.collection.id,
        collectionName: found.collection.name,
        endpoint: redactEndpointForExternal(found.endpoint),
      };
    }

    case 'tools.sendRequest': {
      const endpointId = typeof input.endpointId === 'string' ? input.endpointId.trim() : '';
      let endpoint: ApiEndpoint;
      if (endpointId) {
        if (collections.length === 0) await runWorkspaceScan();
        const found = findEndpointById(endpointId);
        if (!found) throw new Error(`Endpoint "${endpointId}" not found.`);
        endpoint = { ...found.endpoint };
      } else {
        const rawUrl = typeof input.url === 'string' ? input.url.trim() : '';
        if (!rawUrl) throw new Error('Either endpointId or url is required.');
        const rawMethod = typeof input.method === 'string' ? input.method.toUpperCase() : 'GET';
        endpoint = createEmptyEndpoint({
          name: `MCP ${rawMethod} ${rawUrl}`,
          method: (METHOD_SET.has(rawMethod) ? rawMethod : 'GET') as HttpMethod,
          url: rawUrl,
        });
      }

      if (typeof input.method === 'string' && METHOD_SET.has(input.method.toUpperCase())) {
        endpoint = { ...endpoint, method: input.method.toUpperCase() as HttpMethod };
      }
      if (typeof input.url === 'string' && input.url.trim()) {
        endpoint = { ...endpoint, url: input.url.trim() };
      }
      if (input.headers && typeof input.headers === 'object' && !Array.isArray(input.headers)) {
        const extraHeaders = Object.entries(input.headers as Record<string, unknown>).map(([k, v]) => ({
          id: `mcp-h-${k}`,
          key: k,
          value: String(v ?? ''),
          enabled: true,
        }));
        endpoint = { ...endpoint, headers: [...endpoint.headers, ...extraHeaders] };
      }
      if (input.query && typeof input.query === 'object' && !Array.isArray(input.query)) {
        const extraParams = Object.entries(input.query as Record<string, unknown>).map(([k, v]) => ({
          id: `mcp-q-${k}`,
          key: k,
          value: String(v ?? ''),
          enabled: true,
        }));
        endpoint = { ...endpoint, params: [...endpoint.params, ...extraParams] };
      }
      if (typeof input.body === 'string') {
        endpoint = {
          ...endpoint,
          body: {
            mode: input.body.trim().startsWith('{') || input.body.trim().startsWith('[') ? 'json' : 'text',
            content: input.body,
          },
        };
      }

      const env = resolveActiveEnvironment(typeof input.envId === 'string' ? input.envId : undefined);
      const result = await executeHttpRequest({
        endpoint,
        environment: env,
        secrets: secretResolver,
        timeoutMs: typeof input.timeoutMs === 'number' ? input.timeoutMs : undefined,
        blockCloudMetadata: true,
        onNonSecretExtracted: upsertNonSecretEnvVar,
      });
      pushHistory(result.historyEntry);
      return buildRedactedResponseForMcp(result.response, result.secretValues);
    }

    case 'tools.runCollection': {
      const summary = await executeCollectionRun({
        collectionId: typeof input.collectionId === 'string' ? input.collectionId : undefined,
        folderId: typeof input.folderId === 'string' ? input.folderId : undefined,
        envId: typeof input.envId === 'string' ? input.envId : undefined,
        stopOnError: Boolean(input.stopOnError),
        blockCloudMetadata: true,
        maxDurationMs: 8_500,
      });
      return summary;
    }

    default:
      throw new Error(`Unknown worker method: ${method}`);
  }
}

/* ── IPC Message Loop ── */

process.on('message', async (msg: unknown) => {
  if (!msg || typeof msg !== 'object') return;
  const record = msg as Record<string, unknown>;

  if (record.kind === 'host-result' && typeof record.id === 'string') {
    bridge.handleHostResult({
      id: record.id,
      ok: Boolean(record.ok),
      result: record.result,
      error: record.error as { code?: string; message?: string } | undefined,
    });
    return;
  }

  if (record.kind === 'stream.open' && typeof record.streamId === 'string' && typeof record.method === 'string') {
    void handleStreamOpen(record.streamId, record.method, record.params);
    return;
  }

  if (record.kind === 'stream.ack' && typeof record.streamId === 'string') {
    const state = activeStreams.get(record.streamId);
    if (state) {
      state.ackedBytes += Number(record.bytes) || 0;
      drainStream(state);
    }
    return;
  }

  if (record.kind === 'stream.cancel' && typeof record.streamId === 'string') {
    const state = activeStreams.get(record.streamId);
    if (state) {
      state.cancelled = true;
      state.queue = [];
      activeStreams.delete(record.streamId);
    }
    return;
  }

  if (typeof record.id === 'string' && typeof record.method === 'string') {
    try {
      const result = await handleRpc(record.method, record.params);
      process.send?.({ id: record.id, ok: true, result });
    } catch (error) {
      process.send?.({
        id: record.id,
        ok: false,
        error: {
          code: 'WORKER_ERROR',
          message: error instanceof Error ? error.message : String(error),
        },
      });
    }
  }
});

process.on('beforeExit', () => {
  wsClient.dispose();
  sseClient.dispose();
  void mockServer.stop();
});
