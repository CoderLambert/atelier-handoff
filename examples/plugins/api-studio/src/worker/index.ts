/**
 * @file API Studio Tier 2 ExtensionHost Worker 入口。
 * @implementation 承担无 CORS HTTP 代理执行、AES-256-GCM 凭据存取、cURL/OpenAPI/Swagger/Postman 解析、工作区扫描、Apifox 开放 API 同步、流式 Collection Runner（stream.runCollection）、本地 127.0.0.1 Mock Server，以及 MCP 工具与斜杠命令调度。
 * @updated 2026-12-26T00:38:00-06:00
 */
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { expandRunTargetsWithCases } from '../shared/cases.js';
import {
  MAX_LOAD_TEST_DURATION_MS,
  clampLoadTestConfig,
  computeLatencyStats,
} from '../shared/load-test.js';
import {
  MAX_TEST_DATASET_BYTES,
  MAX_TEST_DATASET_ROWS,
  buildDatasetRowLabel,
  extractDatasetRowSecretKeys,
  extractDatasetRowSecretValues,
  mergeEnvWithDatasetRow,
} from '../shared/test-data.js';
import {
  buildSchemaRootDoc,
  generateTypeScriptFromSchema,
  findSchemaUsages,
  generateZodFromSchema,
  inferSchemaRootType,
  resolveSchemaDeep,
} from '../shared/data-models.js';
import {
  applySetCookiesToJar,
  normalizeCookieDomain,
  normalizeCookiePath,
  sanitizeCookieJarEntries,
} from '../shared/cookie-jar.js';
import { GRAPHQL_INTROSPECTION_QUERY, parseGraphqlIntrospection } from '../shared/graphql.js';
import {
  autoImportSpec,
  computeCollectionMergeDiff,
  filterIncomingCollectionByKeys,
  mergeImportedCollection,
} from '../shared/importers.js';
import {
  redactAssertions,
  redactEndpointForExternal,
  redactSchemaViolations,
  redactSecretsInString,
  redactUrl,
} from '../shared/redaction.js';
import {
  HTTP_METHODS,
  MAX_HISTORY_ENTRIES,
  PLUGIN_ID,
  createEmptyEndpoint,
  type ApiCollection,
  type ApiDataModel,
  type ApiEndpoint,
  type ApiFolder,
  type ApiEnvironment,
  type ApifoxConfig,
  type CollectionRunItemResult,
  type CollectionRunStreamChunk,
  type CollectionRunSummary,
  type TestDatasetRow,
  type CookieJarEntry,
  type HistoryEntry,
  type HttpMethod,
  type OAuth2AuthConfig,
  type AuthConfig,
  type SharedRequestDefaults,
  type WorkspaceCliTool,
  type CollectionIndexPayload,
  type CollectionSummary,
  type WorkspaceBootstrapPayload,
  type WorkspaceSnapshot,
  type WsHeartbeatConfig,
  type WsReconnectConfig,
} from '../shared/types.js';
import { resolveTemplateString } from '../shared/template.js';
import { syncApifoxProject } from './apifox-sync.js';
import {
  apifoxTokenCredentialKey,
  createHostBridge,
  envSecretCredentialKey,
  oauth2TokenCredentialKey,
  scopedAuthSecretCredentialKey,
  type AuthScopeKind,
} from './host-bridge.js';
import { createPkceSessionManager, fetchOAuth2Token } from './oauth2-service.js';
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
import { openApiStudioDb, toEndpointIndexItem, type ApiStudioDb } from './storage/sqlite-store.js';

const PROJECT_ID = process.env.ATELIER_PROJECT_ID || 'global';
const STREAM_WINDOW_BYTES = 262_144;
const METHOD_SET = new Set<string>(HTTP_METHODS);

const bridge = createHostBridge();
const pkceSessions = createPkceSessionManager();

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

let activeCollectionId: string | null = null;
const PLUGIN_DATA_DIR = (process.env.ATELIER_PLUGIN_DATA_DIR || '').trim();
let studioDb: ApiStudioDb | null = null;

function hydrateMemoryFromDb(db: ApiStudioDb): void {
  collections = db.loadAllFullCollections();
  environments = db.listEnvironments();
  activeEnvId = db.getMeta<string>('activeEnvironmentId');
  activeCollectionId = db.getMeta<string>('activeCollectionId');
  const savedCookies = db.getMeta<CookieJarEntry[]>('cookieJar');
  if (Array.isArray(savedCookies)) {
    cookies = sanitizeCookieJarEntries(savedCookies);
  }
  const savedApifox = db.getMeta<ApifoxConfig>('apifoxConfig');
  if (savedApifox && typeof savedApifox === 'object') {
    apifoxConfig = { ...apifoxConfig, ...savedApifox };
  }
  history = db.listHistory(MAX_HISTORY_ENTRIES);
  if (!activeCollectionId || !collections.some((c) => c.id === activeCollectionId)) {
    activeCollectionId = collections[0]?.id ?? null;
  }
}

if (PLUGIN_DATA_DIR) {
  try {
    studioDb = openApiStudioDb(join(PLUGIN_DATA_DIR, 'studio.db'));
    hydrateMemoryFromDb(studioDb);
  } catch {
    studioDb = null;
  }
}

function buildCollectionSummaryFromMemory(col: ApiCollection): CollectionSummary {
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

function getCollectionIndexPayload(collectionId: string): CollectionIndexPayload | null {
  if (studioDb) {
    return studioDb.getCollectionIndex(collectionId);
  }
  const col = collections.find((c) => c.id === collectionId);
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

function persistMergedCollection(collectionId: string): void {
  if (!studioDb) return;
  const col = collections.find((c) => c.id === collectionId);
  if (col) {
    studioDb.upsertCollection(col);
  }
}

function listAllCollectionSummaries(): CollectionSummary[] {
  if (studioDb) {
    return studioDb.listCollectionSummaries();
  }
  return collections.map(buildCollectionSummaryFromMemory);
}

async function buildBootstrapPayload(
  requestedCollectionId?: string | null,
): Promise<WorkspaceBootstrapPayload> {
  const summaries = listAllCollectionSummaries();
  const preferredId = requestedCollectionId ?? activeCollectionId;
  const resolvedActiveId =
    preferredId && summaries.some((c) => c.id === preferredId)
      ? preferredId
      : (summaries[0]?.id ?? null);
  activeCollectionId = resolvedActiveId;
  const credKeys = await listCredentialKeys();
  const safeEnvs = environments.map((env) => ({
    ...env,
    variables: env.variables.map((v) =>
      v.secret
        ? {
            ...v,
            value: '',
            hasSecret: credKeys.has(envSecretCredentialKey(PROJECT_ID, env.id, v.key)),
          }
        : v,
    ),
  }));
  const safeApifox: ApifoxConfig = {
    ...apifoxConfig,
    hasToken: credKeys.has(apifoxTokenCredentialKey(PROJECT_ID)),
  };
  return {
    storageMode: studioDb ? 'sqlite' : 'memory',
    migratedFromKv: studioDb ? studioDb.hasMigratedFromKv() : false,
    collections: summaries,
    activeCollectionId: resolvedActiveId,
    activeCollectionIndex: resolvedActiveId ? getCollectionIndexPayload(resolvedActiveId) : null,
    environments: safeEnvs,
    activeEnvironmentId: activeEnvId,
    cookieJar: cookies,
    apifoxConfig: safeApifox,
    history,
    mock: mockServer.getState(),
  };
}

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
      studioDb?.replaceEnvironments(environments);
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
  async getScopedAuthSecret(scopeKind: AuthScopeKind, scopeId: string): Promise<string | null> {
    try {
      const val = await bridge.hostCall<string | null>('credentials', 'get', {
        key: scopedAuthSecretCredentialKey(PROJECT_ID, scopeKind, scopeId),
      });
      return typeof val === 'string' ? val : null;
    } catch {
      return null;
    }
  },
  async getOAuth2Token(
    scopeKind: AuthScopeKind,
    scopeId: string,
    tokenKind: 'access' | 'refresh',
  ): Promise<string | null> {
    try {
      const val = await bridge.hostCall<string | null>('credentials', 'get', {
        key: oauth2TokenCredentialKey(PROJECT_ID, scopeKind, scopeId, tokenKind),
      });
      return typeof val === 'string' && val.length > 0 ? val : null;
    } catch {
      return null;
    }
  },
  async setOAuth2Tokens(
    scopeKind: AuthScopeKind,
    scopeId: string,
    tokens: { accessToken: string; refreshToken?: string; expiresAt?: string },
  ): Promise<void> {
    await bridge.hostCall('credentials', 'set', {
      key: oauth2TokenCredentialKey(PROJECT_ID, scopeKind, scopeId, 'access'),
      value: tokens.accessToken,
    });
    if (tokens.refreshToken) {
      await bridge.hostCall('credentials', 'set', {
        key: oauth2TokenCredentialKey(PROJECT_ID, scopeKind, scopeId, 'refresh'),
        value: tokens.refreshToken,
      });
    }
    updateScopeOAuth2Meta(scopeKind, scopeId, {
      hasAccessToken: true,
      ...(tokens.refreshToken ? { hasRefreshToken: true } : {}),
      ...(tokens.expiresAt ? { expiresAt: tokens.expiresAt } : {}),
    });
  },
};

function updateScopeOAuth2Meta(
  scopeKind: AuthScopeKind,
  scopeId: string,
  meta: { hasAccessToken: boolean; hasRefreshToken?: boolean; expiresAt?: string },
): void {
  const now = new Date().toISOString();
  if (scopeKind === 'collection') {
    const col = collections.find((c) => c.id === scopeId);
    if (col?.defaults?.auth?.type === 'oauth2') {
      col.defaults = {
        ...col.defaults,
        auth: {
          ...col.defaults.auth,
          hasAccessToken: meta.hasAccessToken,
          ...(meta.hasRefreshToken !== undefined ? { hasRefreshToken: meta.hasRefreshToken } : {}),
          expiresAt: meta.expiresAt,
        },
      };
      col.updatedAt = now;
      studioDb?.updateCollectionMeta(col.id, { defaults: col.defaults, updatedAt: now });
    }
  } else if (scopeKind === 'folder') {
    for (const col of collections) {
      const folder = col.folders.find((f) => f.id === scopeId);
      if (folder?.defaults?.auth?.type === 'oauth2') {
        folder.defaults = {
          ...folder.defaults,
          auth: {
            ...folder.defaults.auth,
            hasAccessToken: meta.hasAccessToken,
            ...(meta.hasRefreshToken !== undefined
              ? { hasRefreshToken: meta.hasRefreshToken }
              : {}),
            expiresAt: meta.expiresAt,
          },
        };
        col.updatedAt = now;
        studioDb?.replaceCollectionFolders(col.id, col.folders);
        break;
      }
    }
  } else {
    const found = findEndpointById(scopeId);
    if (found?.endpoint.auth.type === 'oauth2') {
      found.endpoint.auth = {
        ...found.endpoint.auth,
        hasAccessToken: meta.hasAccessToken,
        ...(meta.hasRefreshToken !== undefined ? { hasRefreshToken: meta.hasRefreshToken } : {}),
        expiresAt: meta.expiresAt,
      };
      found.endpoint.updatedAt = now;
      studioDb?.upsertEndpoint(found.collection.id, found.endpoint);
    }
  }
}

function isTemplateExpr(value: string): boolean {
  return /\{\{[^}]+\}\}/u.test(value);
}

