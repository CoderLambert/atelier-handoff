/**
 * @file API Studio Sprint 6 (P0) 端到端与契约测试：multipart/form-data & 二进制预览、集合/目录认证与公共参数继承、OAuth 2.0 (Client Credentials & PKCE)。
 * @implementation 覆盖真实本地 HTTP Server 上传/下载回环、SQLite v2->v3 迁移与持久化、SSRF 防护、PKCE 本地回调防 CSRF、凭据脱敏、i18n 对称性及 React SSR 渲染。
 * @updated 2026-12-19T22:45:00-08:00
 */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import http from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { DatabaseSync } from 'node:sqlite';
import {
  MAX_BINARY_RESPONSE_BYTES,
  MAX_UPLOAD_FILE_BYTES,
  type ApiCollection,
  type ApiEndpoint,
} from '../../examples/plugins/api-studio/src/shared/types.js';
import {
  countActiveInheritedDefaults,
  mergeEffectiveKeyValueRows,
  resolveEffectiveAuth,
  resolveInheritedRows,
  resolveScopeChain,
} from '../../examples/plugins/api-studio/src/shared/inheritance.js';
import {
  base64UrlEncode,
  buildOAuth2AuthorizeUrl,
  isOAuth2TokenExpired,
  parseOAuth2CallbackInput,
} from '../../examples/plugins/api-studio/src/shared/oauth2.js';
import { autoImportSpec } from '../../examples/plugins/api-studio/src/shared/importers.js';
import { buildRedactedCurl } from '../../examples/plugins/api-studio/src/shared/redaction.js';
import {
  buildHistoryEntry,
  executeHttpRequest,
  isBinaryContentType,
  parseContentDispositionFileName,
  type SecretResolver,
} from '../../examples/plugins/api-studio/src/worker/http-executor.js';
import {
  createPkceSessionManager,
  fetchOAuth2Token,
  generatePkcePair,
} from '../../examples/plugins/api-studio/src/worker/oauth2-service.js';
import {
  API_STUDIO_DB_SCHEMA_VERSION,
  openApiStudioDb,
} from '../../examples/plugins/api-studio/src/worker/storage/sqlite-store.js';
import { MESSAGES, createTranslator } from '../../examples/plugins/api-studio/src/client/i18n.js';
import { createApiStudioStore } from '../../examples/plugins/api-studio/src/client/store.js';
import { AuthConfigPanel } from '../../examples/plugins/api-studio/src/client/components/AuthConfigPanel.js';
import { ScopeDefaultsModal } from '../../examples/plugins/api-studio/src/client/components/ScopeDefaultsModal.js';
import { ResponseViewer } from '../../examples/plugins/api-studio/src/client/components/ResponseViewer.js';
import type { HostUiKit } from '../../examples/plugins/api-studio/src/client/components/ui-types.js';

function createEmptySecretResolver(overrides: Partial<SecretResolver> = {}): SecretResolver {
  return {
    async getEnvSecret() {
      return null;
    },
    async setEnvSecret() {},
    async getEndpointAuthSecret() {
      return null;
    },
    async getScopedAuthSecret() {
      return null;
    },
    async getOAuth2Token() {
      return null;
    },
    async setOAuth2Tokens() {},
    ...overrides,
  };
}

function makeBaseEndpoint(overrides: Partial<ApiEndpoint> = {}): ApiEndpoint {
  const now = new Date().toISOString();
  return {
    id: 'ep-p0-1',
    name: 'Test Endpoint',
    method: 'POST',
    url: 'http://127.0.0.1/test',
    params: [],
    headers: [],
    auth: { type: 'none' },
    body: { mode: 'none', content: '' },
    assertions: [],
    extractions: [],
    updatedAt: now,
    ...overrides,
  };
}

function startLocalServer(
  handler: http.RequestListener,
): Promise<{ server: http.Server; baseUrl: string; close: () => Promise<void> }> {
  return new Promise((resolve) => {
    const server = http.createServer(handler);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      if (!addr || typeof addr === 'string') throw new Error('Failed to bind local server');
      resolve({
        server,
        baseUrl: `http://127.0.0.1:${addr.port}`,
        close: () => new Promise<void>((res) => server.close(() => res())),
      });
    });
  });
}

function makeMockUiKit(): HostUiKit {
  const Button = (props: Record<string, unknown>) =>
    React.createElement('button', { type: 'button', ...props }, props.children as React.ReactNode);
  const Input = (props: Record<string, unknown>) => React.createElement('input', props);
  const Badge = (props: Record<string, unknown>) =>
    React.createElement('span', props, props.children as React.ReactNode);
  const Switch = (props: Record<string, unknown>) =>
    React.createElement('input', { type: 'checkbox', ...props });
  const Checkbox = (props: Record<string, unknown>) =>
    React.createElement('input', { type: 'checkbox', ...props });
  const Textarea = (props: Record<string, unknown>) => React.createElement('textarea', props);
  const CodeViewer = (props: Record<string, unknown>) =>
    React.createElement('pre', null, String(props.code ?? ''));
  const SchemaViewer = () => React.createElement('div', null, 'schema');
  return {
    Button,
    Input,
    Badge,
    Switch,
    Checkbox,
    Textarea,
    CodeViewer,
    SchemaViewer,
  } as unknown as HostUiKit;
}

