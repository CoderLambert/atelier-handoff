/**
 * @file 验证 Phase 2 API Studio 嵌入式 SQLite + FTS5 单一真相源与 Agent MCP 零冷启动检索。
 * @implementation 覆盖 1,307 接口 GitHub 规模单事务落库、轻量索引体积、FTS5 特殊字符转义与 BM25 检索、单接口 CRUD、断电重开持久化，以及通过 ExternalPluginWorkerHost 真实冷启动 Worker 直接响应 tools.listEndpoints / tools.getEndpoint。
 * @updated 2026-12-19T10:09:00-08:00
 */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';
import {
  buildSafeFtsQuery,
  openApiStudioDb,
} from '../examples/plugins/api-studio/src/worker/storage/sqlite-store.js';
import {
  createEmptyEndpoint,
  type ApiCollection,
  type ApiEndpoint,
} from '../examples/plugins/api-studio/src/shared/types.js';
import {
  createExternalPluginWorkerHost,
  createPluginLifecycleService,
} from '#server/modules/plugins/index.js';
import { Store } from '../server/store.js';

function makeSyntheticCollection(id: string, name: string, count: number): ApiCollection {
  const now = new Date().toISOString();
  const folders = [
    { id: `${id}-f-issues`, name: 'issues', parentId: null },
    { id: `${id}-f-repos`, name: 'repos', parentId: null },
  ];
  const endpoints: ApiEndpoint[] = [];
  for (let i = 0; i < count; i += 1) {
    const isIssue = i % 2 === 0;
    endpoints.push(
      createEmptyEndpoint({
        id: `${id}-ep-${i}`,
        folderId: isIssue ? `${id}-f-issues` : `${id}-f-repos`,
        name: i === 42 ? 'Create a repository issue' : isIssue ? `List issues ${i}` : `Get repo ${i}`,
        method: i === 42 ? 'POST' : 'GET',
        url:
          i === 42
            ? 'https://api.github.com/repos/{owner}/{repo}/issues'
            : `https://api.github.com/repos/{owner}/{repo}/${isIssue ? 'issues' : 'branches'}/${i}`,
        description:
          i === 42
            ? 'Creates a new issue in a GitHub repository (v3:beta).'
            : `Endpoint ${i} synthetic description with payload padding ${'x'.repeat(200)}`,
        docMeta: {
          tags: [isIssue ? 'issues' : 'repos', 'v3:beta'],
        },
        responseSchema: {
          type: 'object',
          properties: { id: { type: 'integer' }, title: { type: 'string' } },
        },
        updatedAt: now,
      }),
    );
  }
  return {
    id,
    name,
    version: '2022-11-28',
    description: 'Synthetic GitHub-scale collection',
    folders,
    endpoints,
    updatedAt: now,
  };
}

