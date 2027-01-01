/**
 * @file 验证 Wave 3 T09 api-studio 全链路 SSRF 加固、Pinned DNS、Apifox 同步、SQLite 边界与 HostBridge 清理的回归单测。
 * @implementation 覆盖 IPv4-translated/compatible/NAT64/6to4 拦截、默认 blockCloudMetadata=true、单次 pinned DNS 消除 TOCTOU、3xx body cancel 与跨源自定义 apikey 剥离、Apifox 重定向禁透传 Authorization、SQLite DDL 失败关闭句柄/跨集合 schemas_fts 清理/纯标点 LIKE 降级/历史 rowid DESC 排序及 HostBridge 超时与断开清理。
 * @updated 2026-12-26T00:25:00-06:00
 */
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import {
  isBlockedIpAddress,
  validateRequestUrlSafety,
} from '../../examples/plugins/api-studio/src/shared/ssrf.js';
import {
  MAX_HISTORY_ENTRIES,
  type ApiCollection,
  type ApiEndpoint,
  type HistoryEntry,
} from '../../examples/plugins/api-studio/src/shared/types.js';
import { syncApifoxProject } from '../../examples/plugins/api-studio/src/worker/apifox-sync.js';
import { createHostBridge } from '../../examples/plugins/api-studio/src/worker/host-bridge.js';
import {
  executeHttpRequest,
  fetchRemoteSpecSafely,
  type DnsLookupFn,
  type SecretResolver,
} from '../../examples/plugins/api-studio/src/worker/http-executor.js';
import { fetchOAuth2Token } from '../../examples/plugins/api-studio/src/worker/oauth2-service.js';
import { openApiStudioDb } from '../../examples/plugins/api-studio/src/worker/storage/sqlite-store.js';

const NOOP_SECRETS: SecretResolver = {
  async getEnvSecret() {
    return null;
  },
  async setEnvSecret() {
    /* noop */
  },
};

function makeEndpoint(overrides: Partial<ApiEndpoint> = {}): ApiEndpoint {
  return {
    id: 'ep-t09',
    name: 'T09 Test',
    method: 'GET',
    url: 'https://api.example.com/data',
    params: [],
    headers: [],
    auth: { type: 'none' },
    body: { mode: 'none', content: '' },
    extractions: [],
    assertions: [],
    updatedAt: '2026-12-26T00:00:00.000Z',
    ...overrides,
  };
}