async function sanitizeScopeDefaultsForPersistence(
  scopeKind: AuthScopeKind,
  scopeId: string,
  defaults: SharedRequestDefaults | undefined,
): Promise<SharedRequestDefaults | undefined> {
  if (!defaults?.auth) return defaults;
  const auth = defaults.auth;
  let secretValue = '';
  let safeAuth: AuthConfig = auth;
  if (auth.type === 'bearer' && auth.token?.trim() && !isTemplateExpr(auth.token.trim())) {
    secretValue = auth.token.trim();
    safeAuth = { ...auth, token: '', hasStoredSecret: true };
  } else if (
    auth.type === 'basic' &&
    auth.password?.trim() &&
    !isTemplateExpr(auth.password.trim())
  ) {
    secretValue = auth.password.trim();
    safeAuth = { ...auth, password: '', hasStoredSecret: true };
  } else if (auth.type === 'apikey' && auth.value?.trim() && !isTemplateExpr(auth.value.trim())) {
    secretValue = auth.value.trim();
    safeAuth = { ...auth, value: '', hasStoredSecret: true };
  } else if (
    auth.type === 'oauth2' &&
    auth.clientSecret?.trim() &&
    !isTemplateExpr(auth.clientSecret.trim())
  ) {
    secretValue = auth.clientSecret.trim();
    safeAuth = { ...auth, clientSecret: '', hasStoredSecret: true };
  }
  if (secretValue) {
    await bridge.hostCall('credentials', 'set', {
      key: scopedAuthSecretCredentialKey(PROJECT_ID, scopeKind, scopeId),
      value: secretValue,
    });
  }
  return { ...defaults, auth: safeAuth };
}

async function buildEnvTemplateResolver(envId?: string | null): Promise<(raw: string) => string> {
  const env = resolveActiveEnvironment(envId ?? activeEnvId);
  const vars: Record<string, string> = {};
  if (env) {
    if (env.baseUrl) vars.baseUrl = env.baseUrl;
    for (const v of env.variables) {
      if (!v.enabled || !v.key.trim()) continue;
      if (v.secret) {
        const val = await secretResolver.getEnvSecret(env.id, v.key.trim());
        if (typeof val === 'string') vars[v.key.trim()] = val;
      } else {
        vars[v.key.trim()] = v.value;
      }
    }
  }
  return (raw: string) => resolveTemplateString(raw, { variables: vars });
}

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
  studioDb?.replaceEnvironments(environments);
}

function pushHistory(entry: HistoryEntry): void {
  history.unshift(entry);
  if (history.length > MAX_HISTORY_ENTRIES) {
    history = history.slice(0, MAX_HISTORY_ENTRIES);
  }
  studioDb?.appendHistory(entry);
}

async function buildSafeSnapshot(options?: {
  omitCollections?: boolean;
}): Promise<Omit<WorkspaceSnapshot, 'collections'> & { collections?: ApiCollection[] }> {
  const keySet = await listCredentialKeys();
  const safeEnvs = environments.map((env) => ({
    ...env,
    variables: env.variables.map((v) => ({
      ...v,
      value: v.secret ? '' : v.value,
      hasSecret: v.secret
        ? keySet.has(envSecretCredentialKey(PROJECT_ID, env.id, v.key))
        : undefined,
    })),
  }));
  const hasApifoxToken = keySet.has(apifoxTokenCredentialKey(PROJECT_ID));
  apifoxConfig = { ...apifoxConfig, hasToken: hasApifoxToken };

  return {
    ...(options?.omitCollections ? {} : { collections }),
    environments: safeEnvs,
    activeEnvId,
    history,
    cookies,
    apifox: apifoxConfig,
    mock: mockServer.getState(),
    cliTools,
  };
}

function findEndpointById(
  endpointId: string,
): { collection: ApiCollection; endpoint: ApiEndpoint } | null {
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
    const merged = mergeImportedCollection(collections, col);
    collections = merged.collections;
    persistMergedCollection(merged.collectionId);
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
  datasetRows?: TestDatasetRow[];
  datasetName?: string;
  stopOnError?: boolean;
  blockCloudMetadata?: boolean;
  onChunk?: (chunk: CollectionRunStreamChunk) => void;
  isCancelled?: () => boolean;
  maxDurationMs?: number;
  allowLongTimeout?: boolean;
}