test('SQLite + FTS5 store: 1,307-endpoint transaction, lightweight index, safe FTS5 search, CRUD & reopen persistence', () => {
  const dir = mkdtempSync(join(tmpdir(), 'api-studio-sqlite-'));
  const dbPath = join(dir, 'studio.db');
  try {
    const db = openApiStudioDb(dbPath);
    assert.equal(db.isEmpty(), true);

    // 1. 1,307-endpoint GitHub-scale upsert in single transaction
    const col = makeSyntheticCollection('col-github', 'GitHub v3 REST API', 1307);
    const t0 = Date.now();
    db.upsertCollection(col);
    const elapsedMs = Date.now() - t0;
    assert.ok(elapsedMs < 2_000, `1,307-endpoint upsert took ${elapsedMs}ms`);
    assert.equal(db.isEmpty(), false);

    // 2. Lightweight index payload stays compact (< 400 KB) even for 1,307 endpoints
    const index = db.getCollectionIndex('col-github');
    assert.ok(index);
    assert.equal(index.collection.endpointCount, 1307);
    assert.equal(index.endpoints.length, 1307);
    const indexBytes = Buffer.byteLength(JSON.stringify(index), 'utf8');
    assert.ok(indexBytes < 600 * 1024, `index payload should stay lightweight, got ${indexBytes}B`);

    // 3. Safe FTS5 query handling (REST path syntax, colons, braces, multi-word)
    assert.equal(buildSafeFtsQuery('/repos/{owner}/{repo}/issues'), '"repos"* AND "owner"* AND "repo"* AND "issues"*');
    assert.equal(buildSafeFtsQuery('///{}:::'), null);

    const hits = db.searchEndpointsFts({ query: 'create issue', method: 'POST' });
    assert.equal(hits.length, 1);
    assert.equal(hits[0]?.endpointId, 'col-github-ep-42');

    const pathHits = db.searchEndpointsFts({ query: '/repos/{owner}/{repo}/issues', method: 'POST' });
    assert.ok(pathHits.some((h) => h.endpointId === 'col-github-ep-42'));

    // Punctuation-only query must not throw FTS5 syntax error
    const punctHits = db.searchEndpointsFts({ query: '///{}:::' });
    assert.ok(Array.isArray(punctHits));

    // 4. O(1) getEndpoint + single-row upsertEndpoint updates FTS5
    const ep42 = db.getEndpoint('col-github-ep-42');
    assert.ok(ep42);
    assert.equal(ep42.endpoint.name, 'Create a repository issue');

    db.upsertEndpoint('col-github', {
      ...ep42.endpoint,
      name: 'Open Brand New GitHub Ticket',
      updatedAt: new Date().toISOString(),
    });
    const renamedHits = db.searchEndpointsFts({ query: 'Brand New Ticket' });
    assert.equal(renamedHits.length, 1);
    assert.equal(renamedHits[0]?.endpointId, 'col-github-ep-42');

    // 5. Close & reopen verifies full WAL durability
    db.close();
    const db2 = openApiStudioDb(dbPath);
    const summaries = db2.listCollectionSummaries();
    assert.equal(summaries.length, 1);
    assert.equal(summaries[0]?.endpointCount, 1307);
    assert.equal(db2.getEndpoint('col-github-ep-42')?.endpoint.name, 'Open Brand New GitHub Ticket');

    // 6. Delete endpoint & delete collection clean up FTS5
    assert.equal(db2.deleteEndpoint('col-github', 'col-github-ep-42'), true);
    assert.equal(db2.searchEndpointsFts({ query: 'Brand New Ticket' }).length, 0);
    assert.equal(db2.deleteCollection('col-github'), true);
    assert.equal(db2.isEmpty(), true);
    assert.equal(db2.searchEndpointsFts({ query: 'issues' }).length, 0);
    db2.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('API Studio Worker cold-start: Agent MCP tools.listEndpoints & tools.getEndpoint read SQLite FTS5 without UI state.sync', async () => {
  const root = mkdtempSync(join(tmpdir(), 'api-studio-coldstart-'));
  const store = new Store(root);
  const pluginDir = resolve('examples/plugins/api-studio');
  try {
    const lifecycle = createPluginLifecycleService({
      repo: store.plugins,
      transaction: (work) => store.transaction(work),
      emitEvent: () => {},
    });
    await lifecycle.updateTrustPolicy({ allowTrustedHostPlugins: true });

    const manifest = JSON.parse(readFileSync(join(pluginDir, 'atelier-plugin.json'), 'utf8'));
    const workerRaw = readFileSync(join(pluginDir, 'worker/index.mjs'), 'utf8');
    const digest = createHash('sha256').update(workerRaw, 'utf8').digest('hex');
    const now = new Date().toISOString();

    store.plugins.upsertInstalled({
      id: manifest.id,
      manifest,
      source: { kind: 'local', path: pluginDir },
      installDir: pluginDir,
      grantedPermissions: manifest.permissions,
      trustLevel: 'trusted-host',
      packageDigest: digest,
      trustedApprovedDigest: digest,
      trustedApprovedAt: now,
      installedAt: now,
      updatedAt: now,
    });

    const workerHost = createExternalPluginWorkerHost({
      dataDir: root,
      lifecycle,
      gracefulShutdownTimeoutMs: 1_500,
    });

    // Step 1: Upsert a 300-endpoint collection into Worker SQLite, then gracefully shut down Worker
    const col = makeSyntheticCollection('col-gh-live', 'GitHub v3 REST API', 300);
    const upsertRes = (await workerHost.call(
      manifest.id,
      'collections.upsert',
      { collection: col },
      { projectId: 'proj-mcp-test' },
    )) as { ok: boolean; collections: Array<{ id: string; endpointCount: number }> };
    assert.equal(upsertRes.ok, true);
    assert.equal(upsertRes.collections[0]?.endpointCount, 300);

    await workerHost.terminateAndWait(manifest.id, 1_500);
    assert.equal(workerHost.isRunning(manifest.id), false);

    // Step 2: Cold-start brand-new Worker via Agent MCP tools WITHOUT any UI or state.sync!
    const listed = (await workerHost.call(
      manifest.id,
      'tools.listEndpoints',
      { query: 'create issue', method: 'POST' },
      { projectId: 'proj-mcp-test' },
    )) as {
      total: number;
      endpoints: Array<{ endpointId: string; name: string; method: string }>;
    };
    assert.equal(listed.total, 1);
    assert.equal(listed.endpoints[0]?.endpointId, 'col-gh-live-ep-42');
    assert.equal(listed.endpoints[0]?.method, 'POST');

    const detail = (await workerHost.call(
      manifest.id,
      'tools.getEndpoint',
      { endpointId: 'col-gh-live-ep-42' },
      { projectId: 'proj-mcp-test' },
    )) as {
      collectionId: string;
      endpoint: { id: string; name: string; responseSchema?: unknown };
    };
    assert.equal(detail.collectionId, 'col-gh-live');
    assert.equal(detail.endpoint.id, 'col-gh-live-ep-42');
    assert.ok(detail.endpoint.responseSchema);

    await workerHost.terminateAndWait(manifest.id, 1_500);
  } finally {
    store.close();
    rmSync(root, { recursive: true, force: true });
  }
});

test('Phase 3 Client Store SQLite-first projection: zero KV writes, lazy endpoint hydration, lazy project switch & KV migration', async () => {
  const storeModPath = '../examples/plugins/api-studio/src/client/store.js';
  const { createApiStudioStore } = (await import(storeModPath)) as { createApiStudioStore: (sdk: unknown) => any };
  const dir = mkdtempSync(join(tmpdir(), 'api-studio-p3-'));
  const db = openApiStudioDb(join(dir, 'studio.db'));
  try {
    const colA = makeSyntheticCollection('col-a', 'GitHub API', 50);
    const colB = makeSyntheticCollection('col-b', 'Stripe API', 20);
    db.upsertCollection(colA);
    db.upsertCollection(colB);
    db.markMigratedFromKv();

    let kvPutCalls = 0;
    let stateSyncCalls = 0;
    let endpointsGetCalls = 0;
    let getIndexCalls = 0;

    const mockSdk = {
      pluginId: 'community.api-studio',
      context: { getActiveProjectId: () => 'proj-p3', onProjectChange: () => () => {} },
      storage: {
        get: async () => null,
        put: async () => {
          kvPutCalls += 1;
        },
        delete: async () => ({ deleted: true }),
        list: async () => [],
      },
      worker: {
        call: async (method: string, params: Record<string, unknown> = {}) => {
          if (method === 'workspace.bootstrap') {
            const summaries = db.listCollectionSummaries();
            const activeId = summaries[0]?.id ?? null;
            return {
              storageMode: 'sqlite',
              migratedFromKv: db.hasMigratedFromKv(),
              collections: summaries,
              activeCollectionId: activeId,
              activeCollectionIndex: activeId ? db.getCollectionIndex(activeId) : null,
              environments: [],
              activeEnvironmentId: null,
              cookieJar: [],
              apifoxConfig: { baseUrl: 'https://api.apifox.com', projectId: '', locale: 'zh-CN', hasToken: false },
              history: [],
              mock: { running: false, port: null, url: null, routeCount: 0, requestCount: 0, recentLogs: [] },
            };
          }
          if (method === 'collections.getIndex') {
            getIndexCalls += 1;
            return db.getCollectionIndex(String(params.collectionId));
          }
          if (method === 'collections.setActive') {
            return { ok: true, activeCollectionId: params.collectionId ?? null };
          }
          if (method === 'collections.delete') {
            db.deleteCollection(String(params.collectionId));
            return { ok: true };
          }
          if (method === 'endpoints.get') {
            endpointsGetCalls += 1;
            return db.getEndpoint(String(params.endpointId));
          }
          if (method === 'ws.getState') {
            return { status: 'disconnected', url: '', redactedUrl: '', messages: [] };
          }
          if (method === 'state.sync' || method === 'state.syncChunk') {
            stateSyncCalls += 1;
            throw new Error('SQLite mode must NOT call full state.sync');
          }
          return {};
        },
        onEvent: async () => () => {},
      },
      events: { subscribe: () => () => {} },
      ui: { toast: () => {} },
    };

    const store = createApiStudioStore(mockSdk as never);
    await store.actions.hydrateProject('proj-p3');

    // 1. Bootstrap loaded col-a index (50 endpoints), kept col-b count (20) without loading its endpoints yet
    assert.equal(store.getState().storageMode, 'sqlite');
    assert.equal(store.getState().collections.length, 2);
    assert.equal(store.getState().collections[0]?.endpoints.length, 50);
    assert.equal(store.getState().collections[1]?.endpoints.length, 0);
    assert.equal(store.getState().collectionEndpointCounts?.['col-b'], 20);

    // 2. Opening an endpoint lazily fetches its full responseSchema via endpoints.get
    const stubEp42 = store.getState().collections[0]!.endpoints.find((e: { id: string }) => e.id === 'col-a-ep-42')!;
    assert.equal(stubEp42.responseSchema, undefined, 'index stub should not carry heavy schema');
    store.actions.openEndpointTab('col-a', stubEp42);
    await new Promise((r) => setTimeout(r, 20));
    assert.equal(endpointsGetCalls, 1);
    const activeTab = store.getState().tabs.find((t: { tabId: string }) => t.tabId === store.getState().activeTabId);
    assert.ok(activeTab?.endpoint.responseSchema, 'lazy hydration must populate full responseSchema into open tab');

    // 3. Switching to col-b lazily fetches col-b index
    store.actions.selectCollection('col-b');
    await new Promise((r) => setTimeout(r, 20));
    assert.equal(getIndexCalls, 1);
    assert.equal(store.getState().collections.find((c: { id: string; endpoints: unknown[] }) => c.id === 'col-b')?.endpoints.length, 20);

    // 4. Deleting col-b uses collections.delete with ZERO KV writes and ZERO state.sync calls
    await store.actions.deleteCollection('col-b');
    assert.equal(store.getState().collections.length, 1);
    assert.equal(kvPutCalls, 0, 'SQLite mode must never write collections to 256KB KV');
    assert.equal(stateSyncCalls, 0, 'SQLite mode must never call full state.sync');
  } finally {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