async function withLocalServer(
  handler: http.RequestListener,
  fn: (port: number) => Promise<void>,
): Promise<void> {
  const server = http.createServer(handler);
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      server.off('error', reject);
      resolve();
    });
  });
  const addr = server.address() as AddressInfo;
  try {
    await fn(addr.port);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

test('T09 SSRF: blocks IPv4-translated, IPv4-compatible, NAT64, 6to4, octal/shorthand IPv4, and .metadata.goog', () => {
  const blockedUrls = [
    // IPv4-translated IPv6 ::ffff:0:0:0/96
    'http://[::ffff:0:169.254.169.254]/latest/meta-data/',
    'http://[::ffff:0:a9fe:a9fe]/latest/meta-data/',
    'http://[::ffff:0:100.100.100.200]/latest/meta-data/',
    // IPv4-compatible IPv6 ::/96
    'http://[::169.254.169.254]/latest/meta-data/',
    'http://[::a9fe:a9fe]/latest/meta-data/',
    'http://[::100.100.100.200]/latest/meta-data/',
    // NAT64 well-known 64:ff9b::/96 & local-use 64:ff9b:1::/48
    'http://[64:ff9b::169.254.169.254]/latest/meta-data/',
    'http://[64:ff9b::a9fe:a9fe]/latest/meta-data/',
    'http://[64:ff9b:1::169.254.169.254]/latest/meta-data/',
    'http://[64:ff9b::100.100.100.200]/latest/meta-data/',
    // 6to4 2002::/16
    'http://[2002:a9fe:a9fe::1]/latest/meta-data/',
    'http://[2002:6464:64c8::1]/latest/meta-data/',
    // Octal / hex / shorthand IPv4
    'http://0251.0376.0251.0376/latest/meta-data/',
    'http://169.254.43518/latest/meta-data/',
    // Subdomain of metadata.goog
    'http://compute.metadata.goog/computeMetadata/v1/',
  ];

  for (const url of blockedUrls) {
    const res = validateRequestUrlSafety(url);
    assert.equal(res.allowed, false, `Expected SSRF guard to block ${url}`);
  }

  // Direct IP checks (used for DNS resolution records)
  const blockedIps = [
    '::ffff:0:169.254.169.254',
    '::ffff:0:a9fe:a9fe',
    '::169.254.169.254',
    '::a9fe:a9fe',
    '64:ff9b::169.254.169.254',
    '64:ff9b:1::a9fe:a9fe',
    '2002:a9fe:a9fe::1',
    '2002:6464:64c8::1',
    '0251.0376.0251.0376',
    '169.254.43518',
  ];
  for (const ip of blockedIps) {
    assert.equal(isBlockedIpAddress(ip), true, `Expected isBlockedIpAddress to block ${ip}`);
  }

  // Allowed loopback / local-dev / public addresses
  const allowedUrls = [
    'http://127.0.0.1:8080/health',
    'http://localhost:3000/api',
    'http://[::1]:3000/api',
    'https://api.example.com/v1/users',
    'http://192.168.1.25:8080/status',
  ];
  for (const url of allowedUrls) {
    const res = validateRequestUrlSafety(url);
    assert.equal(res.allowed, true, `Expected SSRF guard to allow ${url}`);
  }
  assert.equal(isBlockedIpAddress('::1'), false);
  assert.equal(isBlockedIpAddress('::'), false);
  assert.equal(isBlockedIpAddress('127.0.0.1'), false);
  assert.equal(isBlockedIpAddress('93.184.216.34'), false);
});

test('T09 SSRF: executeHttpRequest defaults blockCloudMetadata to true', async () => {
  let fetchCalled = false;
  const mockFetch: typeof fetch = async () => {
    fetchCalled = true;
    return new Response('should-not-run', { status: 200 });
  };

  const result = await executeHttpRequest({
    endpoint: makeEndpoint({ url: 'http://169.254.169.254/latest/meta-data/' }),
    environment: null,
    secrets: NOOP_SECRETS,
    fetchImpl: mockFetch,
  });

  assert.equal(
    fetchCalled,
    false,
    'fetchImpl must not be called for blocked metadata URL by default',
  );
  assert.equal(result.response.ok, false);
  assert.equal(result.response.statusText, 'Blocked');
  assert.match(result.response.error ?? '', /Blocked SSRF/i);
});

test('T09 Pinned DNS: executeHttpRequest resolves DNS once (eliminates TOCTOU) and blocks rebinding IP at connect time', async () => {
  let serverHits = 0;
  await withLocalServer(
    (_req, res) => {
      serverHits += 1;
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true }));
    },
    async (port) => {
      // Case 1: Single DNS lookup pinned to TCP socket (second call would return metadata IP if TOCTOU existed)
      let lookupCalls = 0;
      const toctouDnsLookup: DnsLookupFn = async () => {
        lookupCalls += 1;
        if (lookupCalls === 1) {
          return [{ address: '127.0.0.1', family: 4 }];
        }
        return [{ address: '169.254.169.254', family: 4 }];
      };

      const okRes = await executeHttpRequest({
        endpoint: makeEndpoint({ url: `http://pinned-once.test:${port}/ok` }),
        environment: null,
        secrets: NOOP_SECRETS,
        dnsLookup: toctouDnsLookup,
      });

      assert.equal(
        okRes.response.ok,
        true,
        `Expected pinned request to succeed, got error: ${okRes.response.error}`,
      );
      assert.equal(okRes.response.status, 200);
      assert.equal(
        lookupCalls,
        1,
        'DNS lookup must be called exactly once per connection (no double-resolution TOCTOU)',
      );
      assert.equal(serverHits, 1);

      // Case 2: DNS resolves to NAT64 metadata IP -> blocked before any socket connects
      const blockedDnsLookup: DnsLookupFn = async () => [
        { address: '64:ff9b::169.254.169.254', family: 6 },
      ];
      const blockedRes = await executeHttpRequest({
        endpoint: makeEndpoint({ url: `http://rebind-blocked.test:${port}/secret` }),
        environment: null,
        secrets: NOOP_SECRETS,
        dnsLookup: blockedDnsLookup,
      });

      assert.equal(blockedRes.response.ok, false);
      assert.equal(blockedRes.response.statusText, 'Blocked');
      assert.match(blockedRes.response.error ?? '', /Blocked SSRF/i);
      assert.equal(
        serverHits,
        1,
        'Local server must not receive any request when DNS resolves to blocked IP',
      );
    },
  );
});