test('P6-01: multipart/form-data upload, binary upload, 10MB guard, binary response preview & OpenAPI import', async () => {
  // 1. Live multipart & binary echo + binary PNG/PDF responses
  const pngBytes = Buffer.from([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x01, 0x02, 0x03, 0x04,
  ]);
  const pdfBytes = Buffer.from('%PDF-1.4\n%fake-pdf-body\n%%EOF', 'utf8');
  let lastUploadContentType = '';
  let lastUploadBody = Buffer.alloc(0);

  const { baseUrl, close } = await startLocalServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => chunks.push(c));
    req.on('end', () => {
      lastUploadContentType = String(req.headers['content-type'] ?? '');
      lastUploadBody = Buffer.concat(chunks);
      if (req.url === '/upload-multipart' || req.url === '/upload-binary') {
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ ok: true, size: lastUploadBody.length }));
        return;
      }
      if (req.url === '/download-png') {
        res.writeHead(200, {
          'content-type': 'image/png',
          'content-disposition': 'inline; filename="avatar.png"',
        });
        res.end(pngBytes);
        return;
      }
      if (req.url === '/download-pdf') {
        res.writeHead(200, {
          'content-type': 'application/pdf',
          'content-disposition': "attachment; filename*=UTF-8''quarterly%20report.pdf",
        });
        res.end(pdfBytes);
        return;
      }
      res.writeHead(404);
      res.end();
    });
  });

  try {
    // 1a. multipart/form-data with text + file
    const filePayload = Buffer.from('hello-file-content-123', 'utf8');
    const mpEndpoint = makeBaseEndpoint({
      url: `${baseUrl}/upload-multipart`,
      body: {
        mode: 'form-data',
        content: '',
        formDataRows: [
          { id: 'r1', key: 'caption', value: 'my-doc', fieldType: 'text', enabled: true },
          {
            id: 'r2',
            key: 'file',
            value: '',
            fieldType: 'file',
            fileName: 'note.txt',
            mimeType: 'text/plain',
            sizeBytes: filePayload.length,
            base64Data: filePayload.toString('base64'),
            enabled: true,
          },
        ],
      },
    });
    const mpRes = await executeHttpRequest({
      endpoint: mpEndpoint,
      environment: null,
      secrets: createEmptySecretResolver(),
    });
    assert.equal(mpRes.response.status, 200, `mpRes failed: ${mpRes.response.error ?? 'unknown'}`);
    assert.match(lastUploadContentType, /^multipart\/form-data; boundary=/i);
    const mpText = lastUploadBody.toString('utf8');
    assert.ok(mpText.includes('name="caption"'));
    assert.ok(mpText.includes('my-doc'));
    assert.ok(mpText.includes('filename="note.txt"'));
    assert.ok(mpText.includes('hello-file-content-123'));

    // History snapshot strips base64Data
    const histEntry = buildHistoryEntry(mpEndpoint, mpRes.response, []);
    assert.equal(histEntry.requestSnapshot.body.formDataRows?.[1]?.base64Data, undefined);

    // cURL uses -F and redacts secret text values
    const curlMp = buildRedactedCurl(mpEndpoint, mpEndpoint.url, ['secret-val']);
    assert.ok(curlMp.includes("-F 'caption=my-doc'"));
    assert.ok(curlMp.includes("-F 'file=@note.txt'"));

    // 1b. binary body upload
    const binBytes = Buffer.from([0xde, 0xad, 0xbe, 0xef, 0x42]);
    const binEndpoint = makeBaseEndpoint({
      url: `${baseUrl}/upload-binary`,
      body: {
        mode: 'binary',
        content: '',
        binary: {
          fileName: 'payload.bin',
          mimeType: 'application/octet-stream',
          sizeBytes: binBytes.length,
          base64Data: binBytes.toString('base64'),
        },
      },
    });
    const binRes = await executeHttpRequest({
      endpoint: binEndpoint,
      environment: null,
      secrets: createEmptySecretResolver(),
    });
    assert.equal(binRes.response.status, 200);
    assert.equal(lastUploadContentType, 'application/octet-stream');
    assert.deepEqual(lastUploadBody, binBytes);
    assert.ok(
      buildRedactedCurl(binEndpoint, binEndpoint.url, []).includes("--data-binary '@payload.bin'"),
    );
    const binHist = buildHistoryEntry(binEndpoint, binRes.response, []);
    assert.equal(binHist.requestSnapshot.body.binary?.base64Data, undefined);

    // 1c. 10 MB upload cap rejection
    const oversizedEndpoint = makeBaseEndpoint({
      url: `${baseUrl}/upload-binary`,
      body: {
        mode: 'binary',
        content: '',
        binary: {
          fileName: 'huge.bin',
          mimeType: 'application/octet-stream',
          sizeBytes: MAX_UPLOAD_FILE_BYTES + 1024,
          base64Data: Buffer.alloc(MAX_UPLOAD_FILE_BYTES + 64).toString('base64'),
        },
      },
    });
    const overRes = await executeHttpRequest({
      endpoint: oversizedEndpoint,
      environment: null,
      secrets: createEmptySecretResolver(),
    });
    assert.equal(overRes.response.status, null);
    assert.match(overRes.response.error ?? '', /10\s*MB/i);

    // 1d. Binary PNG & PDF responses
    const pngRes = await executeHttpRequest({
      endpoint: makeBaseEndpoint({ method: 'GET', url: `${baseUrl}/download-png` }),
      environment: null,
      secrets: createEmptySecretResolver(),
    });
    assert.equal(pngRes.response.isBinary, true);
    assert.equal(pngRes.response.fileName, 'avatar.png');
    assert.equal(pngRes.response.bodyBase64, pngBytes.toString('base64'));
    assert.equal(pngRes.response.sizeBytes, pngBytes.length);

    const pdfRes = await executeHttpRequest({
      endpoint: makeBaseEndpoint({ method: 'GET', url: `${baseUrl}/download-pdf` }),
      environment: null,
      secrets: createEmptySecretResolver(),
    });
    assert.equal(pdfRes.response.isBinary, true);
    assert.equal(pdfRes.response.fileName, 'quarterly report.pdf');
    assert.equal(pdfRes.response.bodyBase64, pdfBytes.toString('base64'));
  } finally {
    await close();
  }

  // 2. Binary helper checks
  assert.equal(isBinaryContentType('image/webp'), true);
  assert.equal(isBinaryContentType('application/pdf'), true);
  assert.equal(isBinaryContentType('application/json; charset=utf-8'), false);
  assert.equal(isBinaryContentType('image/svg+xml'), false);
  assert.equal(parseContentDispositionFileName('attachment; filename="test.zip"'), 'test.zip');
  assert.ok(MAX_BINARY_RESPONSE_BYTES === 2 * 1024 * 1024);

  // 3. OpenAPI 3.0 multipart/form-data & application/octet-stream import
  const openApiSpec = JSON.stringify({
    openapi: '3.0.3',
    info: { title: 'Files API', version: '1.0.0' },
    paths: {
      '/files/upload': {
        post: {
          summary: 'Upload file',
          requestBody: {
            content: {
              'multipart/form-data': {
                schema: {
                  type: 'object',
                  properties: {
                    title: { type: 'string', example: 'Invoice' },
                    document: { type: 'string', format: 'binary' },
                  },
                },
              },
            },
          },
          responses: { '200': { description: 'OK' } },
        },
      },
      '/files/raw': {
        put: {
          summary: 'Raw binary upload',
          requestBody: {
            content: {
              'application/octet-stream': {
                schema: { type: 'string', format: 'binary' },
              },
            },
          },
          responses: { '200': { description: 'OK' } },
        },
      },
    },
  });
  const imported = autoImportSpec(openApiSpec);
  assert.notEqual(imported.kind, 'curl');
  if (imported.kind === 'curl') throw new Error('expected collection');
  const uploadEp = imported.collection.endpoints.find((e) => e.url.includes('/files/upload'));
  const rawEp = imported.collection.endpoints.find((e) => e.url.includes('/files/raw'));
  assert.equal(uploadEp?.body.mode, 'form-data');
  assert.equal(uploadEp?.body.formDataRows?.find((r) => r.key === 'document')?.fieldType, 'file');
  assert.equal(uploadEp?.body.formDataRows?.find((r) => r.key === 'title')?.fieldType, 'text');
  assert.equal(rawEp?.body.mode, 'binary');
});

