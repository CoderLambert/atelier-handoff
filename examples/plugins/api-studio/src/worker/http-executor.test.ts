/**
 * @file 针对 HTTP 执行引擎（executeHttpRequest）、SSRF 安全校验与 response-codec 纯函数的单元测试。
 * @implementation 覆盖 executeHttpRequest 端到端执行（模板替换、Secret 脱敏、JSONPath 提取与断言、SSRF 云元数据拦截、跨源重定向敏感头剥离、网络失败降级）以及底层纯函数边界。
 * @updated 2026-12-27T05:03:00-06:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  isBlockedIpAddress,
  validateRequestUrlSafety,
  validateWebSocketUrlSafety,
} from '../shared/ssrf.js';
import type { ApiEndpoint, ApiEnvironment } from '../shared/types.js';
import {
  getManualCookieHeaderKey,
  isBinaryContentType,
  parseContentDispositionFileName,
  readBodyCapped,
  resolveTargetResponseSchema,
  stripSensitiveHeadersForCrossOrigin,
  type SecretResolver,
} from './http/response-codec.js';
import { executeHttpRequest } from './http-executor.js';

function makeEndpoint(overrides: Partial<ApiEndpoint> = {}): ApiEndpoint {
  return {
    id: 'ep-1',
    name: 'Test',
    method: 'GET',
    url: 'https://api.example.com/data',
    params: [],
    pathParams: [],
    headers: [],
    body: { mode: 'none', content: '' },
    auth: { type: 'none' },
    extractions: [],
    assertions: [],
    updatedAt: '2026-12-27T00:00:00.000Z',
    ...overrides,
  };
}

function makeSecrets(map: Record<string, string> = {}): SecretResolver {
  return {
    async getEnvSecret(_envId, varKey) {
      return map[varKey] ?? null;
    },
    async setEnvSecret(envId, varKey, value) {
      map[`${envId}:${varKey}`] = value;
    },
  };
}

const PUBLIC_DNS_LOOKUP = async () => [{ address: '93.184.216.34', family: 4 as const }];

test('SSRF guards block cloud metadata IPs and invalid schemes while allowing normal HTTP/WS URLs', () => {
  assert.equal(isBlockedIpAddress('169.254.169.254'), true);
  assert.equal(isBlockedIpAddress('169.254.170.2'), true);
  assert.equal(isBlockedIpAddress('93.184.216.34'), false);

  assert.equal(
    validateRequestUrlSafety('http://169.254.169.254/latest/meta-data/', {
      blockCloudMetadata: true,
    }).allowed,
    false,
  );
  assert.equal(
    validateRequestUrlSafety('file:///etc/passwd', { blockCloudMetadata: true }).allowed,
    false,
  );
  assert.equal(
    validateRequestUrlSafety('https://api.example.com/v1/users', { blockCloudMetadata: true })
      .allowed,
    true,
  );

  assert.equal(
    validateWebSocketUrlSafety('ws://169.254.169.254/ws', { blockCloudMetadata: true }).allowed,
    false,
  );
  assert.equal(
    validateWebSocketUrlSafety('http://api.example.com/ws', { blockCloudMetadata: true }).allowed,
    false,
  );
  assert.equal(
    validateWebSocketUrlSafety('wss://api.example.com/ws', { blockCloudMetadata: true }).allowed,
    true,
  );
});

test('isBinaryContentType identifies binary MIME types while keeping SVG and text non-binary', () => {
  assert.equal(isBinaryContentType('application/pdf'), true);
  assert.equal(isBinaryContentType('image/png'), true);
  assert.equal(isBinaryContentType('application/octet-stream'), true);
  assert.equal(isBinaryContentType('image/svg+xml'), false);
  assert.equal(isBinaryContentType('application/json; charset=utf-8'), false);
  assert.equal(isBinaryContentType('application/custom', 'attachment; filename="a.bin"'), true);
  assert.equal(isBinaryContentType('text/csv', 'attachment; filename="a.csv"'), false);
});

test('parseContentDispositionFileName handles RFC 5987 UTF-8, quoted, and plain filenames', () => {
  assert.equal(
    parseContentDispositionFileName("attachment; filename*=UTF-8''report%202026.pdf"),
    'report 2026.pdf',
  );
  assert.equal(
    parseContentDispositionFileName('attachment; filename="../secret.txt"'),
    '.._secret.txt',
  );
  assert.equal(parseContentDispositionFileName('attachment; filename=data.csv'), 'data.csv');
  assert.equal(parseContentDispositionFileName(''), undefined);
});

test('readBodyCapped truncates oversized streamed responses accurately', async () => {
  const payload = '0123456789ABCDEF';
  const res = new Response(payload, { status: 200 });
  const capped = await readBodyCapped(res, 6, false);
  assert.equal(capped.text, '012345');
  assert.equal(capped.bytes.length, 6);
  assert.equal(capped.truncated, true);
  assert.ok(capped.sizeBytes >= 6);

  const small = await readBodyCapped(new Response('ok', { status: 200 }), 100, false);
  assert.equal(small.text, 'ok');
  assert.equal(small.truncated, false);
  assert.equal(small.sizeBytes, 2);
});

test('resolveTargetResponseSchema prefers expected status, then actual status, then default', () => {
  const s200 = { type: 'object', properties: { ok: { type: 'boolean' } } };
  const s404 = { type: 'object', properties: { error: { type: 'string' } } };
  const sDef = { type: 'object', properties: { msg: { type: 'string' } } };

  const ep = makeEndpoint({
    expectedResponseStatus: '200',
    docMeta: {
      responses: [
        { statusCode: '200', description: 'OK', contentType: 'application/json', schema: s200 },
        {
          statusCode: '404',
          description: 'Not Found',
          contentType: 'application/json',
          schema: s404,
        },
        {
          statusCode: 'default',
          description: 'Default',
          contentType: 'application/json',
          schema: sDef,
        },
      ],
    },
  });

  assert.equal(resolveTargetResponseSchema(ep, 404)?.statusCode, '200');
  const autoEp = { ...ep, expectedResponseStatus: 'auto' };
  assert.equal(resolveTargetResponseSchema(autoEp, 404)?.statusCode, '404');
  assert.equal(resolveTargetResponseSchema(autoEp, 503)?.statusCode, 'default');
});

test('stripSensitiveHeadersForCrossOrigin removes auth/cookie/custom API key headers', () => {
  const stripped = stripSensitiveHeadersForCrossOrigin(
    {
      Authorization: 'Bearer secret',
      Cookie: 'sid=1',
      'X-My-Key': 'k-val',
      Accept: 'application/json',
    },
    'x-my-key',
  );
  assert.deepEqual(stripped, { Accept: 'application/json' });
  assert.equal(getManualCookieHeaderKey({ 'Content-Type': 'text/plain', cookie: 'a=1' }), 'cookie');
});

test('executeHttpRequest resolves templates, redacts secrets in history/request, and runs assertions/extractions', async () => {
  const seenRequests: Array<{ url: string; headers: Record<string, string> }> = [];
  const stubFetch: typeof fetch = async (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const headers = Object.fromEntries(new Headers(init?.headers).entries());
    seenRequests.push({ url, headers });
    return new Response(JSON.stringify({ user: { id: 'u-42', role: 'admin' } }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  };

  const env: ApiEnvironment = {
    id: 'env-1',
    name: 'Prod',
    baseUrl: 'https://api.example.com',
    updatedAt: '2026-12-27T00:00:00.000Z',
    variables: [
      { id: 'v1', key: 'apiToken', value: '', enabled: true, secret: true },
      { id: 'v2', key: 'tenant', value: 'acme', enabled: true, secret: false },
    ],
  };

  const endpoint = makeEndpoint({
    url: '{{baseUrl}}/tenants/{{tenant}}/profile',
    headers: [{ id: 'h1', key: 'Authorization', value: 'Bearer {{apiToken}}', enabled: true }],
    extractions: [
      {
        id: 'ex1',
        enabled: true,
        source: 'jsonpath',
        expression: '$.user.id',
        targetVar: 'lastUserId',
        secret: false,
      },
    ],
    assertions: [
      { id: 'a1', enabled: true, type: 'status', expected: '200' },
      {
        id: 'a2',
        enabled: true,
        type: 'jsonpath-equals',
        expression: '$.user.role',
        expected: 'admin',
      },
    ],
  });

  const result = await executeHttpRequest({
    endpoint,
    environment: env,
    secrets: makeSecrets({ apiToken: 'super-secret-token-999' }),
    fetchImpl: stubFetch,
    dnsLookup: PUBLIC_DNS_LOOKUP,
  });

  assert.equal(seenRequests.length, 1);
  assert.equal(seenRequests[0]?.url, 'https://api.example.com/tenants/acme/profile');
  assert.equal(seenRequests[0]?.headers.authorization, 'Bearer super-secret-token-999');
  assert.equal(result.response.status, 200);
  assert.equal(
    result.response.assertions?.every((a) => a.passed),
    true,
  );
  assert.deepEqual(result.extractedNonSecrets, [{ key: 'lastUserId', value: 'u-42' }]);
  assert.equal(
    JSON.stringify(result.response.actualRequest).includes('super-secret-token-999'),
    false,
  );
  assert.equal(result.response.redactedCurl?.includes('super-secret-token-999'), false);
});

test('executeHttpRequest blocks cloud metadata SSRF targets before calling fetchImpl', async () => {
  let fetchCalled = false;
  const stubFetch: typeof fetch = async () => {
    fetchCalled = true;
    return new Response('should-not-run', { status: 200 });
  };

  const result = await executeHttpRequest({
    endpoint: makeEndpoint({ url: 'http://169.254.169.254/latest/meta-data/' }),
    environment: null,
    secrets: makeSecrets(),
    blockCloudMetadata: true,
    fetchImpl: stubFetch,
    dnsLookup: PUBLIC_DNS_LOOKUP,
  });

  assert.equal(fetchCalled, false);
  assert.equal(result.response.status, null);
  assert.ok(result.response.error && /SSRF|metadata|blocked/i.test(result.response.error));
});

test('executeHttpRequest strips Authorization and Cookie headers across cross-origin 302 redirects', async () => {
  const hops: Array<{ url: string; headers: Record<string, string> }> = [];
  const stubFetch: typeof fetch = async (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const headers = Object.fromEntries(new Headers(init?.headers).entries());
    hops.push({ url, headers });
    if (hops.length === 1) {
      return new Response(null, {
        status: 302,
        headers: { location: 'https://cdn.other-origin.example/final' },
      });
    }
    return new Response('{"ok":true}', {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  };

  const result = await executeHttpRequest({
    endpoint: makeEndpoint({
      url: 'https://api.example.com/start',
      headers: [
        { id: 'h1', key: 'Authorization', value: 'Bearer top-secret-xyz', enabled: true },
        { id: 'h2', key: 'Cookie', value: 'session=abc123', enabled: true },
        { id: 'h3', key: 'X-Trace', value: 'trace-1', enabled: true },
      ],
    }),
    environment: null,
    secrets: makeSecrets(),
    fetchImpl: stubFetch,
    dnsLookup: PUBLIC_DNS_LOOKUP,
  });

  assert.equal(result.response.status, 200);
  assert.equal(hops.length, 2);
  assert.equal(hops[0]?.headers.authorization, 'Bearer top-secret-xyz');
  assert.equal(hops[1]?.url, 'https://cdn.other-origin.example/final');
  assert.equal(hops[1]?.headers.authorization, undefined);
  assert.equal(hops[1]?.headers.cookie, undefined);
  assert.equal(hops[1]?.headers['x-trace'], 'trace-1');
});

test('executeHttpRequest redacts secret values if fetchImpl throws a network error', async () => {
  const stubFetch: typeof fetch = async () => {
    throw new Error('upstream failed with token ultra-secret-value-777');
  };

  const result = await executeHttpRequest({
    endpoint: makeEndpoint({ url: 'https://api.example.com/fail' }),
    environment: null,
    secrets: makeSecrets(),
    extraSecretValues: ['ultra-secret-value-777'],
    fetchImpl: stubFetch,
    dnsLookup: PUBLIC_DNS_LOOKUP,
  });

  assert.equal(result.response.status, null);
  assert.ok(result.response.error);
  assert.equal(result.response.error.includes('ultra-secret-value-777'), false);
});