test('T09 Pinned DNS: fetchRemoteSpecSafely and fetchOAuth2Token resolve DNS once without TOCTOU', async () => {
  await withLocalServer(
    (req, res) => {
      if (req.url === '/spec.json') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            openapi: '3.0.0',
            info: { title: 'Test', version: '1.0.0' },
            paths: {},
          }),
        );
        return;
      }
      if (req.url === '/oauth/token') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            access_token: 'tok-pinned-123',
            token_type: 'Bearer',
            expires_in: 3600,
          }),
        );
        return;
      }
      res.writeHead(404);
      res.end();
    },
    async (port) => {
      let specLookupCalls = 0;
      const specDns: DnsLookupFn = async () => {
        specLookupCalls += 1;
        return specLookupCalls === 1
          ? [{ address: '127.0.0.1', family: 4 }]
          : [{ address: '169.254.169.254', family: 4 }];
      };
      const spec = await fetchRemoteSpecSafely({
        url: `http://spec-pinned.test:${port}/spec.json`,
        dnsLookup: specDns,
      });
      assert.match(spec.text, /"openapi"/);
      assert.equal(specLookupCalls, 1, 'fetchRemoteSpecSafely must call dnsLookup once per hop');

      let oauthLookupCalls = 0;
      const oauthDns: DnsLookupFn = async () => {
        oauthLookupCalls += 1;
        return oauthLookupCalls === 1
          ? [{ address: '127.0.0.1', family: 4 }]
          : [{ address: '169.254.169.254', family: 4 }];
      };
      const token = await fetchOAuth2Token({
        config: {
          type: 'oauth2',
          grantType: 'client_credentials',
          tokenUrl: `http://oauth-pinned.test:${port}/oauth/token`,
          clientId: 'cid',
          clientSecret: 'csec',
        },
        grantType: 'client_credentials',
        dnsLookup: oauthDns,
      });
      assert.equal(token.accessToken, 'tok-pinned-123');
      assert.equal(oauthLookupCalls, 1, 'fetchOAuth2Token must call dnsLookup once');
    },
  );
});