test('P6-02: Collection & folder auth/params inheritance, cycle guard, SQLite v2->v3 migration & execution', async () => {
  const now = new Date().toISOString();
  const collection: ApiCollection = {
    id: 'col-inh',
    name: 'Payments',
    defaults: {
      auth: { type: 'bearer', token: '', hasStoredSecret: true },
      headers: [
        { id: 'ch1', key: 'X-Tenant', value: 'acme', enabled: true },
        { id: 'ch2', key: 'X-Trace', value: 'col-trace', enabled: true },
      ],
      params: [{ id: 'cp1', key: 'api_ver', value: '2026', enabled: true }],
      cookies: [{ id: 'cc1', key: 'region', value: 'us', enabled: true }],
    },
    folders: [
      {
        id: 'f-root',
        name: 'v1',
        defaults: {
          headers: [{ id: 'fh1', key: 'X-Trace', value: 'folder-trace', enabled: true }],
        },
      },
      {
        id: 'f-leaf',
        name: 'invoices',
        parentId: 'f-root',
        defaults: {
          auth: { type: 'inherit' },
          params: [{ id: 'fp1', key: 'currency', value: 'USD', enabled: true }],
        },
      },
      // Cyclic folders to verify cycle guard
      { id: 'f-cyc-a', name: 'A', parentId: 'f-cyc-b' },
      { id: 'f-cyc-b', name: 'B', parentId: 'f-cyc-a' },
    ],
    endpoints: [],
    source: { kind: 'manual' },
    updatedAt: now,
  };

  // Cycle guard terminates
  const cycChain = resolveScopeChain(collection, 'f-cyc-a');
  assert.ok(cycChain.length <= 3);

  // Effective auth walks leafFolder(inherit) -> rootFolder(none/unset) -> collection(bearer)
  const ep = makeBaseEndpoint({
    id: 'ep-inh',
    method: 'GET',
    folderId: 'f-leaf',
    auth: { type: 'inherit' },
    headers: [{ id: 'eh1', key: 'X-Own', value: 'yes', enabled: true }],
    disabledInheritedHeaders: ['x-tenant'],
  });
  const effAuth = resolveEffectiveAuth(collection, ep);
  assert.equal(effAuth.auth.type, 'bearer');
  assert.equal(effAuth.source.kind, 'collection');
  assert.equal(effAuth.source.id, 'col-inh');

  // Inherited rows & merge (folder overrides collection, endpoint disables X-Tenant)
  const inheritedHeaders = resolveInheritedRows(collection, ep, 'headers');
  assert.equal(inheritedHeaders.find((r) => r.row.key === 'X-Tenant')?.disabledByEndpoint, true);
  assert.equal(inheritedHeaders.find((r) => r.row.key === 'X-Trace')?.row.value, 'folder-trace');
  const mergedHeaders = mergeEffectiveKeyValueRows(collection, ep, 'headers');
  assert.equal(
    mergedHeaders.find((r) => r.key === 'X-Tenant'),
    undefined,
  );
  assert.equal(mergedHeaders.find((r) => r.key === 'X-Trace')?.value, 'folder-trace');
  assert.equal(mergedHeaders.find((r) => r.key === 'X-Own')?.value, 'yes');
  const inhCount = countActiveInheritedDefaults(collection, 'f-leaf');
  assert.equal(inhCount.hasAuth, true);
  assert.equal(inhCount.headers, 2);
  assert.equal(inhCount.params, 2);
  assert.equal(inhCount.cookies, 1);

  // End-to-end execution applies inherited auth + headers + params + cookies
  let seenHeaders: http.IncomingHttpHeaders = {};
  let seenUrl = '';
  const { baseUrl, close } = await startLocalServer((req, res) => {
    seenHeaders = req.headers;
    seenUrl = req.url ?? '';
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ ok: true }));
  });
  try {
    const liveEp: ApiEndpoint = { ...ep, url: `${baseUrl}/invoices` };
    const result = await executeHttpRequest({
      endpoint: liveEp,
      collection,
      environment: null,
      secrets: createEmptySecretResolver({
        async getScopedAuthSecret(scopeKind, scopeId) {
          if (scopeKind === 'collection' && scopeId === 'col-inh') return 'col-bearer-secret-777';
          return null;
        },
      }),
    });
    assert.equal(result.response.status, 200);
    assert.equal(seenHeaders['authorization'], 'Bearer col-bearer-secret-777');
    assert.equal(seenHeaders['x-trace'], 'folder-trace');
    assert.equal(seenHeaders['x-tenant'], undefined);
    assert.match(String(seenHeaders['cookie'] ?? ''), /region=us/);
    assert.ok(seenUrl.includes('api_ver=2026'));
    assert.ok(seenUrl.includes('currency=USD'));
    // Secret must be redacted in actualRequest
    assert.ok(!JSON.stringify(result.response.actualRequest).includes('col-bearer-secret-777'));
  } finally {
    await close();
  }

  // SQLite v2 -> v3 migration & defaults persistence
  const dir = mkdtempSync(join(tmpdir(), 'api-studio-p0-sql-'));
  const dbPath = join(dir, 'studio.db');
  try {
    // Seed a v2 DB by creating with openApiStudioDb, removing defaults_json & setting schema_version='2'
    const initDb = openApiStudioDb(dbPath);
    initDb.close();
    const seed = new DatabaseSync(dbPath);
    seed.exec(`
      ALTER TABLE folders DROP COLUMN defaults_json;
      PRAGMA user_version = 2;
    `);
    seed.close();

    const db = openApiStudioDb(dbPath);
    assert.equal(API_STUDIO_DB_SCHEMA_VERSION, 3);
    db.upsertCollection(collection);
    const loaded = db.getCollectionIndex('col-inh');
    assert.equal(loaded?.collection.defaults?.auth?.type, 'bearer');
    assert.equal(loaded?.collection.defaults?.headers?.length, 2);
    assert.equal(
      loaded?.collection.folders.find((f) => f.id === 'f-root')?.defaults?.headers?.[0]?.value,
      'folder-trace',
    );
    db.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('P6-03: OAuth 2.0 PKCE S256, SSRF guard, client_credentials auto-fetch, auto-refresh & callback CSRF check', async () => {
  // 1. PKCE S256 math & authorize URL
  const pkce = generatePkcePair();
  const expectedChallenge = base64UrlEncode(
    createHash('sha256').update(pkce.codeVerifier).digest(),
  );
  assert.equal(pkce.codeChallenge, expectedChallenge);
  assert.ok(pkce.codeVerifier.length >= 32);

  const authUrl = buildOAuth2AuthorizeUrl(
    {
      authUrl: 'https://auth.example.com/authorize',
      clientId: 'client-123',
      scope: 'read write',
      usePkce: true,
    },
    {
      redirectUri: 'http://127.0.0.1:43210/callback',
      state: 'st-xyz',
      codeChallenge: pkce.codeChallenge,
    },
  );
  const parsedAuthUrl = new URL(authUrl);
  assert.equal(parsedAuthUrl.searchParams.get('response_type'), 'code');
  assert.equal(parsedAuthUrl.searchParams.get('code_challenge'), pkce.codeChallenge);
  assert.equal(parsedAuthUrl.searchParams.get('state'), 'st-xyz');

  assert.deepEqual(parseOAuth2CallbackInput('http://127.0.0.1:9999/cb?code=abc123&state=st-xyz'), {
    code: 'abc123',
    state: 'st-xyz',
  });
  assert.deepEqual(parseOAuth2CallbackInput('raw-code-999'), { code: 'raw-code-999' });
  assert.equal(isOAuth2TokenExpired(undefined), false);
  assert.equal(isOAuth2TokenExpired(new Date(Date.now() - 10_000).toISOString()), true);

  // 2. SSRF guard blocks cloud metadata on token endpoint
  await assert.rejects(
    () =>
      fetchOAuth2Token({
        config: {
          type: 'oauth2',
          grantType: 'client_credentials',
          tokenUrl: 'http://169.254.169.254/latest/meta-data/iam',
          clientId: 'c1',
          clientSecret: '',
        },
        grantType: 'client_credentials',
        clientSecret: 's1',
      }),
    /SSRF|blocked|private/i,
  );

  // 3. Live local OAuth2 token server + protected API endpoint (client_credentials + refresh_token)
  let tokenCallCount = 0;
  let lastGrantType = '';
  let lastApiAuthHeader = '';

  const { baseUrl, close } = await startLocalServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => chunks.push(c));
    req.on('end', () => {
      if (req.url === '/oauth/token') {
        tokenCallCount += 1;
        const form = new URLSearchParams(Buffer.concat(chunks).toString('utf8'));
        lastGrantType = form.get('grant_type') ?? '';
        const tok =
          lastGrantType === 'refresh_token'
            ? 'refreshed-oauth-token-999'
            : lastGrantType === 'authorization_code'
              ? 'pkce-oauth-token-555'
              : 'cc-oauth-token-111';
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(
          JSON.stringify({
            access_token: tok,
            token_type: 'Bearer',
            expires_in: 3600,
            refresh_token: 'refresh-tok-222',
            scope: 'api:read',
          }),
        );
        return;
      }
      if (req.url === '/api/protected') {
        lastApiAuthHeader = String(req.headers['authorization'] ?? '');
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ ok: true }));
        return;
      }
      res.writeHead(404);
      res.end();
    });
  });

  try {
    const tokenVault = new Map<string, string>();
    const secretResolver = createEmptySecretResolver({
      async getScopedAuthSecret(_kind, id) {
        return id === 'ep-oauth' ? 'my-client-secret-xyz' : null;
      },
      async getOAuth2Token(kind, id, slot) {
        return tokenVault.get(`${kind}:${id}:${slot}`) ?? null;
      },
      async setOAuth2Tokens(kind, id, tokens) {
        if (tokens.accessToken) tokenVault.set(`${kind}:${id}:access`, tokens.accessToken);
        if (tokens.refreshToken) tokenVault.set(`${kind}:${id}:refresh`, tokens.refreshToken);
      },
    });

    const oauthEp = makeBaseEndpoint({
      id: 'ep-oauth',
      method: 'GET',
      url: `${baseUrl}/api/protected`,
      auth: {
        type: 'oauth2',
        grantType: 'client_credentials',
        tokenUrl: `${baseUrl}/oauth/token`,
        clientId: 'client-app',
        clientSecret: '',
        scope: 'api:read',
        hasStoredSecret: true,
      },
    });

    // First call auto-fetches client_credentials token
    const r1 = await executeHttpRequest({
      endpoint: oauthEp,
      environment: null,
      secrets: secretResolver,
    });
    assert.equal(r1.response.status, 200);
    assert.equal(lastGrantType, 'client_credentials');
    assert.equal(lastApiAuthHeader, 'Bearer cc-oauth-token-111');
    assert.equal(tokenCallCount, 1);
    assert.ok(!JSON.stringify(r1.response.actualRequest).includes('cc-oauth-token-111'));

    // Second call with expired cached token auto-refreshes via refresh_token
    tokenVault.set('endpoint:ep-oauth:access', 'expired-old-token');
    tokenVault.set('endpoint:ep-oauth:refresh', 'refresh-tok-222');
    const expiredEp: ApiEndpoint = {
      ...oauthEp,
      auth: {
        ...oauthEp.auth,
        type: 'oauth2',
        grantType: 'client_credentials',
        tokenUrl: `${baseUrl}/oauth/token`,
        clientId: 'client-app',
        clientSecret: '',
        scope: 'api:read',
        hasStoredSecret: true,
        expiresAt: new Date(Date.now() - 60_000).toISOString(),
      },
    };
    const r2 = await executeHttpRequest({
      endpoint: expiredEp,
      environment: null,
      secrets: secretResolver,
    });
    assert.equal(r2.response.status, 200);
    assert.equal(lastGrantType, 'refresh_token');
    assert.equal(lastApiAuthHeader, 'Bearer refreshed-oauth-token-999');
    assert.ok(!JSON.stringify(r2.response.actualRequest).includes('refreshed-oauth-token-999'));

    // 4. PKCE local callback listener + CSRF state mismatch rejection
    const mgr = createPkceSessionManager();
    try {
      const pkceConfig = {
        type: 'oauth2' as const,
        grantType: 'authorization_code' as const,
        authUrl: 'https://auth.example.com/authorize',
        tokenUrl: `${baseUrl}/oauth/token`,
        clientId: 'pkce-client',
        clientSecret: '',
      };
      const started = await mgr.startSession(pkceConfig);
      assert.match(started.redirectUri, /^http:\/\/127\.0\.0\.1:\d+\/oauth2\/callback$/);
      const stateParam = new URL(started.authorizeUrl).searchParams.get('state')!;
      assert.ok(stateParam.length >= 16);

      // Mismatched state must be rejected with 400 (CSRF guard)
      const badCb = await fetch(`${started.redirectUri}?code=evil&state=wrong-state`);
      assert.equal(badCb.status, 400);

      // Valid state captures code & consumes for token exchange
      const goodCb = await fetch(
        `${started.redirectUri}?code=good-code-42&state=${encodeURIComponent(stateParam)}`,
      );
      assert.equal(goodCb.status, 200);
      const polled = mgr.getSessionStatus(started.sessionId);
      assert.equal(polled.found, true);
      assert.equal(polled.completed, true);
      assert.equal(polled.receivedCode, true);
      const consumed = mgr.consumeSession(started.sessionId);
      assert.equal(consumed.code, 'good-code-42');
      const exchanged = await fetchOAuth2Token({
        config: pkceConfig,
        grantType: 'authorization_code',
        code: consumed.code!,
        codeVerifier: consumed.codeVerifier,
        redirectUri: consumed.redirectUri,
      });
      assert.equal(exchanged.accessToken, 'pkce-oauth-token-555');
    } finally {
      mgr.disposeAll();
    }
  } finally {
    await close();
  }
});