function resolveSchemaRootDocForCollection(
  collectionId?: string | null,
): Record<string, unknown> | undefined {
  const targetColId = collectionId ?? activeCollectionId ?? collections[0]?.id ?? null;
  if (!targetColId) return undefined;
  if (studioDb) {
    const map = studioDb.getSchemaMapForCollection(targetColId);
    return buildSchemaRootDoc(map);
  }
  const memCol = collections.find((c) => c.id === targetColId);
  return buildSchemaRootDoc(memCol?.schemas);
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

  const safeDatasetRows: TestDatasetRow[] = Array.isArray(params.datasetRows)
    ? params.datasetRows.slice(0, MAX_TEST_DATASET_ROWS).map((raw) => {
        const clean: TestDatasetRow = Object.create(null) as TestDatasetRow;
        if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
          for (const [k, v] of Object.entries(raw)) {
            const key = k.trim();
            if (!key || key === '__proto__' || key === 'constructor' || key === 'prototype')
              continue;
            clean[key] = typeof v === 'string' ? v : String(v ?? '');
          }
        }
        return clean;
      })
    : [];
  if (safeDatasetRows.length > 0) {
    const serializedBytes = Buffer.byteLength(JSON.stringify(safeDatasetRows), 'utf8');
    if (serializedBytes > MAX_TEST_DATASET_BYTES) {
      throw new Error(
        `Test dataset exceeds the ${Math.round(MAX_TEST_DATASET_BYTES / 1024)} KB limit.`,
      );
    }
  }
  const iterations: Array<{ row: TestDatasetRow | null; label?: string }> =
    safeDatasetRows.length > 0
      ? safeDatasetRows.map((row, idx) => ({ row, label: buildDatasetRowLabel(row, idx) }))
      : [{ row: null }];
  const totalRuns = runTargets.length * iterations.length;
  const datasetName =
    typeof params.datasetName === 'string' && params.datasetName.trim()
      ? params.datasetName.trim()
      : safeDatasetRows.length > 0
        ? 'Test Dataset'
        : undefined;

  params.onChunk?.({
    kind: 'start',
    runId,
    collectionId: col.id,
    collectionName: col.name,
    folderId: folder?.id ?? params.folderId ?? null,
    folderName: folder?.name ?? null,
    ...(datasetName ? { datasetName } : {}),
    ...(safeDatasetRows.length > 0 ? { iterationCount: safeDatasetRows.length } : {}),
    total: totalRuns,
  });

  const items: CollectionRunItemResult[] = [];
  let passedCount = 0;
  let failedCount = 0;
  let stopped = false;

  for (let iterIdx = 0; iterIdx < iterations.length && !stopped; iterIdx++) {
    const iter = iterations[iterIdx]!;
    const iterEnv = iter.row ? mergeEnvWithDatasetRow(env, iter.row) : env;
    const iterSecrets = iter.row ? extractDatasetRowSecretValues(iter.row, env) : undefined;
    const iterSecretKeys = iter.row ? extractDatasetRowSecretKeys(iter.row, env) : undefined;
    const iterSecretResolver = iter.row
      ? { ...secretResolver, setEnvSecret: async () => {} }
      : secretResolver;

    for (let i = 0; i < runTargets.length; i++) {
      if (params.isCancelled?.()) {
        stopped = true;
        break;
      }
      let remainingTimeoutMs: number | undefined;
      if (typeof params.maxDurationMs === 'number') {
        const elapsed = Date.now() - startMs;
        const remaining = params.maxDurationMs - elapsed;
        if (remaining < 500) {
          stopped = true;
          break;
        }
        remainingTimeoutMs = remaining;
      }
      const target = runTargets[i]!;
      const ep = target.endpoint;
      const execRes = await executeHttpRequest({
        endpoint: ep,
        collection: col,
        schemaRootDoc: resolveSchemaRootDocForCollection(col.id),
        environment: iterEnv,
        secrets: iterSecretResolver,
        cookieJar: cookies,
        resolveEndpointById: (id) => findEndpointById(id)?.endpoint ?? null,
        timeoutMs: remainingTimeoutMs,
        allowLongTimeout: params.allowLongTimeout,
        blockCloudMetadata: params.blockCloudMetadata !== false,
        extraSecretValues: iterSecrets,
        extraSecretKeys: iterSecretKeys,
        onNonSecretExtracted: iter.row ? undefined : env ? upsertNonSecretEnvVar : undefined,
      });
      if (execRes.updatedCookieJar) {
        cookies = execRes.updatedCookieJar;
        studioDb?.setMeta('cookieJar', cookies);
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

      const seqIndex = iterIdx * runTargets.length + i + 1;
      const item: CollectionRunItemResult = {
        index: seqIndex,
        total: totalRuns,
        endpointId: ep.id,
        endpointName: target.caseName ? `${ep.name} · ${target.caseName}` : ep.name,
        ...(iter.row ? { iterationIndex: iterIdx + 1, rowLabel: iter.label } : {}),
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
        stopped = true;
        break;
      }
    }
  }

  const summary: CollectionRunSummary = {
    runId,
    collectionId: col.id,
    collectionName: col.name,
    folderId: folder?.id ?? params.folderId ?? null,
    folderName: folder?.name ?? null,
    ...(datasetName ? { datasetName } : {}),
    ...(safeDatasetRows.length > 0 ? { iterationCount: safeDatasetRows.length } : {}),
    startedAt,
    finishedAt: new Date().toISOString(),
    durationMs: Math.max(0, Date.now() - startMs),
    total: totalRuns,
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
let activeLoadTestController: AbortController | null = null;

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

async function handleStreamOpen(
  streamId: string,
  method: string,
  rawParams: unknown,
): Promise<void> {
  if (method !== 'stream.runCollection') {
    process.send?.({
      kind: 'stream.error',
      streamId,
      error: { code: 'UNKNOWN_STREAM', message: `Unknown stream method: ${method}` },
    });
    return;
  }

  const input = (rawParams && typeof rawParams === 'object' ? rawParams : {}) as Record<
    string,
    unknown
  >;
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
      datasetRows: Array.isArray(input.datasetRows)
        ? (input.datasetRows as TestDatasetRow[])
        : undefined,
      datasetName: typeof input.datasetName === 'string' ? input.datasetName : undefined,
      stopOnError: Boolean(input.stopOnError),
      blockCloudMetadata: input.blockCloudMetadata !== false,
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
  const input = (rawParams && typeof rawParams === 'object' ? rawParams : {}) as Record<
    string,
    unknown
  >;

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

    case 'workspace.bootstrap': {
      const requestedId =
        typeof input.activeCollectionId === 'string' && input.activeCollectionId.trim()
          ? input.activeCollectionId.trim()
          : undefined;
      return await buildBootstrapPayload(requestedId);
    }

    case 'collections.getIndex': {
      const collectionId = String(input.collectionId ?? '').trim();
      if (!collectionId) throw new Error('collectionId is required.');
      const payload = getCollectionIndexPayload(collectionId);
      if (!payload) throw new Error(`Collection "${collectionId}" not found.`);
      activeCollectionId = collectionId;
      studioDb?.setMeta('activeCollectionId', collectionId);
      return payload;
    }

    case 'collections.setActive': {
      const collectionId =
        typeof input.collectionId === 'string' && input.collectionId.trim()
          ? input.collectionId.trim()
          : null;
      activeCollectionId = collectionId;
      studioDb?.setMeta('activeCollectionId', collectionId);
      return { ok: true, activeCollectionId };
    }

    case 'collections.upsert': {
      const col = input.collection as ApiCollection | undefined;
      if (!col || !col.id || !col.name) throw new Error('Valid collection is required.');
      studioDb?.upsertCollection(col);
      studioDb?.setMeta('activeCollectionId', col.id);
      const idx = collections.findIndex((c) => c.id === col.id);
      if (idx >= 0) {
        collections[idx] = col;
      } else {
        collections.push(col);
      }
      activeCollectionId = col.id;
      if (mockServer.getState().running) mockServer.updateRoutes(collections);
      return {
        ok: true,
        collectionIndex: getCollectionIndexPayload(col.id),
        collections: listAllCollectionSummaries(),
      };
    }

    case 'collections.delete': {
      const collectionId = String(input.collectionId ?? '').trim();
      if (!collectionId) throw new Error('collectionId is required.');
      const nextCollections = collections.filter((c) => c.id !== collectionId);
      const nextActiveId =
        activeCollectionId === collectionId ? (nextCollections[0]?.id ?? null) : activeCollectionId;
      studioDb?.deleteCollection(collectionId);
      if (activeCollectionId === collectionId) {
        studioDb?.setMeta('activeCollectionId', nextActiveId);
      }
      collections = nextCollections;
      activeCollectionId = nextActiveId;
      if (mockServer.getState().running) mockServer.updateRoutes(collections);
      return {
        ok: true,
        activeCollectionId,
        collections: listAllCollectionSummaries(),
        activeCollectionIndex: activeCollectionId
          ? getCollectionIndexPayload(activeCollectionId)
          : null,
      };
    }

    case 'folders.upsert': {
      const collectionId = String(input.collectionId ?? '').trim();
      const folders = Array.isArray(input.folders) ? (input.folders as ApiFolder[]) : null;
      if (!collectionId || !folders) {
        throw new Error('collectionId and folders array are required.');
      }
      const col = collections.find((c) => c.id === collectionId);
      if (!col) throw new Error(`Collection "${collectionId}" not found.`);
      const safeFolders: ApiFolder[] = [];
      for (const f of folders) {
        if (f.defaults) {
          safeFolders.push({
            ...f,
            defaults: await sanitizeScopeDefaultsForPersistence('folder', f.id, f.defaults),
          });
        } else {
          safeFolders.push(f);
        }
      }
      studioDb?.replaceCollectionFolders(collectionId, safeFolders);
      col.folders = safeFolders;
      col.updatedAt = new Date().toISOString();
      return { ok: true, folders: col.folders };
    }

    case 'collections.updateMeta': {
      const collectionId = String(input.collectionId ?? '').trim();
      if (!collectionId) throw new Error('collectionId is required.');
      const col = collections.find((c) => c.id === collectionId);
      if (!col) throw new Error(`Collection "${collectionId}" not found.`);
      const patch: {
        name?: string;
        version?: string;
        description?: string;
        servers?: ApiCollection['servers'];
        defaults?: SharedRequestDefaults;
        wsSessions?: ApiCollection['wsSessions'];
        source?: ApiCollection['source'];
        updatedAt?: string;
      } = { updatedAt: new Date().toISOString() };
      if (typeof input.name === 'string' && input.name.trim()) {
        col.name = input.name.trim();
        patch.name = col.name;
      }
      if (typeof input.version === 'string') {
        col.version = input.version;
        patch.version = col.version;
      }
      if (typeof input.description === 'string') {
        col.description = input.description;
        patch.description = col.description;
      }
      if (Array.isArray(input.servers)) {
        col.servers = input.servers as ApiCollection['servers'];
        patch.servers = col.servers;
      }
      if ('defaults' in input) {
        col.defaults = await sanitizeScopeDefaultsForPersistence(
          'collection',
          collectionId,
          input.defaults as SharedRequestDefaults | undefined,
        );
        patch.defaults = col.defaults;
      }
      if (Array.isArray(input.wsSessions)) {
        col.wsSessions = input.wsSessions as ApiCollection['wsSessions'];
        patch.wsSessions = col.wsSessions;
      }
      if ('source' in input) {
        col.source = input.source as ApiCollection['source'];
        patch.source = col.source;
      }
      col.updatedAt = patch.updatedAt!;
      studioDb?.updateCollectionMeta(collectionId, patch);
      return {
        ok: true,
        collection: buildCollectionSummaryFromMemory(col),
      };
    }

    case 'endpoints.get': {
      const endpointId = String(input.endpointId ?? '').trim();
      if (!endpointId) throw new Error('endpointId is required.');
      if (studioDb) {
        const found = studioDb.getEndpoint(endpointId);
        if (!found) throw new Error(`Endpoint "${endpointId}" not found.`);
        return found;
      }
      const found = findEndpointById(endpointId);
      if (!found) throw new Error(`Endpoint "${endpointId}" not found.`);
      return {
        collectionId: found.collection.id,
        collectionName: found.collection.name,
        endpoint: found.endpoint,
      };
    }

    case 'endpoints.upsert': {
      const collectionId = String(input.collectionId ?? '').trim();
      const endpoint = input.endpoint as ApiEndpoint | undefined;
      if (!collectionId || !endpoint || !endpoint.id) {
        throw new Error('collectionId and valid endpoint are required.');
      }
      const col = collections.find((c) => c.id === collectionId);
      if (!col) throw new Error(`Collection "${collectionId}" not found.`);
      studioDb?.upsertEndpoint(collectionId, endpoint);
      const epIdx = col.endpoints.findIndex((e) => e.id === endpoint.id);
      if (epIdx >= 0) {
        col.endpoints[epIdx] = endpoint;
      } else {
        col.endpoints.push(endpoint);
      }
      col.updatedAt = endpoint.updatedAt || new Date().toISOString();
      if (mockServer.getState().running) mockServer.updateRoutes(collections);
      return {
        ok: true,
        indexItem: toEndpointIndexItem(endpoint),
      };
    }

    case 'endpoints.delete': {
      const collectionId = String(input.collectionId ?? '').trim();
      const endpointId = String(input.endpointId ?? '').trim();
      if (!collectionId || !endpointId) {
        throw new Error('collectionId and endpointId are required.');
      }
      studioDb?.deleteEndpoint(collectionId, endpointId);
      const col = collections.find((c) => c.id === collectionId);
      if (col) {
        col.endpoints = col.endpoints.filter((e) => e.id !== endpointId);
      }
      if (mockServer.getState().running) mockServer.updateRoutes(collections);
      return { ok: true };
    }

    case 'environments.save': {
      if (Array.isArray(input.environments)) {
        environments = input.environments as ApiEnvironment[];
      }
      if ('activeEnvironmentId' in input) {
        activeEnvId =
          typeof input.activeEnvironmentId === 'string' ? input.activeEnvironmentId : null;
      }
      studioDb?.replaceEnvironments(environments);
      studioDb?.setMeta('activeEnvironmentId', activeEnvId);
      return { ok: true };
    }

    case 'history.append': {
      const entry = input.entry as HistoryEntry | undefined;
      if (!entry || !entry.id) throw new Error('Valid history entry is required.');
      history = [entry, ...history.filter((h) => h.id !== entry.id)].slice(0, MAX_HISTORY_ENTRIES);
      studioDb?.appendHistory(entry);
      return { ok: true };
    }

    case 'history.clear': {
      history = [];
      studioDb?.clearHistory();
      return { ok: true };
    }

    case 'schemas.list': {
      const collectionId = String(input.collectionId ?? activeCollectionId ?? '').trim();
      if (!collectionId) return { schemas: [] };
      if (studioDb) {
        return { schemas: studioDb.listSchemas(collectionId) };
      }
      const col = collections.find((c) => c.id === collectionId);
      return {
        schemas: (col?.schemas ?? []).map((s) => ({
          id: s.id,
          collectionId: s.collectionId,
          name: s.name,
          ...(s.folderPath ? { folderPath: s.folderPath } : {}),
          ...(s.description ? { description: s.description.slice(0, 160) } : {}),
          rootType: inferSchemaRootType(s.schema),
          updatedAt: s.updatedAt,
        })),
      };
    }

    case 'schemas.get': {
      const schemaId = String(input.schemaId ?? '').trim();
      if (!schemaId) throw new Error('schemaId is required.');
      if (studioDb) {
        const found = studioDb.getSchema(schemaId);
        if (!found) throw new Error(`Data model "${schemaId}" not found.`);
        return found;
      }
      for (const col of collections) {
        const found = (col.schemas ?? []).find((s) => s.id === schemaId);
        if (found) {
          return { collectionId: col.id, collectionName: col.name, schema: found };
        }
      }
      throw new Error(`Data model "${schemaId}" not found.`);
    }

    case 'schemas.getMap': {
      const collectionId = String(input.collectionId ?? activeCollectionId ?? '').trim();
      if (!collectionId) return { schemas: {} };
      if (studioDb) {
        return { schemas: studioDb.getSchemaMapForCollection(collectionId) };
      }
      const col = collections.find((c) => c.id === collectionId);
      const map = Object.create(null) as Record<string, Record<string, unknown>>;
      for (const s of col?.schemas ?? []) {
        Object.defineProperty(map, s.name, {
          value: s.schema,
          enumerable: true,
          writable: true,
          configurable: true,
        });
      }
      return { schemas: map };
    }

    case 'schemas.upsert': {
      const collectionId = String(input.collectionId ?? '').trim();
      const model = input.schema as ApiDataModel | undefined;
      if (!collectionId || !model || typeof model !== 'object') {
        throw new Error('collectionId and schema are required.');
      }
      if (!studioDb) throw new Error('SQLite storage is required to persist data models.');
      const res = studioDb.upsertSchema(collectionId, {
        ...model,
        collectionId,
        updatedAt: model.updatedAt || new Date().toISOString(),
      });
      const refreshedCol = studioDb.getFullCollection(collectionId);
      if (refreshedCol) {
        const idx = collections.findIndex((c) => c.id === collectionId);
        if (idx >= 0) collections[idx] = refreshedCol;
      }
      if (mockServer.getState().running) mockServer.updateRoutes(studioDb.loadAllFullCollections());
      return {
        ok: true,
        ...res,
        index: studioDb.getCollectionIndex(collectionId),
        schemaMap: studioDb.getSchemaMapForCollection(collectionId),
      };
    }

    case 'schemas.delete': {
      const collectionId = String(input.collectionId ?? '').trim();
      const schemaId = String(input.schemaId ?? '').trim();
      if (!collectionId || !schemaId) {
        throw new Error('collectionId and schemaId are required.');
      }
      if (!studioDb) throw new Error('SQLite storage is required to delete data models.');
      const deleted = studioDb.deleteSchema(collectionId, schemaId);
      const refreshedCol = studioDb.getFullCollection(collectionId);
      if (refreshedCol) {
        const idx = collections.findIndex((c) => c.id === collectionId);
        if (idx >= 0) collections[idx] = refreshedCol;
      }
      if (mockServer.getState().running) mockServer.updateRoutes(studioDb.loadAllFullCollections());
      return {
        ok: deleted,
        index: studioDb.getCollectionIndex(collectionId),
        schemaMap: studioDb.getSchemaMapForCollection(collectionId),
      };
    }

    case 'schemas.usages': {
      const collectionId = String(input.collectionId ?? activeCollectionId ?? '').trim();
      const name = String(input.name ?? '').trim();
      if (!collectionId || !name) return { usages: [] };
      if (studioDb) return { usages: studioDb.getSchemaUsages(collectionId, name) };
      const col = collections.find((c) => c.id === collectionId);
      if (!col) return { usages: [] };
      return { usages: findSchemaUsages(name, col.endpoints, col.schemas ?? []) };
    }

    case 'state.migrateFromKv': {
      let payload: Record<string, unknown> = input;
      const syncId = typeof input.syncId === 'string' ? input.syncId.trim() : '';
      if (syncId) {
        const buf = pendingSyncBuffers.get(syncId);
        pendingSyncBuffers.delete(syncId);
        if (!buf || buf.received !== buf.total) {
          throw new Error('Incomplete chunked state.migrateFromKv payload.');
        }
        payload = JSON.parse(buf.chunks.join('')) as Record<string, unknown>;
      }
      const nextCollections = Array.isArray(payload.collections)
        ? (payload.collections as ApiCollection[])
        : collections;
      const nextEnvironments = Array.isArray(payload.environments)
        ? (payload.environments as ApiEnvironment[]).map((env) => ({
            ...env,
            variables: (env.variables ?? []).map((v) => ({
              ...v,
              value: v.secret ? '' : v.value,
            })),
          }))
        : environments;
      const nextActiveEnvId =
        'activeEnvironmentId' in payload
          ? typeof payload.activeEnvironmentId === 'string'
            ? payload.activeEnvironmentId
            : null
          : activeEnvId;
      const nextActiveCollectionId =
        'activeCollectionId' in payload
          ? typeof payload.activeCollectionId === 'string'
            ? payload.activeCollectionId
            : null
          : activeCollectionId;
      const nextCookies = Array.isArray(payload.cookies)
        ? sanitizeCookieJarEntries(payload.cookies as CookieJarEntry[])
        : cookies;
      const nextHistory = Array.isArray(payload.history)
        ? (payload.history as HistoryEntry[]).slice(0, MAX_HISTORY_ENTRIES)
        : history;
      const nextApifoxConfig =
        payload.apifoxConfig && typeof payload.apifoxConfig === 'object'
          ? { ...apifoxConfig, ...(payload.apifoxConfig as Partial<ApifoxConfig>) }
          : apifoxConfig;
      if (studioDb) {
        studioDb.replaceAllState({
          collections: nextCollections,
          environments: nextEnvironments,
          activeEnvironmentId: nextActiveEnvId,
          activeCollectionId: nextActiveCollectionId,
          apifoxConfig: nextApifoxConfig,
          cookieJar: nextCookies,
          history: nextHistory,
        });
        studioDb.markMigratedFromKv();
      }
      collections = nextCollections;
      environments = nextEnvironments;
      activeEnvId = nextActiveEnvId;
      activeCollectionId = nextActiveCollectionId;
      cookies = nextCookies;
      history = nextHistory;
      apifoxConfig = nextApifoxConfig;
      if (mockServer.getState().running) mockServer.updateRoutes(collections);
      return await buildBootstrapPayload(activeCollectionId);
    }

    case 'state.syncChunk': {
      const syncId = typeof input.syncId === 'string' ? input.syncId.trim() : '';
      const index =
        typeof input.index === 'number' && Number.isInteger(input.index) ? input.index : -1;
      const total =
        typeof input.total === 'number' && Number.isInteger(input.total) ? input.total : 0;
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
      const allowCollectionReplace =
        !studioDb || studioDb.isEmpty() || input.forceReplaceAll === true;
      let incomingCollections: ApiCollection[] | null = null;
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
        incomingCollections = parsedCols as ApiCollection[];
      } else if (Array.isArray(input.collections)) {
        incomingCollections = input.collections as ApiCollection[];
      }
      if (incomingCollections && allowCollectionReplace) {
        collections = incomingCollections;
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
      if (studioDb) {
        if (allowCollectionReplace && incomingCollections) {
          studioDb.replaceAllState({
            collections,
            environments,
            activeEnvironmentId: activeEnvId,
            activeCollectionId,
            apifoxConfig,
            cookieJar: cookies,
            history,
          });
        } else {
          if (Array.isArray(input.environments)) {
            studioDb.replaceEnvironments(environments);
          }
          if (typeof input.activeEnvId === 'string' || input.activeEnvId === null) {
            studioDb.setMeta('activeEnvironmentId', activeEnvId);
          }
          if (Array.isArray(input.history)) {
            studioDb.replaceHistory(history);
          }
          if (Array.isArray(input.cookies)) {
            studioDb.setMeta('cookieJar', cookies);
          }
          if (input.apifox && typeof input.apifox === 'object') {
            studioDb.setMeta('apifoxConfig', apifoxConfig);
          }
        }
      }
      if (mockServer.getState().running) {
        mockServer.updateRoutes(collections);
      }
      return await buildSafeSnapshot({ omitCollections: Boolean(studioDb) });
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

    case 'secrets.setScopedAuth': {
      const scopeKindRaw = String(input.scopeKind ?? 'endpoint').trim();
      const scopeKind: AuthScopeKind =
        scopeKindRaw === 'collection' || scopeKindRaw === 'folder' ? scopeKindRaw : 'endpoint';
      const scopeId = String(input.scopeId ?? '').trim();
      const value = String(input.value ?? '');
      if (!scopeId) throw new Error('scopeId is required.');
      const credKey = scopedAuthSecretCredentialKey(PROJECT_ID, scopeKind, scopeId);
      if (value) {
        await bridge.hostCall('credentials', 'set', { key: credKey, value });
      } else {
        await bridge.hostCall('credentials', 'delete', { key: credKey });
      }
      return { ok: true, hasStoredSecret: Boolean(value) };
    }

    case 'oauth2.fetchToken': {
      const scopeKindRaw = String(input.scopeKind ?? 'endpoint').trim();
      const scopeKind: AuthScopeKind =
        scopeKindRaw === 'collection' || scopeKindRaw === 'folder' ? scopeKindRaw : 'endpoint';
      const scopeId = String(input.scopeId ?? '').trim();
      const config = input.config as OAuth2AuthConfig | undefined;
      if (!scopeId || !config || config.type !== 'oauth2') {
        throw new Error('scopeId and oauth2 config are required.');
      }
      const envId = typeof input.envId === 'string' ? input.envId : activeEnvId;
      const resolveTemplate = await buildEnvTemplateResolver(envId);
      let clientSecret = config.clientSecret?.trim() || '';
      if (clientSecret && !isTemplateExpr(clientSecret)) {
        await bridge.hostCall('credentials', 'set', {
          key: scopedAuthSecretCredentialKey(PROJECT_ID, scopeKind, scopeId),
          value: clientSecret,
        });
      } else if (!clientSecret) {
        clientSecret = (await secretResolver.getScopedAuthSecret?.(scopeKind, scopeId)) || '';
      }
      const grantType =
        input.grantType === 'refresh_token' ? 'refresh_token' : 'client_credentials';
      const refreshToken =
        grantType === 'refresh_token'
          ? (await secretResolver.getOAuth2Token?.(scopeKind, scopeId, 'refresh')) || undefined
          : undefined;
      const tokenRes = await fetchOAuth2Token({
        config,
        grantType,
        clientSecret,
        refreshToken,
        resolveTemplate,
        blockCloudMetadata: input.blockCloudMetadata !== false,
      });
      await secretResolver.setOAuth2Tokens?.(scopeKind, scopeId, {
        accessToken: tokenRes.accessToken,
        refreshToken: tokenRes.refreshToken ?? refreshToken,
        expiresAt: tokenRes.expiresAt,
      });
      return {
        ok: true,
        hasAccessToken: true,
        hasRefreshToken: Boolean(tokenRes.refreshToken || refreshToken),
        hasStoredSecret: Boolean(clientSecret),
        tokenType: tokenRes.tokenType,
        scope: tokenRes.scope,
        expiresAt: tokenRes.expiresAt,
      };
    }

    case 'oauth2.startPkce': {
      const config = input.config as OAuth2AuthConfig | undefined;
      if (!config || config.type !== 'oauth2') {
        throw new Error('oauth2 config is required.');
      }
      const envId = typeof input.envId === 'string' ? input.envId : activeEnvId;
      const resolveTemplate = await buildEnvTemplateResolver(envId);
      return await pkceSessions.startSession(config, resolveTemplate);
    }

    case 'oauth2.pollPkce': {
      const sessionId = String(input.sessionId ?? '').trim();
      if (!sessionId) throw new Error('sessionId is required.');
      return pkceSessions.getSessionStatus(sessionId);
    }

    case 'oauth2.exchangeCode': {
      const scopeKindRaw = String(input.scopeKind ?? 'endpoint').trim();
      const scopeKind: AuthScopeKind =
        scopeKindRaw === 'collection' || scopeKindRaw === 'folder' ? scopeKindRaw : 'endpoint';
      const scopeId = String(input.scopeId ?? '').trim();
      const sessionId = String(input.sessionId ?? '').trim();
      const manualInput = typeof input.codeOrUrl === 'string' ? input.codeOrUrl : undefined;
      const config = input.config as OAuth2AuthConfig | undefined;
      if (!scopeId || !config || config.type !== 'oauth2') {
        throw new Error('scopeId and oauth2 config are required.');
      }
      const consumed = pkceSessions.consumeSession(sessionId, manualInput);
      const envId = typeof input.envId === 'string' ? input.envId : activeEnvId;
      const resolveTemplate = await buildEnvTemplateResolver(envId);
      let clientSecret = config.clientSecret?.trim() || '';
      if (clientSecret && !isTemplateExpr(clientSecret)) {
        await bridge.hostCall('credentials', 'set', {
          key: scopedAuthSecretCredentialKey(PROJECT_ID, scopeKind, scopeId),
          value: clientSecret,
        });
      } else if (!clientSecret) {
        clientSecret = (await secretResolver.getScopedAuthSecret?.(scopeKind, scopeId)) || '';
      }
      const tokenRes = await fetchOAuth2Token({
        config,
        grantType: 'authorization_code',
        clientSecret,
        code: consumed.code,
        codeVerifier: consumed.codeVerifier,
        redirectUri: consumed.redirectUri || config.redirectUri,
        resolveTemplate,
        blockCloudMetadata: input.blockCloudMetadata !== false,
      });
      await secretResolver.setOAuth2Tokens?.(scopeKind, scopeId, {
        accessToken: tokenRes.accessToken,
        refreshToken: tokenRes.refreshToken,
        expiresAt: tokenRes.expiresAt,
      });
      return {
        ok: true,
        hasAccessToken: true,
        hasRefreshToken: Boolean(tokenRes.refreshToken),
        hasStoredSecret: Boolean(clientSecret),
        tokenType: tokenRes.tokenType,
        scope: tokenRes.scope,
        expiresAt: tokenRes.expiresAt,
      };
    }

    case 'oauth2.clearToken': {
      const scopeKindRaw = String(input.scopeKind ?? 'endpoint').trim();
      const scopeKind: AuthScopeKind =
        scopeKindRaw === 'collection' || scopeKindRaw === 'folder' ? scopeKindRaw : 'endpoint';
      const scopeId = String(input.scopeId ?? '').trim();
      if (!scopeId) throw new Error('scopeId is required.');
      await bridge
        .hostCall('credentials', 'delete', {
          key: oauth2TokenCredentialKey(PROJECT_ID, scopeKind, scopeId, 'access'),
        })
        .catch(() => undefined);
      await bridge
        .hostCall('credentials', 'delete', {
          key: oauth2TokenCredentialKey(PROJECT_ID, scopeKind, scopeId, 'refresh'),
        })
        .catch(() => undefined);
      updateScopeOAuth2Meta(scopeKind, scopeId, {
        hasAccessToken: false,
        hasRefreshToken: false,
        expiresAt: undefined,
      });
      return { ok: true };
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
      return await buildSafeSnapshot({ omitCollections: Boolean(studioDb) });
    }

    case 'env.deleteSecret': {
      const envId = String(input.envId ?? '').trim();
      const key = String(input.key ?? '').trim();
      if (!envId || !key) throw new Error('envId and key are required.');
      await bridge.hostCall('credentials', 'delete', {
        key: envSecretCredentialKey(PROJECT_ID, envId, key),
      });
      return await buildSafeSnapshot({ omitCollections: Boolean(studioDb) });
    }

    case 'apifox.setConfig': {
      const projectId = String(input.projectId ?? '').trim();
      const baseUrl =
        String(input.baseUrl ?? 'https://api.apifox.com').trim() || 'https://api.apifox.com';
      const branchId =
        typeof input.branchId === 'string' && input.branchId.trim()
          ? input.branchId.trim()
          : undefined;
      const folderId =
        typeof input.folderId === 'string' && input.folderId.trim()
          ? input.folderId.trim()
          : undefined;
      const locale =
        typeof input.locale === 'string' && input.locale.trim() ? input.locale.trim() : 'zh-CN';
      apifoxConfig = { ...apifoxConfig, baseUrl, projectId, branchId, folderId, locale };
      studioDb?.setMeta('apifoxConfig', apifoxConfig);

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
      return await buildSafeSnapshot({ omitCollections: Boolean(studioDb) });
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
        blockCloudMetadata: input.blockCloudMetadata !== false,
      });
      collections = syncResult.collections;
      apifoxConfig = { ...apifoxConfig, lastSyncedAt: syncResult.syncedAt, hasToken: true };
      studioDb?.setMeta('apifoxConfig', apifoxConfig);
      persistMergedCollection(syncResult.collectionId);
      if (mockServer.getState().running) {
        mockServer.updateRoutes(collections);
      }
      const snapshot = await buildSafeSnapshot({ omitCollections: Boolean(studioDb) });
      bridge.emitEvent('state.updated', {
        reason: 'apifox.sync',
        collectionId: syncResult.collectionId,
      });
      if (studioDb) {
        const { collections: _fullCols, ...restSync } = syncResult;
        return {
          ...restSync,
          collectionIndex: getCollectionIndexPayload(syncResult.collectionId),
          collections: listAllCollectionSummaries(),
          snapshot,
        };
      }
      return {
        ...syncResult,
        snapshot,
      };
    }

    case 'import.previewParse': {
      const content = String(input.content ?? '');
      const origin =
        typeof input.origin === 'string' && input.origin.trim() ? input.origin.trim() : 'import';
      const parsed = autoImportSpec(content, origin);
      if (parsed.kind === 'curl') {
        throw new Error(
          'Diff preview is only available for OpenAPI, Swagger, or Postman collections.',
        );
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
      const origin =
        typeof input.origin === 'string' && input.origin.trim() ? input.origin.trim() : 'import';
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
      persistMergedCollection(merged.collectionId);
      activeCollectionId = merged.collectionId;
      studioDb?.setMeta('activeCollectionId', merged.collectionId);
      if (mockServer.getState().running) {
        mockServer.updateRoutes(collections);
      }
      const snapshot = await buildSafeSnapshot({ omitCollections: Boolean(studioDb) });
      return {
        kind: parsed.kind,
        collectionId: merged.collectionId,
        collectionName: parsed.collection.name,
        added: merged.added,
        updated: merged.updated,
        ...(studioDb
          ? {
              collectionIndex: getCollectionIndexPayload(merged.collectionId),
              collections: listAllCollectionSummaries(),
            }
          : {}),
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
      persistMergedCollection(merged.collectionId);
      activeCollectionId = merged.collectionId;
      studioDb?.setMeta('activeCollectionId', merged.collectionId);
      if (mockServer.getState().running) {
        mockServer.updateRoutes(collections);
      }
      const snapshot = await buildSafeSnapshot({ omitCollections: Boolean(studioDb) });
      bridge.emitEvent('state.updated', {
        reason: 'import.fetchUrl',
        collectionId: merged.collectionId,
      });
      return {
        kind: parsed.kind,
        collectionId: merged.collectionId,
        collectionName: parsed.collection.name,
        added: merged.added,
        updated: merged.updated,
        finalUrl: safeFinalUrl,
        ...(studioDb
          ? {
              collectionIndex: getCollectionIndexPayload(merged.collectionId),
              collections: listAllCollectionSummaries(),
            }
          : {}),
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
        throw new Error(
          'Official Hub spec URL did not return an OpenAPI, Swagger, or Postman specification.',
        );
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
      activeCollectionId = merged.collectionId;
      const persistedCol = collections.find((c) => c.id === merged.collectionId);
      if (studioDb && persistedCol) {
        studioDb.upsertCollection(persistedCol);
        studioDb.setMeta('activeCollectionId', merged.collectionId);
      }
      if (mockServer.getState().running) {
        mockServer.updateRoutes(collections);
      }
      const compactResponse = input.compactResponse === true;
      const snapshot = compactResponse ? undefined : await buildSafeSnapshot();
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
        ...(compactResponse
          ? {
              collectionIndex: getCollectionIndexPayload(merged.collectionId),
              collections: listAllCollectionSummaries(),
            }
          : { snapshot }),
      };
    }

    case 'workspace.scan': {
      const scanResult = await runWorkspaceScan();
      const snapshot = await buildSafeSnapshot({ omitCollections: Boolean(studioDb) });
      bridge.emitEvent('state.updated', { reason: 'workspace.scan' });
      return {
        ...scanResult,
        ...(studioDb
          ? {
              collections: listAllCollectionSummaries(),
              activeCollectionIndex: activeCollectionId
                ? getCollectionIndexPayload(activeCollectionId)
                : null,
            }
          : {}),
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
        id:
          typeof input.id === 'string' && input.id.trim()
            ? input.id.trim()
            : `ck:${domain}:${path}:${name}`,
        domain,
        hostOnly: input.hostOnly === true,
        path,
        name,
        value,
        ...(typeof input.expires === 'string' && input.expires.trim()
          ? { expires: input.expires.trim() }
          : {}),
        ...(input.httpOnly === true ? { httpOnly: true } : {}),
        ...(input.secure === true ? { secure: true } : {}),
        ...(typeof input.sameSite === 'string' && input.sameSite.trim()
          ? { sameSite: input.sameSite.trim() }
          : {}),
        enabled: input.enabled !== false,
        updatedAt: new Date().toISOString(),
      };
      cookies = applySetCookiesToJar(cookies, [{ entry, deleted: false }]);
      studioDb?.setMeta('cookieJar', cookies);
      return await buildSafeSnapshot({ omitCollections: Boolean(studioDb) });
    }

    case 'cookies.delete': {
      const id = String(input.id ?? '').trim();
      if (id) {
        cookies = cookies.filter((c) => c.id !== id);
        studioDb?.setMeta('cookieJar', cookies);
      }
      return await buildSafeSnapshot({ omitCollections: Boolean(studioDb) });
    }

    case 'cookies.clear': {
      const domain = typeof input.domain === 'string' ? normalizeCookieDomain(input.domain) : '';
      cookies = domain ? cookies.filter((c) => normalizeCookieDomain(c.domain) !== domain) : [];
      studioDb?.setMeta('cookieJar', cookies);
      return await buildSafeSnapshot({ omitCollections: Boolean(studioDb) });
    }

    case 'http.send': {
      const endpoint = input.endpoint as ApiEndpoint | undefined;
      if (!endpoint || typeof endpoint !== 'object') {
        throw new Error('endpoint object is required.');
      }
      const envId = typeof input.envId === 'string' ? input.envId : activeEnvId;
      const env = resolveActiveEnvironment(envId);
      const sendColId =
        (typeof input.collectionId === 'string' && input.collectionId.trim()
          ? input.collectionId.trim()
          : null) ??
        studioDb?.getEndpoint(endpoint.id)?.collectionId ??
        findEndpointById(endpoint.id)?.collection.id ??
        activeCollectionId;
      const sendCol = sendColId ? (collections.find((c) => c.id === sendColId) ?? null) : null;
      const result = await executeHttpRequest({
        endpoint,
        collection: sendCol,
        environment: env,
        secrets: secretResolver,
        cookieJar: cookies,
        schemaRootDoc: resolveSchemaRootDocForCollection(sendColId),
        resolveEndpointById: (id) => findEndpointById(id)?.endpoint ?? null,
        timeoutMs: typeof input.timeoutMs === 'number' ? input.timeoutMs : undefined,
        blockCloudMetadata: input.blockCloudMetadata !== false,
        onNonSecretExtracted: upsertNonSecretEnvVar,
      });
      if (result.updatedCookieJar) {
        cookies = result.updatedCookieJar;
        studioDb?.setMeta('cookieJar', cookies);
      }
      pushHistory(result.historyEntry);
      const snapshot = await buildSafeSnapshot({ omitCollections: Boolean(studioDb) });
      return {
        response: buildRedactedResponseForMcp(result.response, result.secretValues),
        historyEntry: result.historyEntry,
        extractedNonSecrets: result.extractedNonSecrets,
        extractedSecrets: result.extractedSecrets,
        snapshot,
      };
    }

    case 'http.loadTest.cancel': {
      if (!activeLoadTestController) return { ok: true, cancelled: false };
      activeLoadTestController.abort(new Error('Load test cancelled by user.'));
      return { ok: true, cancelled: true };
    }

    case 'http.loadTest': {
      if (activeLoadTestController) {
        throw new Error(
          'A load test is already in progress. Wait for it to finish before starting another.',
        );
      }
      const endpoint = input.endpoint as ApiEndpoint | undefined;
      if (!endpoint || typeof endpoint !== 'object' || !String(endpoint.url ?? '').trim()) {
        throw new Error('endpoint object with a non-empty url is required.');
      }
      const loadController = new AbortController();
      activeLoadTestController = loadController;
      try {
        const cfg = clampLoadTestConfig({
          totalRequests: typeof input.totalRequests === 'number' ? input.totalRequests : undefined,
          concurrency: typeof input.concurrency === 'number' ? input.concurrency : undefined,
          timeoutMs: typeof input.timeoutMs === 'number' ? input.timeoutMs : undefined,
        });
        const envId = typeof input.envId === 'string' ? input.envId : activeEnvId;
        const env = resolveActiveEnvironment(envId);
        const sendColId =
          (typeof input.collectionId === 'string' && input.collectionId.trim()
            ? input.collectionId.trim()
            : null) ??
          studioDb?.getEndpoint(endpoint.id)?.collectionId ??
          findEndpointById(endpoint.id)?.collection.id ??
          activeCollectionId;
        const sendCol = sendColId ? (collections.find((c) => c.id === sendColId) ?? null) : null;
        const readonlySecrets = {
          ...secretResolver,
          setEnvSecret: async () => {},
          setOAuth2Tokens: async () => {},
        };

        const latenciesMs: number[] = [];
        const statusCounts: Record<string, number> = {};
        const sampleErrors: string[] = [];
        let successCount = 0;
        let errorCount = 0;
        let nextIdx = 0;
        let cancelled = false;
        let redactedFinalUrl = redactUrl(endpoint.url);
        const startedAtMs = Date.now();

        const worker = async (): Promise<void> => {
          while (true) {
            if (
              loadController.signal.aborted ||
              Date.now() - startedAtMs >= MAX_LOAD_TEST_DURATION_MS
            ) {
              cancelled = true;
              return;
            }
            const idx = nextIdx;
            if (idx >= cfg.totalRequests) return;
            nextIdx += 1;

            const remaining = MAX_LOAD_TEST_DURATION_MS - (Date.now() - startedAtMs);
            if (remaining <= 0) {
              cancelled = true;
              return;
            }
            const reqTimeout = Math.min(cfg.timeoutMs, remaining);
            const budgetedEndpoint: ApiEndpoint =
              endpoint.settings?.timeoutMs && endpoint.settings.timeoutMs > reqTimeout
                ? { ...endpoint, settings: { ...endpoint.settings, timeoutMs: reqTimeout } }
                : endpoint;
            const execRes = await executeHttpRequest({
              endpoint: budgetedEndpoint,
              collection: sendCol,
              environment: env,
              secrets: readonlySecrets,
              cookieJar: cookies,
              schemaRootDoc: resolveSchemaRootDocForCollection(sendColId),
              resolveEndpointById: (id) => findEndpointById(id)?.endpoint ?? null,
              timeoutMs: reqTimeout,
              allowLongTimeout: true,
              blockCloudMetadata: true,
              signal: loadController.signal,
              onNonSecretExtracted: undefined,
            });
            if (loadController.signal.aborted) {
              cancelled = true;
              return;
            }
            redactedFinalUrl = redactUrl(
              execRes.response.resolvedUrl || endpoint.url,
              execRes.secretValues,
            );
            latenciesMs.push(execRes.response.durationMs);
            if (execRes.response.status !== null) {
              const key = String(execRes.response.status);
              statusCounts[key] = (statusCounts[key] ?? 0) + 1;
            } else {
              statusCounts['ERR'] = (statusCounts['ERR'] ?? 0) + 1;
            }
            if (!execRes.response.error && execRes.response.ok) {
              successCount += 1;
            } else {
              errorCount += 1;
              if (sampleErrors.length < 5) {
                const rawErr =
                  execRes.response.error ||
                  (execRes.response.status !== null
                    ? `HTTP ${execRes.response.status}`
                    : 'Request failed');
                const cleanErr = redactSecretsInString(rawErr, execRes.secretValues);
                if (!sampleErrors.includes(cleanErr)) sampleErrors.push(cleanErr);
              }
            }
          }
        };

        const pool = Array.from({ length: cfg.concurrency }, () => worker());
        await Promise.all(pool);

        return computeLatencyStats({
          url: redactedFinalUrl,
          method: endpoint.method,
          totalPlanned: cfg.totalRequests,
          concurrency: cfg.concurrency,
          latenciesMs,
          totalDurationMs: Date.now() - startedAtMs,
          successCount,
          errorCount,
          cancelled,
          statusCounts,
          sampleErrors,
        });
      } finally {
        if (activeLoadTestController === loadController) {
          activeLoadTestController = null;
        }
      }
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
      const gqlColId =
        (typeof input.collectionId === 'string' && input.collectionId.trim()
          ? input.collectionId.trim()
          : null) ??
        findEndpointById(endpoint.id)?.collection.id ??
        activeCollectionId;
      const gqlCol = gqlColId ? (collections.find((c) => c.id === gqlColId) ?? null) : null;
      const result = await executeHttpRequest({
        endpoint: introspectEndpoint,
        collection: gqlCol,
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
      return await mockServer.start(
        studioDb ? studioDb.loadAllFullCollections() : collections,
        port,
      );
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
      const env = resolveActiveEnvironment(
        typeof input.envId === 'string' ? input.envId : undefined,
      );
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
      const auth =
        input.auth && typeof input.auth === 'object'
          ? (input.auth as ApiEndpoint['auth'])
          : undefined;
      const body =
        input.body && typeof input.body === 'object'
          ? (input.body as ApiEndpoint['body'])
          : undefined;
      const env = resolveActiveEnvironment(
        typeof input.envId === 'string' ? input.envId : undefined,
      );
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
        lines.push(
          `External CLI configs: ${res.cliTools.map((t) => `${t.kind} (${t.configPath})`).join(', ')}`,
        );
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
          item.assertionsTotal > 0
            ? ` · assertions ${item.assertionsPassed}/${item.assertionsTotal}`
            : '';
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
      const query = typeof input.query === 'string' ? input.query.trim().toLowerCase() : '';
      const collectionId = typeof input.collectionId === 'string' ? input.collectionId.trim() : '';
      const methodFilter =
        typeof input.method === 'string' ? input.method.trim().toUpperCase() : '';

      if (studioDb && !studioDb.isEmpty()) {
        const hits = studioDb.searchEndpointsFts({
          query,
          collectionId,
          method: methodFilter,
          limit: 100,
        });
        const summaries = studioDb.listCollectionSummaries();
        return {
          total: hits.length,
          collections: summaries.map((c) => ({
            id: c.id,
            name: c.name,
            endpointCount: c.endpointCount,
          })),
          endpoints: hits.map((h) => ({
            ...h,
            url: redactUrl(h.url),
          })),
        };
      }

      if (collections.length === 0) {
        await runWorkspaceScan();
      }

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
      if (studioDb && !studioDb.isEmpty()) {
        const dbFound = studioDb.getEndpoint(endpointId);
        if (dbFound) {
          return {
            collectionId: dbFound.collectionId,
            collectionName: dbFound.collectionName,
            endpoint: redactEndpointForExternal(dbFound.endpoint),
          };
        }
      }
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
        const dbFound = studioDb?.getEndpoint(endpointId);
        if (dbFound) {
          endpoint = { ...dbFound.endpoint };
        } else {
          if (collections.length === 0) await runWorkspaceScan();
          const found = findEndpointById(endpointId);
          if (!found) throw new Error(`Endpoint "${endpointId}" not found.`);
          endpoint = { ...found.endpoint };
        }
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
        const extraHeaders = Object.entries(input.headers as Record<string, unknown>).map(
          ([k, v]) => ({
            id: `mcp-h-${k}`,
            key: k,
            value: String(v ?? ''),
            enabled: true,
          }),
        );
        endpoint = { ...endpoint, headers: [...endpoint.headers, ...extraHeaders] };
      }
      if (input.query && typeof input.query === 'object' && !Array.isArray(input.query)) {
        const extraParams = Object.entries(input.query as Record<string, unknown>).map(
          ([k, v]) => ({
            id: `mcp-q-${k}`,
            key: k,
            value: String(v ?? ''),
            enabled: true,
          }),
        );
        endpoint = { ...endpoint, params: [...endpoint.params, ...extraParams] };
      }
      if (typeof input.body === 'string') {
        endpoint = {
          ...endpoint,
          body: {
            mode:
              input.body.trim().startsWith('{') || input.body.trim().startsWith('[')
                ? 'json'
                : 'text',
            content: input.body,
          },
        };
      }

      const env = resolveActiveEnvironment(
        typeof input.envId === 'string' ? input.envId : undefined,
      );
      const mcpColId = endpointId
        ? (studioDb?.getEndpoint(endpointId)?.collectionId ??
          findEndpointById(endpointId)?.collection.id ??
          activeCollectionId)
        : activeCollectionId;
      const mcpCol = mcpColId ? (collections.find((c) => c.id === mcpColId) ?? null) : null;
      const result = await executeHttpRequest({
        endpoint,
        collection: mcpCol,
        environment: env,
        secrets: secretResolver,
        schemaRootDoc: resolveSchemaRootDocForCollection(mcpColId),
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

    case 'tools.listSchemas': {
      const query = typeof input.query === 'string' ? input.query.trim() : '';
      const collectionId =
        typeof input.collectionId === 'string' ? input.collectionId.trim() : undefined;
      const limit =
        typeof input.limit === 'number' && Number.isFinite(input.limit)
          ? Math.max(1, Math.min(Math.round(input.limit), 200))
          : 50;
      if (studioDb && !studioDb.isEmpty()) {
        const hits = studioDb.searchSchemasFts({ query: query || undefined, collectionId, limit });
        return { total: hits.length, schemas: hits };
      }
      if (collections.length === 0) await runWorkspaceScan();
      const out: Array<Record<string, unknown>> = [];
      const qLower = query.toLowerCase();
      for (const col of collections) {
        if (collectionId && col.id !== collectionId) continue;
        for (const s of col.schemas ?? []) {
          if (
            qLower &&
            !s.name.toLowerCase().includes(qLower) &&
            !(s.description ?? '').toLowerCase().includes(qLower) &&
            !(s.folderPath ?? '').toLowerCase().includes(qLower)
          ) {
            continue;
          }
          out.push({
            schemaId: s.id,
            collectionId: col.id,
            collectionName: col.name,
            name: s.name,
            ...(s.folderPath ? { folderPath: s.folderPath } : {}),
            ...(s.description ? { description: s.description } : {}),
          });
          if (out.length >= limit) break;
        }
        if (out.length >= limit) break;
      }
      return { total: out.length, schemas: out };
    }

    case 'tools.getSchema': {
      const schemaId = typeof input.schemaId === 'string' ? input.schemaId.trim() : '';
      const name = typeof input.name === 'string' ? input.name.trim() : '';
      const collectionId = typeof input.collectionId === 'string' ? input.collectionId.trim() : '';
      const resolveRefs = Boolean(input.resolveRefs);
      const format = typeof input.format === 'string' ? input.format : 'json-schema';
      if (!schemaId && !name) {
        throw new Error('Either schemaId or name is required.');
      }

      let found: { collectionId: string; collectionName: string; schema: ApiDataModel } | null =
        null;
      if (studioDb && !studioDb.isEmpty()) {
        if (schemaId) {
          found = studioDb.getSchema(schemaId);
        } else if (name) {
          const targetCols = collectionId
            ? [
                {
                  id: collectionId,
                  name:
                    studioDb.listCollectionSummaries().find((c) => c.id === collectionId)?.name ??
                    collectionId,
                },
              ]
            : studioDb.listCollectionSummaries().map((c) => ({ id: c.id, name: c.name }));
          for (const c of targetCols) {
            const byName = studioDb.getSchemaByName(c.id, name);
            if (byName) {
              found = { collectionId: c.id, collectionName: c.name, schema: byName };
              break;
            }
          }
        }
      }
      if (!found) {
        if (collections.length === 0) await runWorkspaceScan();
        for (const col of collections) {
          if (collectionId && col.id !== collectionId) continue;
          const match = (col.schemas ?? []).find((s) =>
            schemaId ? s.id === schemaId : s.name === name,
          );
          if (match) {
            found = { collectionId: col.id, collectionName: col.name, schema: match };
            break;
          }
        }
      }
      if (!found) {
        throw new Error(`Data model "${schemaId || name}" not found.`);
      }

      const rootDoc = resolveSchemaRootDocForCollection(found.collectionId);
      const effectiveSchema = resolveRefs
        ? resolveSchemaDeep(found.schema.schema, rootDoc, 6)
        : found.schema.schema;
      const usages = studioDb
        ? studioDb.getSchemaUsages(found.collectionId, found.schema.name)
        : (() => {
            const c = collections.find((col) => col.id === found!.collectionId);
            return c ? findSchemaUsages(found!.schema.name, c.endpoints, c.schemas ?? []) : [];
          })();

      return {
        collectionId: found.collectionId,
        collectionName: found.collectionName,
        schema: {
          ...found.schema,
          schema: effectiveSchema,
        },
        usages,
        ...(format === 'typescript'
          ? { code: generateTypeScriptFromSchema(found.schema.name, found.schema.schema, rootDoc) }
          : format === 'zod'
            ? { code: generateZodFromSchema(found.schema.name, found.schema.schema, rootDoc) }
            : {}),
      };
    }

    case 'tools.schemaUsages': {
      const schemaId = typeof input.schemaId === 'string' ? input.schemaId.trim() : '';
      const name = typeof input.name === 'string' ? input.name.trim() : '';
      const collectionId = typeof input.collectionId === 'string' ? input.collectionId.trim() : '';
      if (!schemaId && !name) {
        throw new Error('Either schemaId or name is required.');
      }

      let targetCollectionId = '';
      let targetCollectionName = '';
      let targetSchemaName = '';
      let resolved = false;
      let resolvedFromDb = false;

      if (studioDb && !studioDb.isEmpty()) {
        if (schemaId) {
          const found = studioDb.getSchema(schemaId);
          if (found) {
            targetCollectionId = found.collectionId;
            targetCollectionName = found.collectionName;
            targetSchemaName = found.schema.name;
            resolved = true;
            resolvedFromDb = true;
          }
        } else {
          const summaries = studioDb.listCollectionSummaries();
          const candidates = collectionId
            ? summaries.filter((c) => c.id === collectionId)
            : summaries;
          for (const c of candidates) {
            const byName = studioDb.getSchemaByName(c.id, name);
            if (byName) {
              targetCollectionId = c.id;
              targetCollectionName = c.name;
              targetSchemaName = byName.name;
              resolved = true;
              resolvedFromDb = true;
              break;
            }
          }
        }
      }

      if (!resolved) {
        if (collections.length === 0) await runWorkspaceScan();
        for (const col of collections) {
          if (collectionId && col.id !== collectionId) continue;
          const match = (col.schemas ?? []).find((s) =>
            schemaId ? s.id === schemaId : s.name === name,
          );
          if (match) {
            targetCollectionId = col.id;
            targetCollectionName = col.name;
            targetSchemaName = match.name;
            resolved = true;
            break;
          }
        }
      }

      if (!resolved || !targetCollectionId || !targetSchemaName) {
        throw new Error(`Data model "${schemaId || name}" not found.`);
      }

      const usages =
        resolvedFromDb && studioDb
          ? studioDb.getSchemaUsages(targetCollectionId, targetSchemaName)
          : (() => {
              const col = collections.find((c) => c.id === targetCollectionId);
              return col
                ? findSchemaUsages(targetSchemaName, col.endpoints, col.schemas ?? [])
                : [];
            })();

      return {
        collectionId: targetCollectionId,
        collectionName: targetCollectionName || targetCollectionId,
        schemaName: targetSchemaName,
        totalUsages: usages.length,
        usages,
      };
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

  if (
    record.kind === 'stream.open' &&
    typeof record.streamId === 'string' &&
    typeof record.method === 'string'
  ) {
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

async function shutdownWorkerResources(): Promise<void> {
  bridge.dispose('Worker shutting down.');
  pkceSessions.disposeAll();
  wsClient.dispose();
  sseClient.dispose();
  try {
    await mockServer.stop();
  } catch {
    /* ignore */
  }
  studioDb?.close();
  studioDb = null;
}

process.on('disconnect', () => {
  bridge.dispose('Worker IPC channel disconnected.');
});

const workerHostGlobal = globalThis as unknown as {
  __ATELIER_WORKER_HOST__?: { onShutdown?: (fn: () => Promise<void> | void) => void };
};
workerHostGlobal.__ATELIER_WORKER_HOST__?.onShutdown?.(() => shutdownWorkerResources());

process.on('beforeExit', () => {
  void shutdownWorkerResources();
});