test('T09 3xx Redirect: cancels unread response body and strips cross-origin custom apikey header', async () => {
  let hop1BodyCancelled = false;
  const seenHeaders: Array<Record<string, string>> = [];

  const mockFetch: typeof fetch = async (input, init) => {
    const url =
      typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    const hdrs: Record<string, string> = {};
    if (init?.headers && typeof init.headers === 'object' && !Array.isArray(init.headers)) {
      for (const [k, v] of Object.entries(init.headers as Record<string, string>)) {
        hdrs[k.toLowerCase()] = v;
      }
    }
    seenHeaders.push(hdrs);

    if (url === 'https://origin-a.example.com/start') {
      const stream = new ReadableStream({
        start(controller) {
          controller.enqueue(new TextEncoder().encode('redirecting...'));
        },
        cancel() {
          hop1BodyCancelled = true;
        },
      });
      return new Response(stream, {
        status: 302,
        headers: { Location: 'https://origin-b.example.com/final' },
      });
    }
    return new Response(JSON.stringify({ done: true }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  };

  const result = await executeHttpRequest({
    endpoint: makeEndpoint({
      url: 'https://origin-a.example.com/start',
      auth: {
        type: 'apikey',
        key: 'X-Custom-Tenant-Key',
        value: 'super-secret-custom-key',
        in: 'header',
      },
      headers: [{ id: 'h1', key: 'X-Safe-Trace', value: 'trace-123', enabled: true }],
    }),
    environment: null,
    secrets: NOOP_SECRETS,
    fetchImpl: mockFetch,
    dnsLookup: async () => [{ address: '93.184.216.34', family: 4 }],
  });

  assert.equal(result.response.ok, true);
  assert.equal(hop1BodyCancelled, true, 'Unread 3xx redirect response body must be cancelled');
  assert.equal(seenHeaders.length, 2);
  assert.equal(seenHeaders[0]?.['x-custom-tenant-key'], 'super-secret-custom-key');
  assert.equal(
    seenHeaders[1]?.['x-custom-tenant-key'],
    undefined,
    'Custom apikey auth header must be stripped on cross-origin 3xx redirect',
  );
  assert.equal(
    seenHeaders[1]?.['x-safe-trace'],
    'trace-123',
    'Non-sensitive headers should be preserved',
  );
});

test('T09 Apifox Sync: blocks cloud metadata SSRF and never forwards Authorization on 3xx redirects', async () => {
  // 1. Direct cloud metadata URL blocked
  await assert.rejects(
    () =>
      syncApifoxProject({
        config: { projectId: '12345', baseUrl: 'http://169.254.169.254', hasToken: true },
        token: 'apifox-secret-token',
        existingCollections: [],
      }),
    /Blocked SSRF/i,
  );

  // 2. 3xx redirect strips Authorization (even same-origin) and cancels unread body
  let redirectBodyCancelled = false;
  const authHeadersSeen: Array<string | undefined> = [];
  const mockFetch: typeof fetch = async (input, init) => {
    const url =
      typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    const headers = (init?.headers ?? {}) as Record<string, string>;
    const authVal = Object.entries(headers).find(([k]) => k.toLowerCase() === 'authorization')?.[1];
    authHeadersSeen.push(authVal);

    if (url.includes('/export-openapi')) {
      const stream = new ReadableStream({
        start(controller) {
          controller.enqueue(new TextEncoder().encode('moved'));
        },
        cancel() {
          redirectBodyCancelled = true;
        },
      });
      return new Response(stream, {
        status: 307,
        headers: { Location: 'https://api.apifox.com/v1/redirected-export' },
      });
    }
    return new Response(
      JSON.stringify({
        openapi: '3.1.0',
        info: { title: 'Apifox Redirected', version: '1.0.0' },
        paths: { '/ping': { get: { summary: 'Ping' } } },
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } },
    );
  };

  const syncRes = await syncApifoxProject({
    config: { projectId: '999', baseUrl: 'https://api.apifox.com', hasToken: true },
    token: 'apifox-secret-token',
    existingCollections: [],
    fetchImpl: mockFetch,
    dnsLookup: async () => [{ address: '93.184.216.34', family: 4 }],
  });

  assert.equal(syncRes.totalEndpoints, 1);
  assert.equal(redirectBodyCancelled, true, 'Unread 3xx body must be cancelled in apifox-sync');
  assert.equal(authHeadersSeen[0], 'Bearer apifox-secret-token');
  assert.equal(
    authHeadersSeen[1],
    undefined,
    'Authorization header must NEVER be forwarded on redirect',
  );

  // 3. Redirect to cloud metadata blocked
  const ssrfRedirectFetch: typeof fetch = async () =>
    new Response('', {
      status: 302,
      headers: { Location: 'http://[64:ff9b::169.254.169.254]/latest/meta-data/' },
    });

  await assert.rejects(
    () =>
      syncApifoxProject({
        config: { projectId: '999', baseUrl: 'https://api.apifox.com', hasToken: true },
        token: 'apifox-secret-token',
        existingCollections: [],
        fetchImpl: ssrfRedirectFetch,
        dnsLookup: async () => [{ address: '93.184.216.34', family: 4 }],
      }),
    /Blocked SSRF/i,
  );
});

test('T09 SQLite Store: DDL failure closes DB handle cleanly', () => {
  const dir = mkdtempSync(join(tmpdir(), 'api-studio-t09-ddl-'));
  const dbPath = join(dir, 'corrupt-ddl.sqlite');
  try {
    // Create a view named `folders` (missing defaults_json) with user_version=0
    // so `ALTER TABLE folders ADD COLUMN defaults_json TEXT` fails during DDL init
    const setupDb = new DatabaseSync(dbPath);
    setupDb.exec('CREATE VIEW folders AS SELECT 1 AS id;');
    setupDb.close();

    const originalClose = DatabaseSync.prototype.close;
    let closeCalls = 0;
    DatabaseSync.prototype.close = function wrappedClose(this: DatabaseSync) {
      closeCalls += 1;
      return originalClose.call(this);
    };
    try {
      assert.throws(() => {
        openApiStudioDb(dbPath);
      }, /view|folders|defaults_json/i);
    } finally {
      DatabaseSync.prototype.close = originalClose;
    }
    assert.equal(closeCalls, 1, 'openApiStudioDb must close DatabaseSync handle when DDL fails');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('T09 SQLite Store: upsertCollectionInternal cleans orphan schemas_fts on cross-collection schema ID reuse', () => {
  const db = openApiStudioDb(':memory:');
  try {
    const colA: ApiCollection = {
      id: 'col-a',
      name: 'Collection A',
      folders: [],
      endpoints: [],
      schemas: [
        {
          id: 'shared-schema-id',
          collectionId: 'col-a',
          name: 'AlphaModel',
          description: 'unique_alpha_token_xyz',
          schema: { type: 'object' },
          updatedAt: '2026-12-26T00:00:00.000Z',
        },
      ],
      updatedAt: '2026-12-26T00:00:00.000Z',
    };
    const colB: ApiCollection = {
      id: 'col-b',
      name: 'Collection B',
      folders: [],
      endpoints: [],
      schemas: [
        {
          id: 'shared-schema-id',
          collectionId: 'col-b',
          name: 'BetaModel',
          description: 'unique_beta_token_xyz',
          schema: { type: 'object' },
          updatedAt: '2026-12-26T00:00:01.000Z',
        },
      ],
      updatedAt: '2026-12-26T00:00:01.000Z',
    };

    db.upsertCollection(colA);
    assert.equal(db.searchSchemasFts({ query: 'unique_alpha_token_xyz' }).length, 1);

    // Upserting colB with the same schema id replaces the row in `schemas` and must clean old `schemas_fts`
    db.upsertCollection(colB);
    assert.equal(
      db.searchSchemasFts({ query: 'unique_alpha_token_xyz' }).length,
      0,
      'Orphan schemas_fts row from replaced schema ID must be removed',
    );
    const betaHits = db.searchSchemasFts({ query: 'unique_beta_token_xyz' });
    assert.equal(betaHits.length, 1);
    assert.equal(betaHits[0]?.collectionId, 'col-b');
    assert.equal(betaHits[0]?.name, 'BetaModel');
  } finally {
    db.close();
  }
});

test('T09 SQLite Store: searchSchemasFts falls back to escaped LIKE for punctuation-only queries instead of returning all rows', () => {
  const db = openApiStudioDb(':memory:');
  try {
    db.upsertCollection({
      id: 'col-fts',
      name: 'FTS Col',
      folders: [],
      endpoints: [],
      schemas: [
        {
          id: 's-1',
          collectionId: 'col-fts',
          name: 'UserProfile',
          description: 'Standard user object',
          schema: { type: 'object' },
          updatedAt: '2026-12-26T00:00:00.000Z',
        },
        {
          id: 's-2',
          collectionId: 'col-fts',
          name: 'DividerSpec',
          description: 'Uses --- separator',
          schema: { type: 'object' },
          updatedAt: '2026-12-26T00:00:00.000Z',
        },
      ],
      updatedAt: '2026-12-26T00:00:00.000Z',
    });

    // Empty query returns all schemas
    assert.equal(db.searchSchemasFts({ query: '' }).length, 2);

    // Punctuation-only query with no match must return 0 (NOT all 2 schemas)
    assert.equal(db.searchSchemasFts({ query: '!!!' }).length, 0);
    assert.equal(db.searchSchemasFts({ query: '%%%' }).length, 0);
    assert.equal(db.searchSchemasFts({ query: '___' }).length, 0);

    // Punctuation-only query that matches a description returns only that matching schema
    const dashHits = db.searchSchemasFts({ query: '---' });
    assert.equal(dashHits.length, 1);
    assert.equal(dashHits[0]?.schemaId, 's-2');
  } finally {
    db.close();
  }
});

test('T09 SQLite Store: appendHistory breaks same-millisecond ties deterministically with rowid DESC', () => {
  const db = openApiStudioDb(':memory:');
  try {
    const fixedTs = '2026-12-26T00:00:00.000Z';
    const total = MAX_HISTORY_ENTRIES + 5;
    for (let i = 1; i <= total; i += 1) {
      const entry: HistoryEntry = {
        id: `hist-${String(i).padStart(3, '0')}`,
        endpointId: 'ep-1',
        endpointName: `Req ${i}`,
        method: 'GET',
        url: `https://api.example.com/items/${i}`,
        status: 200,
        ok: true,
        durationMs: 10,
        sizeBytes: 2,
        timestamp: fixedTs,
        requestSnapshot: {
          method: 'GET',
          url: `https://api.example.com/items/${i}`,
          headers: [],
          params: [],
          body: { mode: 'none', content: '' },
        },
        responseSummary: {
          status: 200,
          statusText: 'OK',
          headers: {},
          bodyPreview: '{}',
          assertionsPassed: 0,
          assertionsTotal: 0,
        },
      };
      db.appendHistory(entry);
    }

    const list = db.listHistory(MAX_HISTORY_ENTRIES);
    assert.equal(list.length, MAX_HISTORY_ENTRIES);
    // Most recently inserted entry must be retained and appear first
    assert.equal(list[0]?.id, `hist-${String(total).padStart(3, '0')}`);
    // Oldest 5 entries (hist-001 .. hist-005) must be evicted
    assert.equal(
      list.some((h) => h.id === 'hist-001'),
      false,
    );
    assert.equal(
      list.some((h) => h.id === 'hist-005'),
      false,
    );
    assert.equal(list[list.length - 1]?.id, 'hist-006');
  } finally {
    db.close();
  }
});

test('T09 HostBridge: pendingHostCalls rejects on timeout and cleans up on dispose/disconnect', async () => {
  // 1. Timeout rejection
  const sentMessages: unknown[] = [];
  const timeoutBridge = createHostBridge({
    timeoutMs: 40,
    send: (msg) => sentMessages.push(msg),
  });

  await assert.rejects(
    () => timeoutBridge.hostCall('credentials', 'get', { key: 'k1' }),
    /timed out/i,
  );
  assert.equal(sentMessages.length, 1);

  // 2. Disconnect / dispose rejection of in-flight calls
  const disconnectBridge = createHostBridge({
    timeoutMs: 10_000,
    send: () => {
      /* never replies */
    },
  });
  const pendingPromise = disconnectBridge.hostCall('credentials', 'get', { key: 'k2' });
  disconnectBridge.dispose('IPC disconnected');
  await assert.rejects(() => pendingPromise, /IPC disconnected/i);
});

test('T09 Review Regression: executeHttpRequest follows 3xx redirects over pinnedFetch when blockCloudMetadata=false and useCookieJar=false', async () => {
  await withLocalServer(
    (req, res) => {
      if (req.url === '/hop') {
        res.writeHead(302, { Location: '/target' });
        res.end('redirecting');
        return;
      }
      if (req.url === '/target') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ reached: true }));
        return;
      }
      res.writeHead(404);
      res.end();
    },
    async (port) => {
      const result = await executeHttpRequest({
        endpoint: makeEndpoint({
          url: `http://127.0.0.1:${port}/hop`,
          settings: { followRedirects: true, useCookieJar: false },
        }),
        environment: null,
        secrets: NOOP_SECRETS,
        blockCloudMetadata: false,
      });

      assert.equal(result.response.status, 200);
      assert.equal(result.response.ok, true);
      assert.match(result.response.body, /"reached":true/);
    },
  );
});

test('T09 Review Regression: pinnedFetch fails closed when dnsLookup rejects or returns empty records', async () => {
  const emptyRes = await executeHttpRequest({
    endpoint: makeEndpoint({ url: 'http://empty-dns.test/check' }),
    environment: null,
    secrets: NOOP_SECRETS,
    dnsLookup: async () => [],
  });
  assert.equal(emptyRes.response.ok, false);
  assert.match(emptyRes.response.error ?? '', /ENOTFOUND/i);

  const errRes = await executeHttpRequest({
    endpoint: makeEndpoint({ url: 'http://broken-dns.test/check' }),
    environment: null,
    secrets: NOOP_SECRETS,
    dnsLookup: async () => {
      throw new Error('DNS backend unreachable');
    },
  });
  assert.equal(errRes.response.ok, false);
  assert.match(errRes.response.error ?? '', /DNS backend unreachable/i);
});

test('T09 Review Regression: HostBridge cleans up pending entry when send() throws synchronously', async () => {
  const throwingBridge = createHostBridge({
    timeoutMs: 10_000,
    send: () => {
      throw new Error('ERR_IPC_CHANNEL_CLOSED');
    },
  });
  await assert.rejects(
    () => throwingBridge.hostCall('credentials', 'get', { key: 'k' }),
    /ERR_IPC_CHANNEL_CLOSED/,
  );
  // Dispose should be a clean no-op with zero dangling pending calls
  throwingBridge.dispose('cleanup');
});