test('P6 Static Contracts & UI: i18n zh/en symmetry, ScopeDefaults secret rollback & SSR render', async () => {
  // 1. i18n zh/en keys must be 100% symmetric
  const zhKeys = Object.keys(MESSAGES.zh).sort();
  const enKeys = Object.keys(MESSAGES.en).sort();
  assert.deepEqual(zhKeys, enKeys, 'MESSAGES.zh and .en keys must match identically');

  // 2. Store saveScopeDefaults secret write + rollback on vault error
  const savedScopedSecrets: Array<{ scopeKind: string; scopeId: string; value: string }> = [];
  let failSecret = false;
  const toasts: Array<{ message: string; tone?: string }> = [];
  const fakeSdk = {
    context: { getActiveProjectId: () => 'proj-p0' },
    storage: {
      async get() {
        return undefined;
      },
      async put() {},
    },
    worker: {
      async call(method: string, params: Record<string, unknown>) {
        if (method === 'secrets.setScopedAuth') {
          if (failSecret) throw new Error('Vault locked');
          savedScopedSecrets.push(params as { scopeKind: string; scopeId: string; value: string });
          return { ok: true, hasStoredSecret: true };
        }
        if (method === 'state.sync') {
          return {
            collections: params.collections ?? [],
            environments: [],
            activeEnvId: null,
            history: [],
            cookies: [],
            apifox: {
              baseUrl: 'https://api.apifox.com',
              projectId: '',
              locale: 'zh-CN',
              hasToken: false,
            },
            mock: { running: false, port: 0, url: '', routeCount: 0 },
            cliTools: [],
          };
        }
        return { ok: true };
      },
      async onEvent() {
        return () => undefined;
      },
    },
    ui: {
      toast(t: { message: string; tone?: string }) {
        toasts.push(t);
      },
    },
    capabilities: {},
  };

  const { actions, getState } = createApiStudioStore(fakeSdk as never);
  await actions.createNewCollection('AuthCol');
  const colId = getState().collections[0]!.id;

  await actions.saveScopeDefaults(
    { kind: 'collection', collectionId: colId },
    {
      auth: { type: 'bearer', token: 'col-secret-abc', hasStoredSecret: false },
      headers: [{ id: 'h1', key: 'X-App', value: 'studio', enabled: true }],
    },
  );
  assert.equal(savedScopedSecrets.length, 1);
  assert.equal(savedScopedSecrets[0]?.value, 'col-secret-abc');
  const savedAuth = getState().collections[0]?.defaults?.auth;
  assert.equal(savedAuth?.type, 'bearer');
  if (savedAuth?.type === 'bearer') {
    assert.equal(savedAuth.hasStoredSecret, true);
    assert.equal(savedAuth.token, '');
  }

  // Vault failure rolls back hasStoredSecret: false
  failSecret = true;
  await actions.saveScopeDefaults(
    { kind: 'collection', collectionId: colId },
    {
      auth: { type: 'bearer', token: 'col-secret-fail', hasStoredSecret: false },
    },
  );
  failSecret = false;
  const rolledBackAuth = getState().collections[0]?.defaults?.auth;
  assert.equal(rolledBackAuth?.type, 'bearer');
  if (rolledBackAuth?.type === 'bearer') {
    assert.equal(rolledBackAuth.hasStoredSecret, false);
  }
  assert.ok(toasts.some((t) => t.tone === 'error' && t.message.includes('secret save failed')));

  // 3. SSR smoke render of AuthConfigPanel, ScopeDefaultsModal & ResponseViewer binary image preview
  const t = createTranslator('zh');
  const ui = makeMockUiKit();
  const authHtml = renderToStaticMarkup(
    React.createElement(AuthConfigPanel, {
      scopeKind: 'endpoint',
      scopeId: 'ep-1',
      auth: {
        type: 'oauth2',
        grantType: 'authorization_code',
        authUrl: 'https://auth.example.com/authorize',
        tokenUrl: 'https://auth.example.com/token',
        clientId: 'cid',
        clientSecret: '',
        hasAccessToken: true,
        expiresAt: new Date(Date.now() + 3600_000).toISOString(),
      },
      allowInherit: true,
      onChange: () => {},
      actions,
      sdk: fakeSdk as never,
      ui,
      t,
    }),
  );
  assert.ok(authHtml.includes('as-auth-panel'));
  assert.ok(authHtml.includes('as-oauth2-box'));

  const modalHtml = renderToStaticMarkup(
    React.createElement(ScopeDefaultsModal, {
      store: getState(),
      target: { kind: 'collection', collectionId: colId },
      actions,
      sdk: fakeSdk as never,
      ui,
      t,
    }),
  );
  assert.ok(modalHtml.includes('as-modal'));
  assert.ok(modalHtml.includes('AuthCol'));

  const curState = getState();
  const baseTab = curState.tabs[0]!;
  const tabWithBin = {
    ...baseTab,
    response: {
      status: 200,
      statusText: 'OK',
      ok: true,
      durationMs: 42,
      sizeBytes: 12,
      headers: { 'content-type': 'image/png' },
      body: '[Binary response]',
      contentType: 'image/png',
      isBinary: true,
      bodyBase64: 'iVBORw0KGgo=',
      fileName: 'logo.png',
      truncated: false,
      assertions: [],
      extractions: [],
      resolvedUrl: 'https://api.example.com/logo.png',
      timestamp: new Date().toISOString(),
    },
  };
  const respHtml = renderToStaticMarkup(
    React.createElement(ResponseViewer, {
      store: { ...curState, tabs: [tabWithBin], activeTabId: tabWithBin.tabId },
      activeTab: tabWithBin,
      actions,
      sdk: fakeSdk as never,
      ui,
      t,
    }),
  );
  assert.ok(respHtml.includes('as-binary-preview'));
  assert.ok(respHtml.includes('data:image/png;base64,iVBORw0KGgo='));
});

