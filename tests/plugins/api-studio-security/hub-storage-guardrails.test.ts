/**
 * @file API Studio 契约护栏、官方 Hub 压力导入、虚拟侧边栏与分片存储单测。
 * @implementation 从原 api-studio-ssrf-and-security.test.ts 按主题拆分，覆盖 RPC/CSS 契约护栏、Hub 模板缓存与体积上限、千级端点虚拟列表以及分片 KV/HTTP 同步持久化。
 * @updated 2027-01-02T06:52:00+00:00
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import test from 'node:test';
import { createEmptyEndpoint } from '../../../examples/plugins/api-studio/src/shared/types.js';
import { loadCreateApiStudioStore, requireDefined } from './helpers.js';

test('Guardrail Contract: every client sdk.worker.call() has a matching worker/index.ts RPC handler', () => {
  const clientDir = join(process.cwd(), 'examples/plugins/api-studio/src/client');
  const workerSrc = readFileSync(
    join(process.cwd(), 'examples/plugins/api-studio/src/worker/index.ts'),
    'utf8',
  );
  const workerCases = new Set<string>();
  for (const m of workerSrc.matchAll(/case\s+'([^']+)'\s*:/gu)) {
    if (m[1]) workerCases.add(m[1]);
  }

  const walk = (dir: string): string[] => {
    const out: string[] = [];
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) out.push(...walk(full));
      else if (entry.name.endsWith('.ts') || entry.name.endsWith('.tsx')) out.push(full);
    }
    return out;
  };

  const missing: string[] = [];
  let checkedCount = 0;
  for (const file of walk(clientDir)) {
    const src = readFileSync(file, 'utf8');
    for (const m of src.matchAll(/sdk\.worker\.call(?:<[^>]*>)?\(\s*'([^']+)'/gu)) {
      const method = m[1];
      if (!method) continue;
      checkedCount += 1;
      if (!workerCases.has(method)) {
        missing.push(`${method} (${file})`);
      }
    }
  }
  assert.ok(checkedCount >= 20, `expected >= 20 worker RPC call sites, found ${checkedCount}`);
  assert.deepEqual(missing, [], `Client calls missing in worker/index.ts: ${missing.join(', ')}`);
});

test('Guardrail Contract: all JSX .as-* classNames and styles.css var(--*) tokens are defined', () => {
  const clientDir = join(process.cwd(), 'examples/plugins/api-studio/src/client');
  const stylesDir = join(clientDir, 'styles');
  const stylesSrc = readdirSync(stylesDir)
    .filter((f) => f.endsWith('.css'))
    .sort()
    .map((f) => readFileSync(join(stylesDir, f), 'utf8'))
    .join('\n');

  // 1. CSS classes
  const definedClasses = new Set<string>();
  for (const m of stylesSrc.matchAll(/\.(as-[a-zA-Z0-9_-]+)/gu)) {
    if (m[1]) definedClasses.add(m[1]);
  }
  const walkTsx = (dir: string): string[] => {
    const out: string[] = [];
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) out.push(...walkTsx(full));
      else if (entry.name.endsWith('.tsx')) out.push(full);
    }
    return out;
  };
  const missingClasses: string[] = [];
  for (const file of walkTsx(clientDir)) {
    const src = readFileSync(file, 'utf8');
    for (const m of src.matchAll(/className\s*=\s*(?:"([^"]*)"|\{`([^`]*)`\})/gu)) {
      const raw = (m[1] ?? m[2] ?? '').replace(/\$\{[^}]*\}/gu, ' ');
      for (const token of raw.split(/\s+/u)) {
        if (token.startsWith('as-') && !token.endsWith('-') && !definedClasses.has(token)) {
          missingClasses.push(`.${token} (${file})`);
        }
      }
    }
  }
  assert.deepEqual(
    missingClasses,
    [],
    `Undefined .as-* classes in JSX: ${missingClasses.join(', ')}`,
  );

  // 2. CSS custom properties (only host --ui-*, --font-*, --radius*, or locally defined)
  const definedVars = new Set<string>();
  for (const m of stylesSrc.matchAll(/(--[a-zA-Z0-9_-]+)\s*:/gu)) {
    if (m[1]) definedVars.add(m[1]);
  }
  const unknownVars: string[] = [];
  for (const m of stylesSrc.matchAll(/var\(\s*(--[a-zA-Z0-9_-]+)/gu)) {
    const v = m[1];
    if (!v) continue;
    if (
      !definedVars.has(v) &&
      !v.startsWith('--ui-') &&
      !v.startsWith('--font-') &&
      !v.startsWith('--radius')
    ) {
      unknownVars.push(v);
    }
  }
  assert.deepEqual(
    [...new Set(unknownVars)],
    [],
    `Undefined non-host CSS variables in styles.css: ${[...new Set(unknownVars)].join(', ')}`,
  );
});

test('P4-01: Official Hub templates catalog, 12 MiB cap, cache LRU/TTL, and 1,000+ endpoint stress import', async () => {
  const { API_HUB_TEMPLATES, findHubTemplateById } =
    await import('../../../examples/plugins/api-studio/src/shared/hub-templates.js');
  const { createOfficialHubSpecCache, fetchRemoteSpecSafely, MAX_OFFICIAL_HUB_SPEC_BYTES } =
    await import('../../../examples/plugins/api-studio/src/worker/http-executor.js');
  const { validateRequestUrlSafety } =
    await import('../../../examples/plugins/api-studio/src/shared/ssrf.js');
  const { autoImportSpec } =
    await import('../../../examples/plugins/api-studio/src/shared/importers.js');

  // 1. Catalog contract: verified HTTPS officialSpecUrl on core public APIs
  const withOfficial = API_HUB_TEMPLATES.filter((t) => Boolean(t.officialSpecUrl));
  assert.ok(withOfficial.length >= 4, 'Expected at least 4 templates with officialSpecUrl');
  for (const tpl of withOfficial) {
    assert.equal(findHubTemplateById(tpl.id)?.id, tpl.id);
    const officialSpecUrl = requireDefined(tpl.officialSpecUrl, `${tpl.id}.officialSpecUrl`);
    assert.ok(officialSpecUrl.startsWith('https://'), `${tpl.id} must use https://`);
    assert.ok(tpl.officialEndpointEstimate, `${tpl.id} should declare officialEndpointEstimate`);
    const safety = validateRequestUrlSafety(officialSpecUrl, { blockCloudMetadata: true });
    assert.equal(safety.allowed, true, `${tpl.id} officialSpecUrl should pass URL safety check`);
  }
  assert.equal(findHubTemplateById(''), undefined);
  assert.equal(findHubTemplateById('non-existent-template'), undefined);

  // 2. fetchRemoteSpecSafely: supports >5 MiB up to 12 MiB when requested, fast-fails >12 MiB Content-Length
  assert.equal(MAX_OFFICIAL_HUB_SPEC_BYTES, 25 * 1024 * 1024);
  const sixMbPayload =
    '{"openapi":"3.1.0","info":{"title":"Large"},"paths":{}}' + ' '.repeat(6 * 1024 * 1024);
  const fetched6Mb = await fetchRemoteSpecSafely({
    url: 'https://raw.githubusercontent.com/openai/openai-openapi/main/openapi.json',
    maxBytes: MAX_OFFICIAL_HUB_SPEC_BYTES,
    dnsLookup: async () => [{ address: '185.199.108.133', family: 4 }],
    fetchImpl: async () =>
      new Response(sixMbPayload, {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
  });
  assert.ok(fetched6Mb.sizeBytes > 6 * 1024 * 1024);

  // Default 2 MiB limit still rejects 6 MiB payload
  await assert.rejects(
    () =>
      fetchRemoteSpecSafely({
        url: 'https://raw.githubusercontent.com/openai/openai-openapi/main/openapi.json',
        dnsLookup: async () => [{ address: '185.199.108.133', family: 4 }],
        fetchImpl: async () =>
          new Response(sixMbPayload, {
            status: 200,
            headers: { 'content-type': 'application/json' },
          }),
      }),
    /size safety limit/i,
  );

  // Fast-fail Content-Length > 12 MiB cancels body stream immediately
  let streamCancelled = false;
  await assert.rejects(
    () =>
      fetchRemoteSpecSafely({
        url: 'https://raw.githubusercontent.com/github/rest-api-description/main/descriptions/api.github.com/api.github.com.json',
        maxBytes: MAX_OFFICIAL_HUB_SPEC_BYTES,
        dnsLookup: async () => [{ address: '185.199.108.133', family: 4 }],
        fetchImpl: async () =>
          new Response(
            new ReadableStream({
              start() {},
              cancel() {
                streamCancelled = true;
              },
            }),
            {
              status: 200,
              headers: { 'content-length': String(MAX_OFFICIAL_HUB_SPEC_BYTES + 1024) },
            },
          ),
      }),
    /25 MB size safety limit/i,
  );
  assert.equal(streamCancelled, true, 'Content-Length fast-fail should cancel oversized stream');

  // 3. Official Hub Spec Cache: TTL expiry + LRU eviction
  const cache = createOfficialHubSpecCache({ ttlMs: 5_000, maxEntries: 2 });
  cache.set('openai-chat', { text: '{}', finalUrl: 'https://a', sizeBytes: 2 }, 1_000);
  cache.set('github-rest', { text: '{}', finalUrl: 'https://b', sizeBytes: 2 }, 1_500);
  assert.equal(cache.size(), 2);
  // Access openai-chat so github-rest becomes LRU
  assert.ok(cache.get('openai-chat', 2_000));
  cache.set('stripe-payments', { text: '{}', finalUrl: 'https://c', sizeBytes: 2 }, 2_500);
  assert.equal(cache.size(), 2);
  assert.equal(cache.get('github-rest', 2_600), null, 'LRU entry should be evicted');
  assert.ok(cache.get('openai-chat', 2_600), 'Recently used entry should stay cached');
  assert.equal(cache.get('openai-chat', 7_000), null, 'Expired entry should be evicted on TTL');

  // Expired entries are purged on set() before evicting live entries
  const cache2 = createOfficialHubSpecCache({ ttlMs: 5_000, maxEntries: 2 });
  cache2.set('live-older', { text: '{}', finalUrl: 'https://live', sizeBytes: 2 }, 3_000);
  cache2.set('expired-newer', { text: '{}', finalUrl: 'https://exp', sizeBytes: 2 }, 1_000);
  cache2.set('brand-new', { text: '{}', finalUrl: 'https://new', sizeBytes: 2 }, 6_500);
  assert.ok(
    cache2.get('live-older', 6_600),
    'Live entry must not be evicted when another entry is already expired',
  );
  assert.equal(cache2.get('expired-newer', 6_600), null, 'Expired entry should be purged on set()');

  // Chunked stream without Content-Length exceeding 12 MiB still rejects via readBodyCapped
  await assert.rejects(
    () =>
      fetchRemoteSpecSafely({
        url: 'https://raw.githubusercontent.com/github/rest-api-description/main/descriptions/api.github.com/api.github.com.json',
        maxBytes: MAX_OFFICIAL_HUB_SPEC_BYTES,
        dnsLookup: async () => [{ address: '185.199.108.133', family: 4 }],
        fetchImpl: async () => {
          const chunk = new Uint8Array(1024 * 1024).fill(65);
          let sent = 0;
          return new Response(
            new ReadableStream({
              pull(controller) {
                if (sent < 26) {
                  sent += 1;
                  controller.enqueue(chunk);
                } else {
                  controller.close();
                }
              },
            }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          );
        },
      }),
    /25 MB size safety limit/i,
  );

  // 4. Stress test: 1,050 synthetic endpoints across 35 tags
  const paths: Record<string, unknown> = {};
  for (let i = 0; i < 1050; i += 1) {
    const tag = `TagGroup-${String(i % 35).padStart(2, '0')}`;
    paths[`/v1/resources/${i}`] = {
      get: {
        tags: [tag],
        summary: `Get resource ${i}`,
        responses: { '200': { description: 'OK' } },
      },
    };
  }
  const t0 = Date.now();
  const parsed = autoImportSpec(
    JSON.stringify({
      openapi: '3.1.0',
      info: { title: 'Synthetic Large Official Spec', version: '2026-01-01' },
      servers: [{ url: 'https://api.example.com' }],
      paths,
    }),
    'api-hub-official:github-rest',
  );
  const elapsedMs = Date.now() - t0;
  assert.equal(parsed.kind, 'openapi');
  assert.equal(parsed.collection.endpoints.length, 1050);
  assert.equal(parsed.collection.folders.length, 35);
  assert.ok(elapsedMs < 3000, `1,050-endpoint OpenAPI import took too long: ${elapsedMs}ms`);
});

test('P4-01: store.ts importHubOfficialSpec success and failure isolation', async () => {
  const createApiStudioStore = await loadCreateApiStudioStore();
  const existingEp = {
    id: 'ep-existing',
    name: 'Existing Endpoint',
    method: 'GET',
    url: 'https://api.local.test/health',
    params: [],
    headers: [],
    body: { mode: 'none' },
    auth: { type: 'none' },
    extractors: [],
    assertions: [],
    createdAt: '2026-12-19T00:00:00.000Z',
    updatedAt: '2026-12-19T00:00:00.000Z',
  };
  const existingCol = {
    id: 'col-existing',
    name: 'Local Collection',
    folders: [],
    endpoints: [existingEp],
    createdAt: '2026-12-19T00:00:00.000Z',
    updatedAt: '2026-12-19T00:00:00.000Z',
  };
  const importedEp = {
    ...existingEp,
    id: 'ep-gh-1',
    name: 'List Repositories',
    url: 'https://api.github.com/user/repos',
  };
  const importedCol = {
    id: 'col-gh',
    name: 'GitHub REST API',
    source: {
      kind: 'openapi',
      origin: 'api-hub-official:github-rest',
      syncedAt: '2026-12-19T00:00:00.000Z',
    },
    folders: [{ id: 'fld-repos', name: 'repos', parentId: null }],
    endpoints: [importedEp],
    createdAt: '2026-12-19T00:00:00.000Z',
    updatedAt: '2026-12-19T00:00:00.000Z',
  };

  let shouldFail = true;
  let persistedCount = 0;
  const mockSdk = {
    context: { getActiveProjectId: () => 'proj-p4-test' },
    storage: {
      get: async () => ({
        collections: [existingCol],
        environments: [],
        activeEnvId: null,
        history: [],
        cookies: [],
      }),
      put: async () => {
        persistedCount += 1;
      },
    },
    worker: {
      call: async (method: string, payload: unknown): Promise<unknown> => {
        if (method === 'state.sync' || method === 'state.replace' || method === 'state.hydrate') {
          return {
            collections: [existingCol],
            environments: [],
            activeEnvId: null,
            history: [],
            cookies: [],
            cliTools: [],
            mockState: { running: false, port: 0, baseUrl: '', routeCount: 0 },
          };
        }
        if (method === 'hub.importOfficialSpec') {
          if (shouldFail) {
            throw new Error('Timed out after 15000ms fetching remote spec.');
          }
          assert.equal((payload as { templateId?: string } | undefined)?.templateId, 'github-rest');
          return {
            kind: 'openapi',
            templateId: 'github-rest',
            collectionId: importedCol.id,
            collectionName: importedCol.name,
            added: 1,
            updated: 0,
            endpointCount: 1,
            folderCount: 1,
            finalUrl:
              'https://raw.githubusercontent.com/github/rest-api-description/main/descriptions/api.github.com/api.github.com.json',
            sizeBytes: 1200,
            cached: false,
            snapshot: {
              collections: [existingCol, importedCol],
              environments: [],
              activeEnvId: null,
              history: [],
              cookies: [],
              cliTools: [],
              mockState: { running: false, port: 0, baseUrl: '', routeCount: 0 },
            },
          };
        }
        throw new Error(`Unexpected worker call: ${method}`);
      },
    },
    events: { subscribe: () => () => {} },
    ui: { toast: () => {} },
  };

  const store = createApiStudioStore(mockSdk);
  await store.actions.createNewCollection('Local Collection');
  const colsBefore = store.getState().collections.length;
  const persistedBeforeFail = persistedCount;

  // Failure path: must reject cleanly without mutating collections or persisting
  await assert.rejects(() => store.actions.importHubOfficialSpec('github-rest'), /Timed out/);
  assert.equal(store.getState().collections.length, colsBefore);
  assert.equal(persistedCount, persistedBeforeFail);

  // Success path: applies snapshot, persists, opens first endpoint in doc mode
  shouldFail = false;
  const res = await store.actions.importHubOfficialSpec('github-rest');
  assert.equal(res.endpointCount, 1);
  assert.equal(res.folderCount, 1);
  assert.equal(store.getState().collections.length, 2);
  assert.equal(persistedCount, persistedBeforeFail + 1);
  assert.equal(store.getState().viewMode, 'doc');
  assert.equal(store.getState().tryItDrawerOpen, true);
  assert.equal(
    store.getState().tabs.some((t: { endpoint: { id: string } }) => t.endpoint.id === 'ep-gh-1'),
    true,
  );

  // Stale-project guard: if projectId changes while official spec is in flight, snapshot must not overwrite new project
  const slowFetchGate: { resolve?: () => void } = {};
  const origCall = mockSdk.worker.call;
  mockSdk.worker.call = async (method: string, payload: unknown): Promise<unknown> => {
    if (method === 'hub.importOfficialSpec') {
      await new Promise<void>((r) => {
        slowFetchGate.resolve = r;
      });
      return origCall(method, payload);
    }
    return origCall(method, payload);
  };
  const persistedBeforeSwitch = persistedCount;
  const slowPromise = store.actions.importHubOfficialSpec('github-rest');
  // Simulate project switch while request is in flight
  await store.actions.hydrateProject('proj-other');
  requireDefined(slowFetchGate.resolve, 'resolveSlowFetch')();
  await slowPromise;
  assert.equal(store.getState().projectId, 'proj-other');
  assert.equal(
    persistedCount,
    persistedBeforeSwitch,
    'Stale project response must not persist over new project',
  );
});

test('P4-02: sidebar-virtual O(N) 1,200-endpoint flattening, filtering, collapse, and virtual window clamping', async () => {
  const {
    buildSidebarFlatRows,
    computeVirtualWindow,
    SIDEBAR_ROW_HEIGHT,
    SIDEBAR_VIRTUALIZE_THRESHOLD,
  } = await import('../../../examples/plugins/api-studio/src/shared/sidebar-virtual.js');

  const folders = Array.from({ length: 40 }, (_, i) => ({
    id: `fld-${i}`,
    name: `Group ${i}`,
    parentId: null,
  }));
  const endpoints = Array.from({ length: 1200 }, (_, i) => ({
    id: `ep-${i}`,
    name: i === 777 ? 'Searchable Special Endpoint' : `Endpoint ${i}`,
    method: (i % 5 === 0 ? 'POST' : 'GET') as 'GET' | 'POST',
    url: `https://api.example.com/v1/items/${i}`,
    folderId: i < 1180 ? `fld-${i % 40}` : i === 1199 ? 'fld-orphan-missing' : null,
    params: [],
    headers: [],
    body: { mode: 'none' as const, content: '' },
    auth: { type: 'none' as const },
    extractions: [],
    assertions: [],
    docMeta: {
      tags: [`tag-${i % 40}`],
      deprecated: i % 100 === 0,
    },
    cases:
      i === 0
        ? [
            {
              id: 'case-1',
              name: 'Happy Case',
              params: [],
              headers: [],
              body: { mode: 'none' as const, content: '' },
              assertions: [],
              createdAt: '2026-12-19T00:00:00.000Z',
              updatedAt: '2026-12-19T00:00:00.000Z',
            },
          ]
        : [],
    createdAt: '2026-12-19T00:00:00.000Z',
    updatedAt: '2026-12-19T00:00:00.000Z',
  }));
  const col = {
    id: 'col-big',
    name: 'Big Official API',
    folders,
    endpoints,
    createdAt: '2026-12-19T00:00:00.000Z',
    updatedAt: '2026-12-19T00:00:00.000Z',
  };

  // 1. Full 1,200-endpoint flattening performance & exact row count (1 col + 40 folders + 1200 eps + 1 expanded case = 1242)
  const t0 = Date.now();
  const full = buildSidebarFlatRows([col], {
    keyword: '',
    methodFilter: 'ALL',
    deprecatedFilter: 'all',
    collapsedCols: {},
    collapsedFolders: {},
    expandedCaseEndpoints: { 'ep-0': true },
  });
  const flattenMs = Date.now() - t0;
  assert.equal(full.totalMatchedEndpoints, 1200);
  assert.equal(full.rows.length, 1242);
  assert.ok(flattenMs < 200, `Flattening 1,200 endpoints should be fast, took ${flattenMs}ms`);
  // Orphan folderId falls back to root depth 1
  const orphanRow = full.rows.find((r) => r.kind === 'endpoint' && r.endpoint.id === 'ep-1199');
  assert.equal(orphanRow?.depth, 1);

  // 2. Folder collapse & collection collapse hide descendants cleanly
  const fldCollapsed = buildSidebarFlatRows([col], {
    keyword: '',
    methodFilter: 'ALL',
    deprecatedFilter: 'all',
    collapsedCols: {},
    collapsedFolders: { 'fld-0': true },
    expandedCaseEndpoints: { 'ep-0': true },
  });
  assert.ok(fldCollapsed.rows.length < full.rows.length);
  assert.equal(
    fldCollapsed.rows.some((r) => r.kind === 'endpoint' && r.endpoint.folderId === 'fld-0'),
    false,
  );
  const colCollapsed = buildSidebarFlatRows([col], {
    keyword: '',
    methodFilter: 'ALL',
    deprecatedFilter: 'all',
    collapsedCols: { 'col-big': true },
    collapsedFolders: {},
    expandedCaseEndpoints: {},
  });
  assert.equal(
    colCollapsed.rows.length,
    1,
    'Collapsed collection should render only its header row',
  );
  assert.equal(colCollapsed.rows[0]?.kind, 'collection');

  // 3. Keyword + method + deprecated filtering hides empty folders & empty collections
  const filtered = buildSidebarFlatRows([col], {
    keyword: 'searchable special',
    methodFilter: 'GET',
    deprecatedFilter: 'hide',
    collapsedCols: {},
    collapsedFolders: {},
    expandedCaseEndpoints: {},
  });
  assert.equal(filtered.totalMatchedEndpoints, 1);
  assert.equal(
    filtered.rows.length,
    3,
    'Should contain 1 collection + 1 matching folder + 1 matching endpoint',
  );
  const matchedFolder = filtered.rows[1];
  assert.equal(matchedFolder?.kind, 'folder');
  if (matchedFolder?.kind === 'folder') {
    assert.equal(
      matchedFolder.displayCount,
      1,
      'Filtered folder displayCount must reflect matched count',
    );
  }

  const noMatch = buildSidebarFlatRows([col], {
    keyword: '__does_not_exist__',
    methodFilter: 'ALL',
    deprecatedFilter: 'all',
    collapsedCols: {},
    collapsedFolders: {},
    expandedCaseEndpoints: {},
  });
  assert.equal(noMatch.totalMatchedEndpoints, 0);
  assert.equal(noMatch.rows.length, 0, 'Empty collection under active filter must be hidden');

  // 3b. Nested parentId folders with recursive counts & cycle guard
  const nestedCol = {
    ...col,
    id: 'col-nested',
    folders: [
      { id: 'f-parent', name: 'Parent', parentId: null },
      { id: 'f-child', name: 'Child', parentId: 'f-parent' },
      { id: 'f-cyc-a', name: 'CycleA', parentId: 'f-cyc-b' },
      { id: 'f-cyc-b', name: 'CycleB', parentId: 'f-cyc-a' },
    ],
    endpoints: [
      { ...requireDefined(endpoints[1]), id: 'ep-nested-1', folderId: 'f-child' },
      { ...requireDefined(endpoints[2]), id: 'ep-cyc-1', folderId: 'f-cyc-a' },
    ],
  };
  const nestedOpen = buildSidebarFlatRows([nestedCol], {
    keyword: '',
    methodFilter: 'ALL',
    deprecatedFilter: 'all',
    collapsedCols: {},
    collapsedFolders: {},
    expandedCaseEndpoints: {},
  });
  const parentRow = nestedOpen.rows.find((r) => r.kind === 'folder' && r.folder.id === 'f-parent');
  const childRow = nestedOpen.rows.find((r) => r.kind === 'folder' && r.folder.id === 'f-child');
  assert.equal(parentRow?.depth, 1);
  assert.equal(childRow?.depth, 2);
  if (parentRow?.kind === 'folder') {
    assert.equal(
      parentRow.displayCount,
      1,
      'Parent folder count should aggregate nested child endpoints',
    );
  }
  const nestedParentCollapsed = buildSidebarFlatRows([nestedCol], {
    keyword: '',
    methodFilter: 'ALL',
    deprecatedFilter: 'all',
    collapsedCols: {},
    collapsedFolders: { 'f-parent': true },
    expandedCaseEndpoints: {},
  });
  assert.equal(
    nestedParentCollapsed.rows.some((r) => r.kind === 'folder' && r.folder.id === 'f-child'),
    false,
    'Collapsing parent folder must hide nested child folders',
  );

  // 4. Virtual window math: below threshold, exact threshold, negative scroll / zero viewport, overscroll clamp
  const smallWin = computeVirtualWindow({
    totalCount: SIDEBAR_VIRTUALIZE_THRESHOLD - 1,
    scrollTop: 0,
    viewportHeight: 480,
  });
  assert.equal(smallWin.virtualized, false);
  assert.equal(smallWin.startIndex, 0);
  assert.equal(smallWin.endIndex, SIDEBAR_VIRTUALIZE_THRESHOLD - 1);

  const exactThresholdWin = computeVirtualWindow({
    totalCount: SIDEBAR_VIRTUALIZE_THRESHOLD,
    scrollTop: -50,
    viewportHeight: 0,
  });
  assert.equal(exactThresholdWin.virtualized, true);
  assert.equal(exactThresholdWin.startIndex, 0);
  assert.ok(
    exactThresholdWin.endIndex > 0 && exactThresholdWin.endIndex <= SIDEBAR_VIRTUALIZE_THRESHOLD,
  );

  const midWin = computeVirtualWindow({
    totalCount: full.rows.length,
    scrollTop: 14_000,
    viewportHeight: 480,
  });
  assert.equal(midWin.virtualized, true);
  assert.equal(midWin.totalHeight, full.rows.length * SIDEBAR_ROW_HEIGHT);
  assert.equal(midWin.offsetY, midWin.startIndex * SIDEBAR_ROW_HEIGHT);
  assert.ok(midWin.endIndex - midWin.startIndex <= 45, 'Rendered DOM slice must stay small');

  const clampedWin = computeVirtualWindow({
    totalCount: 200,
    scrollTop: 999_999,
    viewportHeight: 480,
  });
  assert.equal(clampedWin.virtualized, true);
  assert.ok(clampedWin.startIndex < clampedWin.endIndex);
  assert.equal(clampedWin.endIndex, 200);
});

test('Project Switcher & Hub Hardening: 25 MiB cap, cache byte-budget eviction, omitCollectionHeader, and deleteCollection lifecycle', async () => {
  const { createOfficialHubSpecCache } =
    await import('../../../examples/plugins/api-studio/src/worker/http-executor.js');
  const { buildSidebarFlatRows } =
    await import('../../../examples/plugins/api-studio/src/shared/sidebar-virtual.js');
  const createApiStudioStore = await loadCreateApiStudioStore();

  // 1. Cache byte-budget eviction prevents memory bloat when caching multiple large official specs
  const byteCache = createOfficialHubSpecCache({
    ttlMs: 60_000,
    maxEntries: 4,
    maxTotalBytes: 20_000,
  });
  byteCache.set('spec-a', { text: 'a', finalUrl: 'https://a', sizeBytes: 12_000 }, 1000);
  byteCache.set('spec-b', { text: 'b', finalUrl: 'https://b', sizeBytes: 12_000 }, 1100);
  assert.equal(
    byteCache.size(),
    1,
    'Adding 12KB entry over 20KB byte budget must evict oldest entry',
  );
  assert.equal(byteCache.get('spec-a', 1200), null);
  assert.ok(byteCache.get('spec-b', 1200));
  // Single entry larger than maxTotalBytes is safely skipped without clearing existing live entries
  byteCache.set('spec-huge', { text: 'h', finalUrl: 'https://h', sizeBytes: 25_000 }, 1300);
  assert.equal(byteCache.get('spec-huge', 1400), null);
  assert.ok(byteCache.get('spec-b', 1400));

  // 2. omitCollectionHeader renders folders & root endpoints at depth 0 without collection wrapper row
  const col = {
    id: 'col-single',
    name: 'OpenAI API',
    folders: [{ id: 'fld-chat', name: 'Chat', parentId: null }],
    endpoints: [
      createEmptyEndpoint({ id: 'ep-1', name: 'Create Chat', folderId: 'fld-chat' }),
      createEmptyEndpoint({ id: 'ep-2', name: 'Health', folderId: null }),
    ],
    createdAt: '2026-12-19T00:00:00.000Z',
    updatedAt: '2026-12-19T00:00:00.000Z',
  };
  const singleFlat = buildSidebarFlatRows([col], {
    keyword: '',
    methodFilter: 'ALL',
    deprecatedFilter: 'all',
    collapsedCols: { 'col-single': true },
    collapsedFolders: {},
    expandedCaseEndpoints: {},
    omitCollectionHeader: true,
  });
  assert.equal(
    singleFlat.rows.some((r) => r.kind === 'collection'),
    false,
  );
  assert.equal(singleFlat.rows[0]?.kind, 'folder');
  assert.equal(singleFlat.rows[0]?.depth, 0);
  assert.equal(singleFlat.rows[1]?.kind, 'endpoint');
  assert.equal(singleFlat.rows[1]?.depth, 1);
  assert.equal(singleFlat.rows[2]?.kind, 'endpoint');
  assert.equal(singleFlat.rows[2]?.depth, 0);

  // 3. store.ts selectCollection & deleteCollection prune tabs and update activeCollectionId cleanly
  let persistedCols: unknown[] = [];
  const mockSdk = {
    context: { getActiveProjectId: () => 'proj-switch' },
    storage: {
      get: async () => null,
      put: async (_k: string, val: { collections?: unknown[] }) => {
        persistedCols = val.collections ?? [];
      },
    },
    worker: {
      call: async (_method: string, payload?: { collections?: unknown[] }) => {
        if (payload?.collections) {
          persistedCols = payload.collections;
        }
        return {
          collections: persistedCols,
          environments: [],
          activeEnvId: null,
          history: [],
          cookies: [],
          cliTools: [],
          mock: { running: false, port: 0, baseUrl: null, routeCount: 0 },
        };
      },
    },
    events: { subscribe: () => () => {} },
    ui: { toast: () => {} },
  };

  const store = createApiStudioStore(mockSdk);
  await store.actions.createNewCollection('Alpha API');
  const alphaId = requireDefined(store.getState().activeCollectionId, 'alphaId');
  await store.actions.createNewEndpointInCollection(alphaId, null, { name: 'Alpha Ping' });
  await store.actions.createNewCollection('Beta API');
  const betaId = requireDefined(store.getState().activeCollectionId, 'betaId');
  assert.notEqual(alphaId, betaId);
  assert.equal(store.getState().activeCollectionId, betaId);

  store.actions.selectCollection(alphaId);
  assert.equal(store.getState().activeCollectionId, alphaId);

  await store.actions.deleteCollection(alphaId);
  assert.equal(store.getState().collections.length, 1);
  assert.equal(
    store.getState().activeCollectionId,
    betaId,
    'deleting active collection must select next remaining collection',
  );
  assert.equal(
    store.getState().tabs.some((t: { collectionId: string | null }) => t.collectionId === alphaId),
    false,
    'deleting collection must close all tabs belonging to it',
  );
  assert.ok(store.getState().tabs.length >= 1, 'at least one scratch tab must remain open');

  await store.actions.deleteCollection(betaId);
  assert.equal(store.getState().collections.length, 0);
  assert.equal(store.getState().activeCollectionId, null);
});

test('Chunked Storage & Worker Sync: persists and rehydrates >500KB collections under strict 256KB KV and 1.5MB HTTP limits', async () => {
  const { buildCollectionChunkKey, splitStringForJsonStorage, utf8ByteLength } =
    await import('../../../examples/plugins/api-studio/src/shared/storage-chunks.js');
  const createApiStudioStore = await loadCreateApiStudioStore();

  // 1. UTF-8 & surrogate-pair safe splitting strictly respects JSON byte limit
  const emojiRich = '你好🚀API_Studio_测试_'.repeat(300);
  const split = splitStringForJsonStorage(emojiRich, 1024);
  assert.ok(split.length > 5);
  assert.equal(split.join(''), emojiRich, 'joined chunks must losslessly equal original string');
  for (const part of split) {
    assert.ok(
      utf8ByteLength(JSON.stringify(part)) <= 1024,
      'each chunk must stay within JSON byte limit',
    );
  }
  const keyA = buildCollectionChunkKey('col:github/v3', 0);
  assert.match(keyA, /^[a-zA-Z0-9][a-zA-Z0-9._:-]*$/);

  // 2. End-to-end store persistence + hydration with a >700KB collection enforcing 256KB per-key & 1.5MB RPC limits
  const kv = new Map<string, unknown>();
  const syncChunks = new Map<string, string[]>();
  let workerCollections: unknown[] = [];
  let syncChunkCalls = 0;

  const bigEndpoints = Array.from({ length: 450 }, (_, i) =>
    createEmptyEndpoint({
      id: `ep-big-${i}`,
      name: `GitHub Operation ${i}`,
      url: `https://api.github.com/repos/{owner}/{repo}/items/${i}`,
      description: 'D'.repeat(1600),
    }),
  );
  const bigCol = {
    id: 'col-github-full',
    name: 'GitHub v3 REST API',
    folders: [],
    endpoints: bigEndpoints,
    source: { kind: 'openapi' as const, origin: 'api-hub-official:github-rest' },
    updatedAt: '2026-12-19T00:00:00.000Z',
  };
  assert.ok(
    utf8ByteLength(JSON.stringify([bigCol])) > 700 * 1024,
    'synthetic collection should exceed 700KB',
  );

  const toasts: Array<{ message: string; tone?: string }> = [];
  const makeSdk = () => ({
    context: { getActiveProjectId: () => 'proj-big-kv' },
    storage: {
      get: async (key: string, scope = 'global') => {
        const k = `${scope}::${key}`;
        return kv.has(k) ? { key, scope, value: kv.get(k) } : null;
      },
      put: async (key: string, value: unknown, scope = 'global') => {
        const serialized = JSON.stringify(value ?? null);
        if (Buffer.byteLength(serialized, 'utf8') > 256 * 1024) {
          throw new Error('请求体过大 / 单条存储数据超过 256KB 上限');
        }
        kv.set(`${scope}::${key}`, value);
        return { key, scope, value };
      },
      delete: async (key: string, scope = 'global') => {
        const existed = kv.delete(`${scope}::${key}`);
        return { deleted: existed };
      },
    },
    worker: {
      call: async (method: string, payload: Record<string, unknown>) => {
        const bodyBytes = Buffer.byteLength(JSON.stringify(payload ?? {}), 'utf8');
        if (bodyBytes > 1_500_000) {
          throw new Error('请求体过大。');
        }
        if (method === 'state.syncChunk') {
          syncChunkCalls += 1;
          const sid = String(payload.syncId);
          const arr = syncChunks.get(sid) ?? new Array<string>(Number(payload.total));
          arr[Number(payload.index)] = String(payload.data);
          syncChunks.set(sid, arr);
          return { ok: true };
        }
        if (method === 'state.sync') {
          if (typeof payload.syncId === 'string') {
            const arr = syncChunks.get(payload.syncId) ?? [];
            workerCollections = JSON.parse(arr.join('')) as unknown[];
            syncChunks.delete(payload.syncId);
          } else if (Array.isArray(payload.collections)) {
            workerCollections = payload.collections;
          }
          return {
            collections: workerCollections,
            environments: [],
            activeEnvId: null,
            history: [],
            cookies: [],
            cliTools: [],
            mock: { running: false, port: 0, baseUrl: null, routeCount: 0 },
          };
        }
        if (method === 'hub.importOfficialSpec') {
          workerCollections = [bigCol];
          return {
            kind: 'openapi',
            templateId: 'github-rest',
            collectionId: bigCol.id,
            collectionName: bigCol.name,
            added: bigEndpoints.length,
            updated: 0,
            endpointCount: bigEndpoints.length,
            folderCount: 0,
            finalUrl:
              'https://raw.githubusercontent.com/github/rest-api-description/main/descriptions/api.github.com/api.github.com.json',
            sizeBytes: 15_000_000,
            cached: false,
            snapshot: {
              collections: [bigCol],
              environments: [],
              activeEnvId: null,
              history: [],
              cookies: [],
              cliTools: [],
              mock: { running: false, port: 0, baseUrl: null, routeCount: 0 },
            },
          };
        }
        return {};
      },
      onEvent: async () => () => {},
    },
    events: { subscribe: () => () => {} },
    ui: {
      toast: (t: { message: string; tone?: string }) => {
        toasts.push(t);
      },
    },
  });

  // Import big collection -> must persist via chunks with ZERO storage save errors
  const store1 = createApiStudioStore(makeSdk());
  await store1.actions.importHubOfficialSpec('github-rest');
  assert.equal(
    toasts.some((t) => t.message.includes('storage save failed')),
    false,
    'chunked persistence must not trigger storage save failed toast',
  );
  const storedState = kv.get('project:proj-big-kv::api-studio:state:v1') as {
    collectionManifest?: Array<{ id: string; chunkCount: number }>;
  };
  assert.ok(
    Array.isArray(storedState?.collectionManifest) && storedState.collectionManifest.length === 1,
  );
  assert.ok(
    requireDefined(storedState.collectionManifest[0]).chunkCount >= 4,
    'large collection should be split into >= 4 chunks',
  );

  // Rehydrate fresh store instance -> must reassemble chunks AND sync via state.syncChunk
  const store2 = createApiStudioStore(makeSdk());
  await store2.actions.hydrateProject('proj-big-kv');
  assert.equal(store2.getState().collections.length, 1);
  assert.equal(store2.getState().collections[0]?.endpoints.length, 450);
  assert.ok(
    syncChunkCalls >= 2,
    'large collection hydration must use chunked worker state.syncChunk',
  );

  // Deleting collection must clean up stale chunk keys in KV
  await store2.actions.deleteCollection(bigCol.id);
  const remainingChunkKeys = Array.from(kv.keys()).filter((k) => k.includes('::col.'));
  assert.equal(
    remainingChunkKeys.length,
    0,
    'deleting collection must clean up its storage chunks',
  );
});