test('P6 Review Security Regressions: OAuth2 redirect SSRF block, error secret redaction, multipart secret redaction & PKCE strict CSRF', async () => {
  // 1. buildOAuth2AuthorizeUrl blocks javascript: and file: protocols
  assert.throws(
    () =>
      buildOAuth2AuthorizeUrl(
        {
          authUrl: 'javascript:alert(1)',
          clientId: 'c1',
          usePkce: true,
        },
        { redirectUri: 'http://127.0.0.1:9000/cb', state: 'st1', codeChallenge: 'cc1' },
      ),
    /http:\/\/ or https:\/\//i,
  );

  // 2. OAuth2 token endpoint 307 redirect SSRF is blocked + error body echoing client_secret is redacted
  const { baseUrl, close } = await startLocalServer((req, res) => {
    if (req.url === '/oauth/redirect') {
      res.writeHead(307, { location: 'http://169.254.169.254/latest/meta-data/iam' });
      res.end();
      return;
    }
    if (req.url === '/oauth/error') {
      res.writeHead(401, { 'content-type': 'application/json' });
      res.end(
        JSON.stringify({
          error: 'invalid_client',
          error_description: 'bad secret super-secret-oauth-999',
        }),
      );
      return;
    }
    if (req.url === '/upload-secret') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ ok: true }));
      return;
    }
    res.writeHead(404);
    res.end();
  });

  try {
    await assert.rejects(
      () =>
        fetchOAuth2Token({
          config: {
            type: 'oauth2',
            grantType: 'client_credentials',
            tokenUrl: `${baseUrl}/oauth/redirect`,
            clientId: 'c1',
            clientSecret: '',
          },
          grantType: 'client_credentials',
          clientSecret: 'super-secret-oauth-999',
        }),
      /redirect.*blocked/i,
    );

    await assert.rejects(
      () =>
        fetchOAuth2Token({
          config: {
            type: 'oauth2',
            grantType: 'client_credentials',
            tokenUrl: `${baseUrl}/oauth/error`,
            clientId: 'c1',
            clientSecret: '',
          },
          grantType: 'client_credentials',
          clientSecret: 'super-secret-oauth-999',
        }),
      (err: unknown) => {
        const msg = err instanceof Error ? err.message : String(err);
        assert.ok(!msg.includes('super-secret-oauth-999'), `error leaked secret: ${msg}`);
        return true;
      },
    );

    // 3. multipart/form-data sensitive text field ("password") redacted in both actualRequest.body and historyEntry
    const mpSecretEp = makeBaseEndpoint({
      url: `${baseUrl}/upload-secret`,
      body: {
        mode: 'form-data',
        content: '',
        formDataRows: [
          { id: 'r1', key: 'username', value: 'alice', fieldType: 'text', enabled: true },
          { id: 'r2', key: 'password', value: 'plain-pass-777', fieldType: 'text', enabled: true },
        ],
      },
    });
    const res = await executeHttpRequest({
      endpoint: mpSecretEp,
      environment: null,
      secrets: createEmptySecretResolver(),
    });
    assert.equal(res.response.status, 200);
    assert.ok(!String(res.response.actualRequest?.body ?? '').includes('plain-pass-777'));
    assert.ok(!JSON.stringify(res.historyEntry.requestSnapshot).includes('plain-pass-777'));

    // 4. PKCE consumeSession rejects unknown/expired session & rejects pasted callback URL missing state
    const mgr = createPkceSessionManager();
    try {
      assert.throws(
        () => mgr.consumeSession('non-existent-session', 'code-only'),
        /expired|not found/i,
      );
      const started = await mgr.startSession({
        type: 'oauth2',
        grantType: 'authorization_code',
        authUrl: 'https://auth.example.com/authorize',
        tokenUrl: `${baseUrl}/oauth/token`,
        clientId: 'pkce-c',
        clientSecret: '',
      });
      assert.throws(
        () =>
          mgr.consumeSession(
            started.sessionId,
            'http://127.0.0.1:9999/oauth2/callback?code=evil-no-state',
          ),
        /state mismatch|missing state/i,
      );
      // Invalid authUrl must throw and NOT leave a leaked localhost listener
      await assert.rejects(
        () =>
          mgr.startSession({
            type: 'oauth2',
            grantType: 'authorization_code',
            authUrl: 'javascript:alert(1)',
            tokenUrl: `${baseUrl}/oauth/token`,
            clientId: 'pkce-c',
            clientSecret: '',
          }),
        /http:\/\/ or https:\/\//i,
      );
    } finally {
      mgr.disposeAll();
    }
  } finally {
    await close();
  }
});
