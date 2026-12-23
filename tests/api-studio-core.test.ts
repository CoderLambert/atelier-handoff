/**
 * @file 验证 API Studio 核心纯逻辑、客户端状态生命周期与静态契约护栏的单元测试覆盖。
 * @implementation 覆盖 cURL/OpenAPI/Swagger/Postman/YAML 导入与幂等合并、{{var}} 模板替换与循环防护、Cookie Jar、前置操作、Schema 校验、敏感信息脱敏、SSRF 拦截、官方 Hub 12MB 缓存、侧边栏大集合虚拟滚动、store 生命周期及 RPC/CSS 静态契约护栏。
 * @updated 2026-12-19T09:11:00-08:00
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
const STORE_MODULE_PATH = '../examples/plugins/api-studio/src/client/store.js';
async function loadCreateApiStudioStore() {
  const mod = await import(STORE_MODULE_PATH);
  return mod.createApiStudioStore;
}
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  applySetCookiesToJar,
  domainMatchesCookie,
  matchCookiesForUrl,
  parseSetCookiesForUrl,
  pathMatchesCookie,
  sanitizeCookieJarEntries,
} from '../examples/plugins/api-studio/src/shared/cookie-jar.js';
import {
  createCaseFromEndpoint,
  deleteEndpointCase,
  expandRunTargetsWithCases,
  materializeEndpointForCase,
  upsertEndpointCase,
} from '../examples/plugins/api-studio/src/shared/cases.js';
import {
  inferJsonSchemaFromValue,
  resolveSchemaRef,
} from '../examples/plugins/api-studio/src/shared/schema-engine.js';
import { buildSchemaRootDoc } from '../examples/plugins/api-studio/src/shared/data-models.js';
import { WebSocketServer } from 'ws';
import {
  GRAPHQL_INTROSPECTION_QUERY,
  buildGraphqlRequestPayload,
  buildRedactedGraphqlPayload,
  formatGraphqlTypeRef,
  generateGraphqlFieldSnippet,
  generateGraphqlOperation,
  getSchemaType,
  hasGraphqlIntrospectionSchema,
  insertGraphqlFieldSnippet,
  parseGraphqlIntrospection,
  redactGraphqlVariablesString,
  searchGraphqlSchema,
  unwrapGraphqlTypeRef,
} from '../examples/plugins/api-studio/src/shared/graphql.js';
import { buildEndpointCodeSample } from '../examples/plugins/api-studio/src/shared/exporters.js';
import { validateWebSocketUrlSafety } from '../examples/plugins/api-studio/src/shared/ssrf.js';
import { createWsClientManager } from '../examples/plugins/api-studio/src/worker/ws-client.js';
import {
  buildSseDiagnosticPrompt,
  createSseParser,
  extractLlmStreamDelta,
  redactSseText,
} from '../examples/plugins/api-studio/src/shared/sse.js';
import { createSseClientManager } from '../examples/plugins/api-studio/src/worker/sse-client.js';
import {
  buildCollectionDownloadFilename,
  buildEndpointAiPrompt,
  buildEnvironmentDownloadFilename,
  buildRunReportDownloadFilename,
  exportCollectionRunAsJson,
  exportCollectionRunAsMarkdown,
  exportEnvironmentAsDotEnv,
  exportEnvironmentAsPostmanJson,
  buildEndpointCurl,
  buildResponseDownloadFilename,
  exportCollectionAsOpenApiJson,
  exportCollectionAsPostmanJson,
  exportEndpointAsMarkdown,
  exportEndpointAsOpenApiSnippet,
  exportEndpointAsTypeScript,
  parseSetCookieHeaders,
} from '../examples/plugins/api-studio/src/shared/exporters.js';
import {
  autoImportSpec,
  computeCollectionMergeDiff,
  filterIncomingCollectionByKeys,
  getEndpointMergeKey,
  importOpenApiDocument,
  importPostmanCollection,
  mergeImportedCollection,
  parseCurlCommand,
  parseEnvironmentImport,
} from '../examples/plugins/api-studio/src/shared/importers.js';
import {
  API_HUB_TEMPLATES,
  filterHubTemplates,
  serializeHubTemplateSpec,
} from '../examples/plugins/api-studio/src/shared/hub-templates.js';
import {
  evaluateJsonPath,
  runAssertions,
  runExtractions,
} from '../examples/plugins/api-studio/src/shared/jsonpath.js';
import {
  buildAskAiDiagnosticPrompt,
  buildRedactedActualRequest,
  buildRedactedCurl,
  redactHeadersRecord,
  redactUrl,
} from '../examples/plugins/api-studio/src/shared/redaction.js';
import {
  redactExecutionResponse,
  shellQuote,
} from '../examples/plugins/api-studio/src/shared/redaction.js';
import {
  generateExampleFromSchema,
  validateResponseAgainstSchema,
} from '../examples/plugins/api-studio/src/shared/schema-engine.js';
import {
  isBlockedIpAddress,
  validateRequestUrlSafety,
} from '../examples/plugins/api-studio/src/shared/ssrf.js';
import {
  applyPathParamsToUrl,
  extractPathParamNames,
  extractTemplateTokens,
  mergeEndpointBaseUrl,
  resolveTemplateString,
  splitEndpointBaseUrl,
  syncPathParams,
} from '../examples/plugins/api-studio/src/shared/template.js';
import {
  REDACTED_VALUE,
  createEmptyEndpoint,
  type ApiEnvironment,
} from '../examples/plugins/api-studio/src/shared/types.js';
import {
  buildHistoryEntry,
  executeHttpRequest,
  fetchRemoteSpecSafely,
} from '../examples/plugins/api-studio/src/worker/http-executor.js';
import { syncApifoxProject } from '../examples/plugins/api-studio/src/worker/apifox-sync.js';
import { createLocalMockServer } from '../examples/plugins/api-studio/src/worker/mock-server.js';

test('cURL parser handles method, headers, bearer/basic auth, data-raw, compressed, and multiline continuations', () => {
  const curl = `curl -X POST 'https://api.example.com/v1/orders?env=prod' \\
    -H 'Content-Type: application/json' \\
    -H 'Authorization: Bearer secret-jwt-token' \\
    --compressed \\
    --data-raw '{"sku":"A-100","qty":2}'`;

  const ep = parseCurlCommand(curl);
  assert.equal(ep.method, 'POST');
  assert.equal(ep.url, 'https://api.example.com/v1/orders');
  assert.equal(ep.params.length, 1);
  assert.equal(ep.params[0]?.key, 'env');
  assert.equal(ep.params[0]?.value, 'prod');
  assert.deepEqual(ep.auth, { type: 'bearer', token: 'secret-jwt-token' });
  assert.equal(ep.body.mode, 'json');
  assert.equal(ep.body.content, '{"sku":"A-100","qty":2}');

  const basicCurl = `curl -u alice:s3cr3t https://example.com/me`;
  const basicEp = parseCurlCommand(basicCurl);
  assert.equal(basicEp.method, 'GET');
  assert.deepEqual(basicEp.auth, { type: 'basic', username: 'alice', password: 's3cr3t' });
});

test('OpenAPI 3.0 YAML, Swagger 2.0 JSON, and Postman v2.1 importers + idempotent merge', () => {
  const openApiYaml = `
openapi: 3.0.3
info:
  title: Pet Store
  version: 1.0.0
servers:
  - url: https://pets.example.com/v1
paths:
  /pets/{id}:
    get:
      operationId: getPetById
      summary: Get Pet
      tags: [Pets]
      parameters:
        - name: verbose
          in: query
          required: true
          schema:
            type: boolean
            default: true
      responses:
        '200':
          description: OK
          content:
            application/json:
              schema:
                $ref: '#/components/schemas/Pet'
components:
  schemas:
    Pet:
      type: object
      required: [id, name]
      properties:
        id:
          type: integer
        name:
          type: string
`;
  const col = importOpenApiDocument(openApiYaml, 'petstore.yaml');
  assert.equal(col.name, 'Pet Store');
  assert.equal(col.folders.length, 1);
  assert.equal(col.folders[0]?.name, 'Pets');
  assert.equal(col.endpoints.length, 1);
  const ep = col.endpoints[0]!;
  assert.equal(ep.method, 'GET');
  assert.equal(ep.url, 'https://pets.example.com/v1/pets/{id}');
  assert.ok(ep.responseSchema);

  // Add user-authored assertion and verify idempotent merge preserves it
  ep.assertions.push({ id: 'a1', enabled: true, type: 'status', expected: '200' });
  const incomingAgain = importOpenApiDocument(openApiYaml, 'petstore.yaml');
  const merged = mergeImportedCollection([col], incomingAgain);
  assert.equal(merged.added, 0);
  assert.equal(merged.updated, 1);
  assert.equal(merged.collections[0]?.endpoints[0]?.assertions.length, 1);

  // Swagger 2.0
  const swagger2 = JSON.stringify({
    swagger: '2.0',
    info: { title: 'Legacy API', version: '1.0' },
    host: 'legacy.local',
    basePath: '/api',
    schemes: ['http'],
    paths: {
      '/users': {
        post: {
          summary: 'Create User',
          parameters: [
            {
              in: 'body',
              name: 'body',
              schema: {
                type: 'object',
                required: ['email'],
                properties: { email: { type: 'string', format: 'email' } },
              },
            },
          ],
          responses: { '201': { description: 'Created' } },
        },
      },
    },
  });
  const swCol = autoImportSpec(swagger2, 'swagger.json');
  assert.equal(swCol.kind, 'openapi');
  assert.equal(swCol.collection.endpoints[0]?.url, 'http://legacy.local/api/users');
  assert.ok(swCol.collection.endpoints[0]?.body.content.includes('user@example.com'));

  // Postman v2.1
  const postman = JSON.stringify({
    info: {
      name: 'Demo Postman',
      schema: 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json',
    },
    item: [
      {
        name: 'Auth',
        item: [
          {
            name: 'Login',
            request: {
              method: 'POST',
              url: { raw: '{{baseUrl}}/login?debug=1', query: [{ key: 'debug', value: '1' }] },
              header: [{ key: 'X-Trace', value: '123' }],
              body: { mode: 'raw', raw: '{"user":"a"}', options: { raw: { language: 'json' } } },
            },
          },
        ],
      },
    ],
  });
  const pmCol = importPostmanCollection(postman, 'demo.postman_collection.json');
  assert.equal(pmCol.folders.length, 1);
  assert.equal(pmCol.endpoints.length, 1);
  assert.equal(pmCol.endpoints[0]?.url, '{{baseUrl}}/login');
  assert.equal(pmCol.endpoints[0]?.params[0]?.key, 'debug');
});

test('Template substitution supports builtins, nested vars, cycle protection, and masked previews', () => {
  const resolved = resolveTemplateString('{{baseUrl}}/items/{{$timestamp}}/{{$uuid}}', {
    variables: { baseUrl: 'http://{{host}}:3000', host: '127.0.0.1' },
    nowMs: () => 1_700_000_000_000,
    uuid: () => '00000000-0000-4000-8000-000000000001',
  });
  assert.equal(
    resolved,
    'http://127.0.0.1:3000/items/1700000000/00000000-0000-4000-8000-000000000001',
  );

  // Cycle protection: a -> b -> a must not hang or throw
  const cyclic = resolveTemplateString('{{a}}', {
    variables: { a: '{{b}}', b: '{{a}}' },
  });
  assert.equal(cyclic, '{{a}}');

  // Secret token preview must be masked
  const tokens = extractTemplateTokens('{{baseUrl}}?token={{apiSecret}}', {
    variables: { baseUrl: 'http://localhost:8080' },
    secretKeys: new Set(['apiSecret']),
  });
  assert.equal(tokens.length, 2);
  assert.equal(tokens[1]?.isSecret, true);
  assert.ok(tokens[1]?.preview.includes('•••'));
});

test('JSONPath evaluation, post-response extraction, and assertions work accurately', () => {
  const payload = {
    code: 0,
    data: {
      token: 'tok_live_987654',
      users: [
        { id: 1, name: 'Alice' },
        { id: 2, name: 'Bob' },
      ],
    },
  };

  assert.equal(evaluateJsonPath(payload, '$.data.token').value, 'tok_live_987654');
  assert.equal(evaluateJsonPath(payload, '$.data.users[1].name').value, 'Bob');
  assert.equal(evaluateJsonPath(payload, '$.data.users.length').value, 2);
  assert.deepEqual(evaluateJsonPath(payload, '$.data.users[*].name').value, ['Alice', 'Bob']);

  const extracted = runExtractions(
    [
      {
        id: 'ex1',
        enabled: true,
        source: 'jsonpath',
        expression: '$.data.token',
        targetVar: 'authToken',
        secret: true,
      },
      {
        id: 'ex2',
        enabled: true,
        source: 'header',
        expression: 'X-Request-Id',
        targetVar: 'reqId',
        secret: false,
      },
    ],
    {
      status: 200,
      headers: { 'x-request-id': 'req-42' },
      parsedJson: payload,
      hasJson: true,
    },
  );
  assert.equal(extracted[0]?.rawValue, 'tok_live_987654');
  assert.equal(extracted[0]?.result.valuePreview, REDACTED_VALUE);
  assert.equal(extracted[1]?.rawValue, 'req-42');

  const assertions = runAssertions(
    [
      { id: 'a1', enabled: true, type: 'status', expected: '200' },
      {
        id: 'a2',
        enabled: true,
        type: 'jsonpath-exists',
        expression: '$.data.token',
        expected: '',
      },
      { id: 'a3', enabled: true, type: 'jsonpath-equals', expression: '$.code', expected: '0' },
      {
        id: 'a4',
        enabled: true,
        type: 'jsonpath-contains',
        expression: '$.data.users[0].name',
        expected: 'Ali',
      },
      { id: 'a5', enabled: true, type: 'latency-lt', expected: '500' },
      { id: 'a6', enabled: true, type: 'jsonpath-equals', expression: '$.code', expected: '999' },
    ],
    { status: 200, durationMs: 120, parsedJson: payload, hasJson: true },
  );
  assert.equal(assertions.filter((a) => a.passed).length, 5);
  assert.equal(assertions[5]?.passed, false);
});

test('OpenAPI response contract validator detects missing required fields, type mismatch, and enum mismatch', () => {
  const schema = {
    type: 'object',
    required: ['id', 'status', 'tags'],
    properties: {
      id: { type: 'integer' },
      status: { type: 'string', enum: ['active', 'archived'] },
      tags: { type: 'array', items: { type: 'string' } },
    },
  };

  const example = generateExampleFromSchema(schema);
  const okRes = validateResponseAgainstSchema(example, schema);
  assert.equal(okRes.checked, true);
  assert.equal(okRes.valid, true);
  assert.equal(okRes.violations.length, 0);

  const badRes = validateResponseAgainstSchema({ id: 'not-an-int', status: 'deleted' }, schema);
  assert.equal(badRes.valid, false);
  assert.ok(badRes.violations.some((v) => v.path === '$.tags' && v.kind === 'missing-required'));
  assert.ok(badRes.violations.some((v) => v.path === '$.id' && v.kind === 'type-mismatch'));
  assert.ok(badRes.violations.some((v) => v.path === '$.status' && v.kind === 'enum-mismatch'));
});

test('Redaction masks Authorization, Cookie, X-API-Key, query tokens, and secret env values everywhere', () => {
  const secret = 'sk-super-secret-value-12345';
  const headers = redactHeadersRecord(
    {
      Authorization: `Bearer ${secret}`,
      Cookie: 'session=abc',
      'Set-Cookie': 'session=xyz; HttpOnly',
      'X-API-Key': 'key-999',
      'X-Custom': `echo-${secret}`,
    },
    [secret],
  );
  assert.equal(headers.Authorization, REDACTED_VALUE);
  assert.equal(headers.Cookie, REDACTED_VALUE);
  assert.equal(headers['Set-Cookie'], REDACTED_VALUE);
  assert.equal(headers['X-API-Key'], REDACTED_VALUE);
  assert.equal(headers['X-Custom'], `echo-${REDACTED_VALUE}`);

  const safeUrl = redactUrl(`https://api.example.com/v1?api_key=abc&q=${secret}`, [secret]);
  assert.ok(!safeUrl.includes(secret));
  assert.ok(!safeUrl.includes('api_key=abc'));

  const ep = createEmptyEndpoint({
    method: 'POST',
    url: 'https://api.example.com/v1/data',
    auth: { type: 'bearer', token: secret },
    body: { mode: 'json', content: `{"secret":"${secret}"}` },
  });
  const curl = buildRedactedCurl(ep, ep.url, [secret]);
  assert.ok(!curl.includes(secret));
  assert.ok(curl.includes(REDACTED_VALUE));

  const aiPrompt = buildAskAiDiagnosticPrompt({
    endpoint: ep,
    response: {
      status: 500,
      statusText: 'Internal Server Error',
      ok: false,
      durationMs: 42,
      sizeBytes: 30,
      truncated: false,
      headers: { 'set-cookie': 'sid=secret' },
      body: `error with ${secret}`,
      contentType: 'text/plain',
      assertions: [],
      extractions: [],
      resolvedUrl: ep.url,
      timestamp: new Date().toISOString(),
    },
    secretValues: [secret],
  });
  assert.ok(!aiPrompt.includes(secret));
  assert.ok(!aiPrompt.includes('sid=secret'));
  assert.ok(aiPrompt.includes(REDACTED_VALUE));
});

test('SSRF guard blocks cloud metadata endpoints while allowing localhost/127.0.0.1', () => {
  assert.equal(validateRequestUrlSafety('http://169.254.169.254/latest/meta-data/').allowed, false);
  assert.equal(
    validateRequestUrlSafety('http://metadata.google.internal/computeMetadata/v1/').allowed,
    false,
  );
  assert.equal(validateRequestUrlSafety('http://[fd00:ec2::254]/latest/meta-data/').allowed, false);
  assert.equal(validateRequestUrlSafety('http://100.100.100.200/latest/meta-data/').allowed, false);
  assert.equal(validateRequestUrlSafety('http://2852039166/latest/meta-data/').allowed, false);
  assert.equal(validateRequestUrlSafety('file:///etc/passwd').allowed, false);

  assert.equal(validateRequestUrlSafety('http://localhost:3000/api/health').allowed, true);
  assert.equal(validateRequestUrlSafety('http://127.0.0.1:8080/v1/users').allowed, true);
  assert.equal(validateRequestUrlSafety('https://api.github.com/repos').allowed, true);
});

test('Apifox sync exports OpenAPI with auth header and merges idempotently', async () => {
  let seenAuth = '';
  let seenBody = '';
  const mockFetch = (async (_url: string | URL | Request, init?: RequestInit) => {
    const hdrs = init?.headers as Record<string, string>;
    seenAuth = hdrs.Authorization ?? '';
    seenBody = String(init?.body ?? '');
    return new Response(
      JSON.stringify({
        openapi: '3.1.0',
        info: { title: 'Apifox Billing', version: '1.0.0' },
        paths: {
          '/invoices': {
            get: {
              operationId: 'listInvoices',
              summary: 'List Invoices',
              responses: { '200': { description: 'ok' } },
            },
          },
        },
      }),
      { status: 200, headers: { 'content-type': 'application/json' } },
    );
  }) as typeof fetch;

  const first = await syncApifoxProject({
    config: {
      baseUrl: 'https://api.apifox.com',
      projectId: '98765',
      folderId: '42',
      hasToken: true,
    },
    token: 'APS-test-token',
    existingCollections: [],
    fetchImpl: mockFetch,
  });

  assert.equal(seenAuth, 'Bearer APS-test-token');
  assert.ok(seenBody.includes('SELECTED_FOLDERS'));
  assert.equal(first.added, 1);
  assert.equal(first.updated, 0);

  const second = await syncApifoxProject({
    config: {
      baseUrl: 'https://api.apifox.com',
      projectId: '98765',
      folderId: '42',
      hasToken: true,
    },
    token: 'APS-test-token',
    existingCollections: first.collections,
    fetchImpl: mockFetch,
  });
  assert.equal(second.added, 0);
  assert.equal(second.updated, 1);
});

test('Built-in local Mock Server serves schema-generated JSON and validates required body fields', async () => {
  const col = importOpenApiDocument(
    {
      openapi: '3.0.3',
      info: { title: 'Mock Demo', version: '1.0.0' },
      paths: {
        '/users/{id}': {
          get: {
            summary: 'Get User',
            responses: {
              '200': {
                description: 'OK',
                content: {
                  'application/json': {
                    schema: {
                      type: 'object',
                      required: ['id', 'email'],
                      properties: {
                        id: { type: 'integer', example: 7 },
                        email: { type: 'string', format: 'email' },
                      },
                    },
                  },
                },
              },
            },
          },
        },
        '/users': {
          post: {
            summary: 'Create User',
            requestBody: {
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    required: ['email'],
                    properties: { email: { type: 'string', format: 'email' } },
                  },
                },
              },
            },
            responses: {
              '201': {
                description: 'Created',
                content: {
                  'application/json': {
                    schema: {
                      type: 'object',
                      properties: { created: { type: 'boolean' } },
                    },
                  },
                },
              },
            },
          },
        },
      },
    },
    'mock-demo',
  );

  const mock = createLocalMockServer();
  const state = await mock.start([col], 0);
  assert.equal(state.running, true);
  assert.ok(state.baseUrl?.startsWith('http://127.0.0.1:'));
  assert.equal(state.routeCount, 2);

  try {
    const getRes = await fetch(`${state.baseUrl}/users/123`);
    assert.equal(getRes.status, 200);
    const getData = (await getRes.json()) as { id: number; email: string };
    assert.equal(getData.id, 7);
    assert.equal(getData.email, 'user@example.com');

    // Missing required field should return 400
    const badPost = await fetch(`${state.baseUrl}/users`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    assert.equal(badPost.status, 400);

    // Valid post returns 201
    const goodPost = await fetch(`${state.baseUrl}/users`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'a@b.com' }),
    });
    assert.equal(goodPost.status, 201);

    // Unknown route returns 404
    const notFound = await fetch(`${state.baseUrl}/non-existent`);
    assert.equal(notFound.status, 404);
  } finally {
    const stopped = await mock.stop();
    assert.equal(stopped.running, false);
  }
});

test('SSRF guard blocks IPv4-mapped IPv6, fe80::/10 link-local, DNS rebinding IPs, and 3xx redirects to cloud metadata', async () => {
  // Lexical IPv6 variants
  assert.equal(validateRequestUrlSafety('http://[::ffff:169.254.1.1]/').allowed, false);
  assert.equal(validateRequestUrlSafety('http://[::ffff:a9fe:101]/').allowed, false);
  assert.equal(validateRequestUrlSafety('http://[fe81::1]/').allowed, false);
  assert.equal(isBlockedIpAddress('169.254.169.254'), true);
  assert.equal(isBlockedIpAddress('127.0.0.1'), false);

  const noopSecrets = {
    async getEnvSecret() {
      return null;
    },
    async setEnvSecret() {},
  };

  // DNS resolution SSRF check
  const dnsRes = await executeHttpRequest({
    endpoint: createEmptyEndpoint({ method: 'GET', url: 'https://evil-rebind.example.test/meta' }),
    environment: null,
    secrets: noopSecrets,
    blockCloudMetadata: true,
    dnsLookup: async () => [{ address: '169.254.169.254', family: 4 }],
    fetchImpl: async () => new Response('should-not-run'),
  });
  assert.equal(dnsRes.response.status, null);
  assert.match(dnsRes.response.error ?? '', /Blocked SSRF/i);

  // 3xx redirect to cloud metadata is blocked
  const redirectBlocked = await executeHttpRequest({
    endpoint: createEmptyEndpoint({ method: 'GET', url: 'http://127.0.0.1:9999/start' }),
    environment: null,
    secrets: noopSecrets,
    blockCloudMetadata: true,
    fetchImpl: async () =>
      new Response(null, {
        status: 302,
        headers: { Location: 'http://169.254.169.254/latest/meta-data/' },
      }),
  });
  assert.equal(redirectBlocked.response.status, null);
  assert.match(redirectBlocked.response.error ?? '', /Blocked SSRF/i);

  // Cross-origin benign redirect strips Authorization header
  let forwardedAuth: string | null = 'initial';
  const crossOriginRes = await executeHttpRequest({
    endpoint: createEmptyEndpoint({
      method: 'GET',
      url: 'http://127.0.0.1:9999/hop',
      auth: { type: 'bearer', token: 'super-secret-bearer-token' },
    }),
    environment: null,
    secrets: noopSecrets,
    blockCloudMetadata: true,
    fetchImpl: async (url, init) => {
      if (String(url).includes('9999')) {
        return new Response(null, {
          status: 302,
          headers: { Location: 'http://127.0.0.1:9998/final' },
        });
      }
      const hdrs = (init?.headers ?? {}) as Record<string, string>;
      forwardedAuth = hdrs.Authorization ?? hdrs.authorization ?? null;
      return new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    },
  });
  assert.equal(crossOriginRes.response.status, 200);
  assert.equal(forwardedAuth, null);
});

test('OpenAPI nested $ref dereferencing, required query params in Mock Server, and shellQuote escaping', async () => {
  const nestedOpenApi = JSON.stringify({
    openapi: '3.0.3',
    info: { title: 'Nested Ref API', version: '1.0.0' },
    paths: {
      '/orders': {
        get: {
          operationId: 'getOrder',
          parameters: [
            { name: 'tenantId', in: 'query', required: true, schema: { type: 'string' } },
          ],
          responses: {
            '200': {
              description: 'ok',
              content: {
                'application/json': {
                  schema: { $ref: '#/components/schemas/Order' },
                },
              },
            },
          },
        },
      },
    },
    components: {
      schemas: {
        Order: {
          type: 'object',
          required: ['id', 'user'],
          properties: {
            id: { type: 'string' },
            user: { $ref: '#/components/schemas/User' },
          },
        },
        User: {
          type: 'object',
          required: ['email'],
          properties: {
            email: { type: 'string' },
          },
        },
      },
    },
  });

  const col = importOpenApiDocument(nestedOpenApi, 'nested.json');
  const ep = col.endpoints[0]!;
  assert.equal(ep.params[0]?.required, true);
  assert.ok(ep.responseSchema);

  // OpenAPI components.schemas are preserved as first-class Data Models and resolved via buildSchemaRootDoc
  assert.ok(col.schemas && col.schemas.length >= 2);
  const validation = validateResponseAgainstSchema(
    { id: 'o1', user: {} },
    ep.responseSchema,
    buildSchemaRootDoc(col.schemas),
  );
  assert.equal(validation.valid, false);
  assert.ok(validation.violations.some((v) => v.path === '$.user.email'));

  // Mock Server rejects missing required query param with 400
  const mock = createLocalMockServer();
  try {
    const started = await mock.start([col], 0);
    const badRes = await fetch(`${started.baseUrl}/orders`);
    assert.equal(badRes.status, 400);
    const badJson = (await badRes.json()) as { error: string; missing: string[] };
    assert.equal(badJson.error, 'MOCK_MISSING_REQUIRED_PARAMS');
    assert.deepEqual(badJson.missing, ['tenantId']);

    const okRes = await fetch(`${started.baseUrl}/orders?tenantId=t-1`);
    assert.equal(okRes.status, 200);
  } finally {
    await mock.stop();
  }

  // shellQuote protects spaces and metacharacters
  assert.equal(shellQuote('docs/api spec;id.yaml'), "'docs/api spec;id.yaml'");
  assert.equal(shellQuote("it's.yaml"), "'it'\\''s.yaml'");
});

test('redactExecutionResponse scrubs vault secrets from assertions, schema violations, body, and redactedCurl', async () => {
  const vaultSecret = 'vault-secret-998877';
  const execRes = await executeHttpRequest({
    endpoint: createEmptyEndpoint({
      method: 'GET',
      url: 'http://127.0.0.1:9999/echo',
      assertions: [
        {
          id: 'a1',
          enabled: true,
          type: 'jsonpath-equals',
          expression: '$.echo',
          expected: 'safe',
        },
      ],
      responseSchema: {
        type: 'object',
        properties: { echo: { type: 'string', enum: ['safe'] } },
      },
    }),
    environment: {
      id: 'env-1',
      name: 'Dev',
      variables: [{ id: 'v1', key: 'secretKey', value: '', secret: true, enabled: true }],
      updatedAt: new Date().toISOString(),
    },
    secrets: {
      async getEnvSecret() {
        return vaultSecret;
      },
      async setEnvSecret() {},
    },
    fetchImpl: async () =>
      new Response(JSON.stringify({ echo: `leaked-${vaultSecret}` }), {
        status: 200,
        headers: { 'content-type': 'application/json', 'set-cookie': `sid=${vaultSecret}` },
      }),
  });

  const redacted = redactExecutionResponse(execRes.response, execRes.secretValues);
  assert.equal(redacted.body.includes(vaultSecret), false);
  assert.equal(redacted.headers['set-cookie'], '***REDACTED***');
  assert.equal(redacted.assertions[0]?.actual.includes(vaultSecret), false);
  assert.equal(redacted.assertions[0]?.message.includes(vaultSecret), false);
  assert.equal(redacted.schemaValidation?.violations[0]?.actual.includes(vaultSecret), false);
  assert.equal(redacted.schemaValidation?.violations[0]?.message.includes(vaultSecret), false);
});

test('OpenAPI 3.0 & Swagger 2.0 importer extracts rich docMeta (params, multi-status responses, security, requestBody, deprecated) and merges safely', () => {
  const openApi3 = `
openapi: 3.0.3
info:
  title: GitHub Sample
  version: 1.0.0
servers:
  - url: https://api.github.com
security:
  - BearerAuth: []
paths:
  /repos/{owner}/{repo}:
    parameters:
      - name: owner
        in: path
        required: true
        description: Path-level owner
        schema: { type: string }
      - name: repo
        in: path
        required: true
        schema: { type: string }
    patch:
      operationId: updateRepo
      summary: Update Repository
      description: Updates repository settings.
      deprecated: true
      tags: [repos]
      parameters:
        - name: owner
          in: path
          required: true
          description: Operation-level override owner
          schema: { type: string }
        - name: expand
          in: query
          description: Fields to expand
          schema:
            type: array
            items: { type: string }
            enum: [permissions, topics]
        - name: X-GitHub-Api-Version
          in: header
          required: true
          schema: { type: string, default: '2022-11-28' }
        - name: session_id
          in: cookie
          schema: { type: string }
      requestBody:
        required: true
        description: Repository patch payload
        content:
          application/json:
            schema:
              type: object
              required: [name]
              properties:
                name: { type: string }
                private: { type: boolean }
      responses:
        '404':
          description: Not Found
          content:
            application/json:
              schema:
                type: object
                properties: { message: { type: string } }
        '200':
          description: OK
          content:
            application/json:
              schema:
                type: object
                properties:
                  id: { type: integer }
                  full_name: { type: string }
        '400':
          description: Validation Failed
  /meta/public:
    get:
      operationId: getPublicMeta
      summary: Public Meta
      security: []
      responses:
        '200':
          description: OK
components:
  securitySchemes:
    BearerAuth:
      type: http
      scheme: bearer
      bearerFormat: JWT
      description: Personal access token
`;

  const col = importOpenApiDocument(openApi3, 'github.yaml');
  assert.equal(col.endpoints.length, 2);

  const patchEp = col.endpoints.find((e) => e.source?.operationId === 'updateRepo')!;
  assert.ok(patchEp.docMeta);
  assert.equal(patchEp.docMeta.deprecated, true);
  assert.deepEqual(patchEp.docMeta.tags, ['repos']);
  assert.equal(patchEp.docMeta.requestBodyContentType, 'application/json');
  assert.equal(patchEp.docMeta.requestBodyRequired, true);
  assert.equal(patchEp.docMeta.requestBodyDescription, 'Repository patch payload');

  // Parameters: operation-level owner overrides path-level owner; 4 locations captured
  const params = patchEp.docMeta.parameters ?? [];
  assert.equal(params.length, 5);
  const ownerParam = params.find((p) => p.in === 'path' && p.name === 'owner');
  assert.equal(ownerParam?.description, 'Operation-level override owner');
  const expandParam = params.find((p) => p.in === 'query' && p.name === 'expand');
  assert.equal(expandParam?.type, 'array<string>');
  assert.deepEqual(expandParam?.enum, ['permissions', 'topics']);
  const cookieParam = params.find((p) => p.in === 'cookie' && p.name === 'session_id');
  assert.ok(cookieParam);

  // Multi-status responses sorted: 200 first, then 400, 404
  const responses = patchEp.docMeta.responses ?? [];
  assert.deepEqual(
    responses.map((r) => r.statusCode),
    ['200', '400', '404'],
  );
  assert.equal(responses[0]?.contentType, 'application/json');
  assert.ok(responses[0]?.schema);
  assert.ok(responses[2]?.schema);
  assert.equal(responses[1]?.schema, undefined);

  // Security inherited from root + inferred bearer auth
  assert.equal(patchEp.docMeta.security?.length, 1);
  assert.equal(patchEp.docMeta.security?.[0]?.scheme, 'bearer');
  assert.equal(patchEp.docMeta.security?.[0]?.bearerFormat, 'JWT');
  assert.deepEqual(patchEp.auth, { type: 'bearer', token: '' });

  // Operation-level security: [] clears root security
  const publicEp = col.endpoints.find((e) => e.source?.operationId === 'getPublicMeta')!;
  assert.equal(publicEp.docMeta?.security, undefined);
  assert.deepEqual(publicEp.auth, { type: 'none' });

  // Idempotent merge preserves existing user-configured auth token & updates docMeta
  const withUserToken = {
    ...col,
    endpoints: col.endpoints.map((ep) =>
      ep.id === patchEp.id
        ? { ...ep, auth: { type: 'bearer' as const, token: 'my-secret-token' } }
        : ep,
    ),
  };
  const merged = mergeImportedCollection([withUserToken], col);
  const mergedPatch = merged.collections[0]!.endpoints.find((e) => e.id === patchEp.id)!;
  assert.deepEqual(mergedPatch.auth, { type: 'bearer', token: 'my-secret-token' });
  assert.equal(mergedPatch.docMeta?.responses?.length, 3);
});

test('DocView and TryItDrawer render OpenAPI docMeta (auth, grouped params, multi-status responses, schema, live response) cleanly via SSR', async () => {
  const React = await import('react');
  const { renderToStaticMarkup } = await import('react-dom/server');
  const { pathToFileURL } = await import('node:url');
  const { resolve } = await import('node:path');
  const docViewUrl = pathToFileURL(
    resolve('examples/plugins/api-studio/src/client/components/DocView.tsx'),
  ).href;
  const drawerUrl = pathToFileURL(
    resolve('examples/plugins/api-studio/src/client/components/TryItDrawer.tsx'),
  ).href;
  const { DocView } = (await import(docViewUrl)) as {
    DocView: React.ComponentType<Record<string, unknown>>;
  };
  const { TryItDrawer } = (await import(drawerUrl)) as {
    TryItDrawer: React.ComponentType<Record<string, unknown>>;
  };
  const { createTranslator } = await import('../examples/plugins/api-studio/src/client/i18n.js');

  const col = importOpenApiDocument(
    `openapi: 3.0.3
info: { title: Sample API, version: 1.0.0 }
servers: [{ url: https://api.example.com }]
security: [{ BearerAuth: [] }]
paths:
  /items/{id}:
    get:
      summary: Get Item
      description: Fetches a single item.
      tags: [Items]
      parameters:
        - name: id
          in: path
          required: true
          schema: { type: string }
        - name: include
          in: query
          schema: { type: string, enum: [meta, owner] }
      responses:
        '200':
          description: OK
          content:
            application/json:
              schema:
                type: object
                properties: { id: { type: string }, title: { type: string } }
        '404':
          description: Not Found
components:
  securitySchemes:
    BearerAuth:
      type: http
      scheme: bearer
`,
    'sample.yaml',
  );

  const ep = col.endpoints[0]!;
  const stubEl = (tag: string) =>
    function Stub(props: Record<string, unknown>) {
      return React.createElement(
        tag,
        { 'data-stub': tag },
        String(props.code ?? props.contentType ?? ''),
      );
    };

  const ui = {
    Button: stubEl('button'),
    Badge: stubEl('span'),
    Input: (props: Record<string, unknown>) =>
      React.createElement('input', { value: String(props.value ?? ''), readOnly: true }),
    Switch: stubEl('input'),
    CodeViewer: stubEl('pre'),
    SchemaViewer: stubEl('div'),
  } as never;

  const activeTab = {
    tabId: `tab-${ep.id}`,
    collectionId: col.id,
    endpoint: ep,
    dirty: false,
    sending: false,
    response: {
      status: 200,
      statusText: 'OK',
      ok: true,
      durationMs: 42,
      sizeBytes: 128,
      truncated: false,
      headers: {
        'content-type': 'application/json',
        'set-cookie': 'sid=abc123; Path=/; HttpOnly; Secure',
      },
      body: '{"id":"1","title":"Demo"}',
      contentType: 'application/json',
      assertions: [],
      extractions: [],
      resolvedUrl: 'https://api.example.com/items/1',
      timestamp: new Date().toISOString(),
    },
  };

  const store = {
    collections: [col],
    viewMode: 'doc',
    tryItDrawerOpen: true,
  } as never;

  const actions = {
    setViewMode: () => {},
    toggleTryItDrawer: () => {},
    updateActiveEndpoint: () => {},
    sendActiveRequest: async () => {},
  } as never;

  const sdk = {
    ui: { toast: () => {} },
    workbench: { chat: { insertToComposer: async () => ({ ok: true }) } },
  } as never;

  const t = createTranslator('zh');

  const docHtml = renderToStaticMarkup(
    React.createElement(DocView, { store, activeTab, actions, sdk, ui, t }),
  );
  assert.ok(docHtml.includes('Get Item'));
  assert.ok(docHtml.includes('Fetches a single item.'));
  assert.ok(docHtml.includes('Authorization: Bearer'));
  assert.ok(docHtml.includes('Path 参数'));
  assert.ok(docHtml.includes('Query 参数'));
  assert.ok(docHtml.includes('404'));
  assert.ok(docHtml.includes('application/json'));
  assert.ok(docHtml.includes('MCP / 交给 AI'));
  assert.ok(docHtml.includes('复制页面'));

  const drawerHtml = renderToStaticMarkup(
    React.createElement(TryItDrawer, { activeTab, actions, sdk, ui, t }),
  );
  assert.ok(drawerHtml.includes('在线运行'));
  assert.ok(drawerHtml.includes('https://api.example.com/items/{id}'));
  assert.ok(drawerHtml.includes('42ms'));
  assert.ok(drawerHtml.includes('Demo'));
  assert.ok(drawerHtml.includes('Cookie (1)'));
});

test('OpenAPI importer preserves $ref sibling metadata and resolves nested $ref array parameter items', () => {
  const spec = `
openapi: 3.0.3
info: { title: Ref Edge Cases, version: 1.0.0 }
servers: [{ url: https://api.example.com }]
paths:
  /search:
    get:
      summary: Search
      parameters:
        - name: tags
          in: query
          schema:
            type: array
            items:
              $ref: '#/components/schemas/TagName'
      responses:
        '200':
          description: OK
          content:
            application/json:
              schema:
                type: object
                properties:
                  owner:
                    $ref: '#/components/schemas/User'
                    description: Overridden owner description
                    nullable: true
components:
  schemas:
    TagName:
      type: string
    User:
      type: object
      properties:
        id: { type: integer }
`;
  const col = importOpenApiDocument(spec, 'refs.yaml');
  const ep = col.endpoints[0]!;
  const tagsParam = ep.docMeta?.parameters?.find((p) => p.name === 'tags');
  assert.equal(tagsParam?.type, 'array<string>');

  const ownerProp = (ep.responseSchema?.properties as Record<string, Record<string, unknown>>)
    ?.owner;
  assert.equal(ownerProp?.$ref, '#/components/schemas/User');
  assert.equal(ownerProp?.description, 'Overridden owner description');
  assert.equal(ownerProp?.nullable, true);
  const resolvedOwner = resolveSchemaRef(ownerProp, buildSchemaRootDoc(col.schemas));
  assert.equal(resolvedOwner?.type, 'object');
  assert.equal(resolvedOwner?.description, 'Overridden owner description');
  assert.equal(resolvedOwner?.nullable, true);
});

test('Exporters generate redacted Markdown, OpenAPI 3.0 snippet, TypeScript types (with circular guard), cURL, and AI prompts', () => {
  const secretToken = 'ghp_super_secret_token_999';
  const ep = createEmptyEndpoint({
    name: 'Create Order',
    method: 'POST',
    url: 'https://api.example.com/v1/orders/{orgId}',
    description: 'Creates a new order.',
    auth: { type: 'bearer', token: secretToken },
    headers: [
      { id: 'h1', key: 'X-Api-Key', value: 'raw-api-key-secret', enabled: true },
      { id: 'h2', key: 'X-Trace-Id', value: 'trace-123', enabled: true },
    ],
    body: { mode: 'json', content: '{"amount":42}' },
    requestSchema: {
      type: 'object',
      required: ['amount'],
      properties: {
        amount: { type: 'integer' },
        note: { type: 'string', nullable: true },
      },
    },
    docMeta: {
      tags: ['Orders'],
      parameters: [
        { name: 'orgId', in: 'path', required: true, type: 'string', description: 'Org ID' },
        { name: 'dryRun', in: 'query', required: false, type: 'boolean', defaultValue: 'false' },
      ],
      requestBodyContentType: 'application/json',
      requestBodyRequired: true,
      responses: [
        {
          statusCode: '201',
          description: 'Created',
          contentType: 'application/json',
          schema: {
            type: 'object',
            required: ['id'],
            properties: {
              id: { type: 'string' },
              status: { type: 'string', enum: ['pending', 'paid'] },
            },
          },
        },
      ],
    },
  });

  // Markdown export includes metadata and never leaks secrets
  const md = exportEndpointAsMarkdown(ep, 'zh');
  assert.ok(md.includes('# Create Order'));
  assert.ok(md.includes('`POST` `https://api.example.com/v1/orders/{orgId}`'));
  assert.ok(md.includes('orgId'));
  assert.equal(md.includes(secretToken), false);
  assert.equal(md.includes('raw-api-key-secret'), false);

  // OpenAPI 3.0.3 snippet is valid JSON with path, params, and responses
  const oasJson = exportEndpointAsOpenApiSnippet(ep);
  const oas = JSON.parse(oasJson) as {
    openapi: string;
    paths: Record<
      string,
      Record<
        string,
        { summary: string; parameters?: unknown[]; responses?: Record<string, unknown> }
      >
    >;
  };
  assert.equal(oas.openapi, '3.0.3');
  const op = oas.paths['/v1/orders/{orgId}']?.post;
  assert.ok(op);
  assert.equal(op.summary, 'Create Order');
  assert.equal(op.parameters?.length, 2);
  assert.ok(op.responses?.['201']);

  // TypeScript export generates request & response types and survives circular schemas
  const circularSchema: Record<string, unknown> = {
    type: 'object',
    properties: { id: { type: 'string' } },
  };
  (circularSchema.properties as Record<string, unknown>).parent = circularSchema;
  const epCircular = {
    ...ep,
    responseSchema: circularSchema,
    docMeta: {
      ...ep.docMeta,
      responses: [
        {
          statusCode: '200',
          description: 'OK',
          contentType: 'application/json',
          schema: circularSchema,
        },
      ],
    },
  };
  const ts = exportEndpointAsTypeScript(epCircular);
  assert.ok(ts.includes('export type CreateOrderRequest'));
  assert.ok(ts.includes('export interface CreateOrderParams'));
  assert.ok(ts.includes('export type CreateOrderResponse'));
  assert.ok(ts.includes('circular'));

  // cURL export redacts bearer token and sensitive headers
  const curl = buildEndpointCurl(ep);
  assert.ok(curl.includes('curl -X POST'));
  assert.equal(curl.includes(secretToken), false);
  assert.equal(curl.includes('raw-api-key-secret'), false);
  assert.ok(curl.includes('trace-123'));

  // AI prompt works in both zh and en without leaking secrets
  const aiZh = buildEndpointAiPrompt(ep, 'zh');
  const aiEn = buildEndpointAiPrompt(ep, 'en');
  assert.ok(aiZh.includes('Create Order'));
  assert.ok(aiEn.includes('Create Order'));
  assert.equal(aiZh.includes(secretToken), false);
});

test('parseSetCookieHeaders handles multiple cookies with Expires dates and buildResponseDownloadFilename sanitizes names', () => {
  const cookies = parseSetCookieHeaders({
    'Set-Cookie':
      'session_id=abc123; Path=/api; Domain=example.com; Expires=Wed, 21 Oct 2026 07:28:00 GMT; Max-Age=3600; HttpOnly; Secure; SameSite=Lax, theme=dark; Path=/',
  });
  assert.equal(cookies.length, 2);
  assert.equal(cookies[0]?.name, 'session_id');
  assert.equal(cookies[0]?.value, 'abc123');
  assert.equal(cookies[0]?.path, '/api');
  assert.equal(cookies[0]?.domain, 'example.com');
  assert.equal(cookies[0]?.expires, 'Wed, 21 Oct 2026 07:28:00 GMT');
  assert.equal(cookies[0]?.maxAge, '3600');
  assert.equal(cookies[0]?.httpOnly, true);
  assert.equal(cookies[0]?.secure, true);
  assert.equal(cookies[0]?.sameSite, 'Lax');
  assert.equal(cookies[1]?.name, 'theme');
  assert.equal(cookies[1]?.value, 'dark');
  assert.equal(cookies[1]?.path, '/');

  assert.equal(
    buildResponseDownloadFilename('Get User / Profile', 'application/json; charset=utf-8'),
    'get-user-profile.json',
  );
  assert.equal(buildResponseDownloadFilename('Feed XML', 'application/xml'), 'feed-xml.xml');
  assert.equal(buildResponseDownloadFilename('Landing Page', 'text/html'), 'landing-page.html');
  assert.equal(buildResponseDownloadFilename('!!!', 'text/plain'), 'response.txt');
});

test('Exporters redact URL query secrets, userinfo, template URL queries, and raw JSON body credentials; Set-Cookie splits when Expires is last attribute', async () => {
  const secretUrlEp = createEmptyEndpoint({
    name: 'Auth Login',
    method: 'POST',
    url: 'https://admin:topsecretpass@api.example.com/v1/login?api_key=sk_live_987654&view=full',
    body: {
      mode: 'json',
      content: '{"username":"alice","password":"my-raw-password","api_key":"body-secret-key"}',
    },
  });

  const md = exportEndpointAsMarkdown(secretUrlEp, 'en');
  assert.equal(md.includes('topsecretpass'), false);
  assert.equal(md.includes('sk_live_987654'), false);
  assert.equal(md.includes('my-raw-password'), false);
  assert.equal(md.includes('body-secret-key'), false);
  assert.ok(md.includes('***REDACTED***'));
  assert.ok(md.includes('alice'));

  const ts = exportEndpointAsTypeScript(secretUrlEp);
  assert.equal(ts.includes('topsecretpass'), false);
  assert.equal(ts.includes('sk_live_987654'), false);

  const ai = buildEndpointAiPrompt(secretUrlEp, 'zh');
  assert.equal(ai.includes('my-raw-password'), false);
  assert.equal(ai.includes('sk_live_987654'), false);

  // buildEndpointCurl must also redact userinfo, query secrets, raw JSON body secrets, and template URL secrets
  const curlSecret = buildEndpointCurl(secretUrlEp);
  assert.equal(curlSecret.includes('topsecretpass'), false);
  assert.equal(curlSecret.includes('sk_live_987654'), false);
  assert.equal(curlSecret.includes('my-raw-password'), false);
  assert.equal(curlSecret.includes('body-secret-key'), false);

  // Empty-name Markdown heading must also redact URL secrets
  const unnamedMd = exportEndpointAsMarkdown({ ...secretUrlEp, name: '' }, 'en');
  assert.equal(unnamedMd.includes('topsecretpass'), false);
  assert.equal(unnamedMd.includes('sk_live_987654'), false);

  // Token-level nullable check must not skip enum values containing substring "null"
  const nullableEp = createEmptyEndpoint({
    name: 'Null Enum',
    method: 'GET',
    url: 'https://api.example.com/null-enum',
    responseSchema: { type: 'string', enum: ['null_value'], nullable: true },
  });
  const nullableTs = exportEndpointAsTypeScript(nullableEp);
  assert.ok(nullableTs.includes('("null_value") | null'));

  // Template URL with query secret must strip query string in OpenAPI paths key
  const tplEp = createEmptyEndpoint({
    name: 'Template Query',
    method: 'GET',
    url: '{{baseUrl}}/v1/items?token=secret_tpl_tok',
  });
  const oas = JSON.parse(exportEndpointAsOpenApiSnippet(tplEp)) as {
    paths: Record<string, unknown>;
  };
  assert.ok(oas.paths['/v1/items']);
  assert.equal(JSON.stringify(oas).includes('secret_tpl_tok'), false);
  const tplCurl = buildEndpointCurl(tplEp);
  assert.equal(tplCurl.includes('secret_tpl_tok'), false);
  const tplUserinfoEp = createEmptyEndpoint({
    name: 'Template Userinfo',
    method: 'GET',
    url: 'https://u:tplpass@{{host}}/items?token=tok123',
  });
  const tplUserinfoMd = exportEndpointAsMarkdown(tplUserinfoEp, 'en');
  assert.equal(tplUserinfoMd.includes('tplpass'), false);
  assert.equal(tplUserinfoMd.includes('tok123'), false);

  // Expires as the LAST attribute before ", next=val" must still split both cookies
  const cookies = parseSetCookieHeaders({
    'set-cookie': 'a=1; Expires=Wed, 21 Oct 2026 07:28:00 GMT, b=2; Path=/app',
  });
  assert.equal(cookies.length, 2);
  assert.equal(cookies[0]?.name, 'a');
  assert.equal(cookies[0]?.expires, 'Wed, 21 Oct 2026 07:28:00 GMT');
  assert.equal(cookies[1]?.name, 'b');
  assert.equal(cookies[1]?.value, '2');
  assert.equal(cookies[1]?.path, '/app');

  // SSR coverage for ResponseViewer Cookie tab & Download button + Sidebar Ctrl+K kbd badge
  const React = await import('react');
  const { renderToStaticMarkup } = await import('react-dom/server');
  const { pathToFileURL } = await import('node:url');
  const { resolve } = await import('node:path');
  const rvUrl = pathToFileURL(
    resolve('examples/plugins/api-studio/src/client/components/ResponseViewer.tsx'),
  ).href;
  const sbUrl = pathToFileURL(
    resolve('examples/plugins/api-studio/src/client/components/Sidebar.tsx'),
  ).href;
  const { ResponseViewer } = (await import(rvUrl)) as {
    ResponseViewer: React.ComponentType<Record<string, unknown>>;
  };
  const { Sidebar } = (await import(sbUrl)) as {
    Sidebar: React.ComponentType<Record<string, unknown>>;
  };
  const { createTranslator } = await import('../examples/plugins/api-studio/src/client/i18n.js');
  const t = createTranslator('zh');
  const stubEl = (tag: string) =>
    function Stub(props: Record<string, unknown>) {
      return React.createElement(tag, null, props.children as React.ReactNode);
    };
  const ui = {
    Button: stubEl('button'),
    Badge: stubEl('span'),
    Input: stubEl('input'),
    Switch: stubEl('input'),
    CodeViewer: stubEl('pre'),
    SchemaViewer: stubEl('div'),
  } as never;

  const rvHtml = renderToStaticMarkup(
    React.createElement(ResponseViewer, {
      store: { batchRun: null, collections: [] },
      activeTab: {
        tabId: 't1',
        collectionId: null,
        endpoint: secretUrlEp,
        dirty: false,
        sending: false,
        response: {
          status: 200,
          statusText: 'OK',
          ok: true,
          durationMs: 12,
          sizeBytes: 32,
          truncated: false,
          headers: {
            'content-type': 'application/json',
            'set-cookie': 'sid=1; Expires=Wed, 21 Oct 2026 07:28:00 GMT, theme=dark; Path=/',
          },
          body: '{"ok":true}',
          contentType: 'application/json',
          assertions: [],
          extractions: [],
          resolvedUrl: 'https://api.example.com/v1/login',
          timestamp: new Date().toISOString(),
        },
      },
      actions: {},
      sdk: {
        ui: { toast: () => {} },
        workbench: { chat: { insertToComposer: async () => ({ ok: true }) } },
      },
      ui,
      t,
    }),
  );
  assert.ok(rvHtml.includes('Cookie (2)'));
  assert.ok(rvHtml.includes('下载'));

  const sbHtml = renderToStaticMarkup(
    React.createElement(Sidebar, {
      store: {
        sidebarCollapsed: false,
        sidebarMode: 'collections',
        collections: [],
        history: [],
        tabs: [],
        activeTabId: null,
      },
      actions: {},
      ui,
      t,
    }),
  );
  assert.ok(sbHtml.includes('as-kbd-hint'));
  assert.ok(sbHtml.includes('Ctrl+K') || sbHtml.includes('⌘K'));
  assert.ok(createTranslator('zh')('docCopyFailed').length > 0);
  assert.ok(createTranslator('en')('docCopyFailed').length > 0);
  assert.ok(createTranslator('zh')('docInsertFailed').length > 0);
  assert.ok(createTranslator('en')('docInsertFailed').length > 0);
});

test('Step 3.5: OpenAPI version/servers extraction, multi-server URL swap, redacted multi-lang code samples, request cookies, and SSR UI', async () => {
  const {
    buildEndpointCodeSample,
    matchEndpointServerUrl,
    parseRequestCookieHeader,
    replaceEndpointServerUrl,
    serializeRequestCookieHeader,
  } = await import('../examples/plugins/api-studio/src/shared/exporters.js');

  const multiServerYaml = `
openapi: 3.0.3
info:
  title: Payments API
  version: 2.4.0
  description: Core billing and payouts API
servers:
  - url: https://api.payments.example.com/{env}
    description: Production
    variables:
      env:
        default: v2
  - url: https://sandbox.payments.example.com/v2
    description: Sandbox
paths:
  /charges/{id}:
    post:
      summary: Capture Charge
      responses:
        '200':
          description: Captured
          content:
            application/json:
              schema:
                type: object
                properties:
                  chargeId: { type: string }
                  amount: { type: integer }
`;

  const col = importOpenApiDocument(multiServerYaml, 'payments.yaml');
  assert.equal(col.version, '2.4.0');
  assert.equal(col.description, 'Core billing and payouts API');
  assert.equal(col.servers?.length, 2);
  assert.equal(col.servers?.[0]?.url, 'https://api.payments.example.com/v2');
  assert.equal(col.servers?.[0]?.description, 'Production');
  assert.equal(col.servers?.[1]?.url, 'https://sandbox.payments.example.com/v2');

  // Swagger 2.0 multi-scheme servers
  const swagger2 = importOpenApiDocument(
    JSON.stringify({
      swagger: '2.0',
      info: { title: 'Legacy API', version: '1.2' },
      host: 'legacy.example.com',
      basePath: '/api',
      schemes: ['https', 'http'],
      paths: { '/ping': { get: { responses: { '200': { description: 'OK' } } } } },
    }),
    'legacy.json',
  );
  assert.equal(swagger2.version, '1.2');
  assert.deepEqual(
    swagger2.servers?.map((s) => s.url),
    ['https://legacy.example.com/api', 'http://legacy.example.com/api'],
  );

  // Merge preserves/updates version & servers
  const merged = mergeImportedCollection([{ ...col, version: '2.0.0', servers: undefined }], col);
  assert.equal(merged.collections[0]?.version, '2.4.0');
  assert.equal(merged.collections[0]?.servers?.length, 2);

  // Server URL matching and replacement preserves path, template braces, and query
  const servers = col.servers!;
  const origUrl = 'https://api.payments.example.com/v2/charges/{id}?expand=receipt';
  assert.equal(matchEndpointServerUrl(origUrl, servers), 'https://api.payments.example.com/v2');
  assert.equal(
    replaceEndpointServerUrl(origUrl, servers, 'https://sandbox.payments.example.com/v2'),
    'https://sandbox.payments.example.com/v2/charges/{id}?expand=receipt',
  );
  assert.equal(
    replaceEndpointServerUrl(
      '{{baseUrl}}/charges/{id}',
      servers,
      'https://sandbox.payments.example.com/v2',
    ),
    'https://sandbox.payments.example.com/v2/charges/{id}',
  );

  // Multi-language code samples strictly redact every secret channel
  const secretEp = createEmptyEndpoint({
    name: 'Capture Charge',
    method: 'POST',
    url: 'https://user:urlpass-1@api.payments.example.com/v2/charges/ch_1?api_key=qsec-2',
    params: [
      { id: 'p1', key: 'expand', value: 'receipt', enabled: true },
      { id: 'p2', key: 'access_token', value: 'qsec-3', enabled: true },
    ],
    headers: [
      { id: 'h1', key: 'X-Trace', value: 'tr-1', enabled: true },
      { id: 'h2', key: 'Cookie', value: 'sid=cksec-4', enabled: true },
    ],
    auth: { type: 'bearer', token: 'bsec-5' },
    body: { mode: 'json', content: '{"amount":100,"client_secret":"bodysec-6"}' },
  });

  for (const lang of ['curl', 'javascript', 'python', 'go'] as const) {
    const code = buildEndpointCodeSample(secretEp, lang);
    for (const secret of ['urlpass-1', 'qsec-2', 'qsec-3', 'cksec-4', 'bsec-5', 'bodysec-6']) {
      assert.equal(code.includes(secret), false, `${lang} sample leaked ${secret}`);
    }
    assert.ok(code.includes('***REDACTED***'), `${lang} sample should contain redacted markers`);
  }
  assert.ok(buildEndpointCodeSample(secretEp, 'javascript').includes('await fetch('));
  assert.ok(buildEndpointCodeSample(secretEp, 'python').includes('requests.request('));
  assert.ok(buildEndpointCodeSample(secretEp, 'go').includes('http.NewRequest('));

  // Request Cookie parse & serialize (with header injection sanitization)
  const parsedCookies = parseRequestCookieHeader('sid=abc123; theme=dark; empty=');
  assert.equal(parsedCookies.length, 3);
  assert.equal(parsedCookies[0]?.key, 'sid');
  assert.equal(parsedCookies[0]?.value, 'abc123');
  const serialized = serializeRequestCookieHeader([
    { key: 'sid', value: 'abc;evil\r\nX-Bad: 1', enabled: true },
    { key: 'ignored', value: 'off', enabled: false },
    { key: 'theme', value: 'dark', enabled: true },
  ]);
  assert.equal(serialized.includes('\r'), false);
  assert.equal(serialized.includes('\n'), false);
  assert.equal(serialized, 'sid=abcevilX-Bad: 1; theme=dark');

  // SSR render of DocView & TryItDrawer for Step 3.5 UI
  const React = await import('react');
  const { renderToStaticMarkup } = await import('react-dom/server');
  const { pathToFileURL } = await import('node:url');
  const { resolve } = await import('node:path');
  const { DocView } = (await import(
    pathToFileURL(resolve('examples/plugins/api-studio/src/client/components/DocView.tsx')).href
  )) as { DocView: React.ComponentType<Record<string, unknown>> };
  const { TryItDrawer } = (await import(
    pathToFileURL(resolve('examples/plugins/api-studio/src/client/components/TryItDrawer.tsx')).href
  )) as { TryItDrawer: React.ComponentType<Record<string, unknown>> };
  const { createTranslator } = await import('../examples/plugins/api-studio/src/client/i18n.js');

  const tZh = createTranslator('zh');
  const stubEl = (tag: string) =>
    function Stub(props: Record<string, unknown>) {
      return React.createElement(tag, null, props.children as React.ReactNode);
    };
  const ui = {
    Button: stubEl('button'),
    Badge: stubEl('span'),
    Input: stubEl('input'),
    Switch: stubEl('input'),
    CodeViewer: stubEl('pre'),
    SchemaViewer: stubEl('div'),
  } as never;
  const sdk = {
    ui: { toast: () => {} },
    workbench: { chat: { insertToComposer: async () => ({ ok: true }) } },
  };

  const docHtml = renderToStaticMarkup(
    React.createElement(DocView, {
      store: { locale: 'zh', collections: [col], tryItDrawerOpen: false },
      activeTab: {
        tabId: 'tab-1',
        collectionId: col.id,
        endpoint: col.endpoints[0]!,
        dirty: false,
        sending: false,
        response: null,
      },
      actions: {
        updateActiveEndpoint: () => {},
        toggleTryItDrawer: () => {},
        setViewMode: () => {},
      },
      sdk,
      ui,
      t: tZh,
    }),
  );
  assert.ok(docHtml.includes('v2.4.0'), 'DocView should show collection version badge');
  assert.ok(docHtml.includes('as-doc-server-select'), 'DocView should render multi-server select');
  assert.ok(docHtml.includes('代码示例'), 'DocView should render Code Samples section');
  assert.ok(docHtml.includes('JavaScript') && docHtml.includes('Python') && docHtml.includes('Go'));
  assert.ok(
    docHtml.includes('示例'),
    'DocView should offer Schema | Example toggle when schema exists',
  );

  const tryHtml = renderToStaticMarkup(
    React.createElement(TryItDrawer, {
      activeTab: {
        tabId: 'tab-1',
        collectionId: col.id,
        endpoint: secretEp,
        dirty: false,
        sending: false,
        response: {
          status: 200,
          statusText: 'OK',
          ok: true,
          durationMs: 18,
          sizeBytes: 24,
          truncated: false,
          headers: { 'content-type': 'application/json' },
          body: '{"ok":true}',
          contentType: 'application/json',
          assertions: [],
          extractions: [],
          resolvedUrl: 'https://api.payments.example.com/v2/charges/ch_1',
          timestamp: new Date().toISOString(),
        },
      },
      actions: {
        updateActiveEndpoint: () => {},
        toggleTryItDrawer: () => {},
        sendActiveRequest: async () => {},
      },
      sdk,
      ui,
      t: tZh,
    }),
  );
  assert.ok(tryHtml.includes('添加 Cookie'), 'TryItDrawer should render + Cookie editor');
  assert.ok(
    tryHtml.includes('Pretty') && tryHtml.includes('Raw'),
    'TryItDrawer should render Pretty/Raw toggle',
  );
});

test('Step 3.5 security & parity edge cases: fragment redaction, malformed JSON body, curl params/apikey, formRows, and relative "/" server', async () => {
  const { buildEndpointCodeSample, matchEndpointServerUrl, replaceEndpointServerUrl } =
    await import('../examples/plugins/api-studio/src/shared/exporters.js');

  // 1. URL fragment + malformed JSON body + curl params/apikey parity
  const edgeEp = createEmptyEndpoint({
    name: 'OAuth Callback',
    method: 'POST',
    url: 'https://api.example.com/v1/oauth#access_token=fragsec-1&state=ok',
    params: [{ id: 'p1', key: 'expand', value: 'profile', enabled: true }],
    auth: { type: 'apikey', key: 'api_key', value: 'qkey-2', in: 'query' },
    body: { mode: 'raw', content: '{"password": "malformed-body-sec-3",}' },
  });

  for (const lang of ['curl', 'javascript', 'python', 'go'] as const) {
    const code = buildEndpointCodeSample(edgeEp, lang);
    assert.equal(code.includes('fragsec-1'), false, `${lang} leaked fragment secret`);
    assert.equal(code.includes('qkey-2'), false, `${lang} leaked query apikey`);
    assert.equal(
      code.includes('malformed-body-sec-3'),
      false,
      `${lang} leaked malformed JSON secret`,
    );
    assert.ok(
      code.includes('?expand=profile&api_key='),
      `${lang} must append query params before #fragment`,
    );
    assert.ok(
      code.includes('#access_token='),
      `${lang} must preserve redacted #fragment after query params`,
    );
    assert.ok(
      code.indexOf('?expand=profile') < code.indexOf('#access_token='),
      `${lang} query must precede #fragment`,
    );
  }

  // 2. form-urlencoded formRows across all 4 languages
  const formEp = createEmptyEndpoint({
    name: 'Token Exchange',
    method: 'POST',
    url: 'https://auth.example.com/oauth/token',
    body: {
      mode: 'form-urlencoded',
      content: '',
      formRows: [
        { id: 'f1', key: 'grant_type', value: 'client_credentials', enabled: true },
        { id: 'f2', key: 'client_secret', value: 'formsec-4', enabled: true },
      ],
    },
  });
  for (const lang of ['curl', 'javascript', 'python', 'go'] as const) {
    const code = buildEndpointCodeSample(formEp, lang);
    assert.equal(code.includes('formsec-4'), false, `${lang} leaked formRows secret`);
    assert.ok(code.includes('grant_type'), `${lang} must serialize formRows`);
    assert.ok(code.includes('***REDACTED***'), `${lang} must redact sensitive formRows key`);
  }

  // 3. Relative '/' server matching & switching + query encoding preservation
  const relServers = [
    { url: 'https://api.example.com/v2', description: 'Prod' },
    { url: '/', description: 'Same Origin' },
  ];
  assert.equal(matchEndpointServerUrl('/charges/{id}', relServers), '/');
  assert.equal(
    replaceEndpointServerUrl(
      'https://api.example.com/v2/charges/{id}?filter=%7B%22a%22%3A1%7D',
      relServers,
      '/',
    ),
    '/charges/{id}?filter=%7B%22a%22%3A1%7D',
  );
  assert.equal(
    replaceEndpointServerUrl(
      '/charges/{id}?filter=%7B%22a%22%3A1%7D',
      relServers,
      'https://api.example.com/v2',
    ),
    'https://api.example.com/v2/charges/{id}?filter=%7B%22a%22%3A1%7D',
  );

  // 4. Swagger 2.0 basePath without leading slash
  const swaggerNoSlash = importOpenApiDocument(
    JSON.stringify({
      swagger: '2.0',
      info: { title: 'No Slash', version: '1.0' },
      host: 'api.example.com',
      basePath: 'v1',
      schemes: ['https'],
      paths: { '/ok': { get: { responses: { '200': { description: 'OK' } } } } },
    }),
    'noslash.json',
  );
  assert.equal(swaggerNoSlash.servers?.[0]?.url, 'https://api.example.com/v1');
});

test('API Hub public templates parse cleanly, match endpoint counts, filter accurately, and merge idempotently', () => {
  assert.ok(API_HUB_TEMPLATES.length >= 6);

  for (const tpl of API_HUB_TEMPLATES) {
    const raw = serializeHubTemplateSpec(tpl);
    const parsed = autoImportSpec(raw, `api-hub:${tpl.id}`);
    assert.equal(parsed.kind, 'openapi', `${tpl.id} must parse as OpenAPI`);
    assert.equal(
      parsed.collection.endpoints.length,
      tpl.endpointCount,
      `${tpl.id} endpointCount metadata must match parsed endpoint count`,
    );
    assert.ok(
      (parsed.collection.servers?.length ?? 0) >= 1,
      `${tpl.id} must declare at least one server`,
    );
    assert.equal(parsed.collection.source?.origin, `api-hub:${tpl.id}`);

    // Idempotent re-import via mergeImportedCollection
    const firstMerge = mergeImportedCollection([], parsed.collection);
    assert.equal(firstMerge.added, tpl.endpointCount);
    const secondMerge = mergeImportedCollection(firstMerge.collections, parsed.collection);
    assert.equal(secondMerge.added, 0, `${tpl.id} re-import must not duplicate endpoints`);
    assert.equal(secondMerge.updated, tpl.endpointCount);
    assert.equal(secondMerge.collections.length, 1);
  }

  // Category & keyword filtering
  const aiTemplates = filterHubTemplates(API_HUB_TEMPLATES, '', 'ai');
  assert.ok(aiTemplates.length >= 2);
  assert.ok(aiTemplates.every((t) => t.category === 'ai'));

  const zhMatch = filterHubTemplates(API_HUB_TEMPLATES, '支付', 'all');
  assert.equal(zhMatch.length, 1);
  assert.equal(zhMatch[0]?.id, 'stripe-payments');

  const tagMatch = filterHubTemplates(API_HUB_TEMPLATES, 'claude', 'all');
  assert.equal(tagMatch.length, 1);
  assert.equal(tagMatch[0]?.id, 'anthropic-messages');

  const noMatch = filterHubTemplates(API_HUB_TEMPLATES, 'nonexistent-xyz', 'all');
  assert.equal(noMatch.length, 0);
});

test('fetchRemoteSpecSafely enforces SSRF, DNS rebinding, redirect, size limit, and URL redaction', async () => {
  const sampleSpec = JSON.stringify({
    openapi: '3.0.3',
    info: { title: 'Remote Petstore', version: '1.0.0' },
    paths: {
      '/pets': {
        get: {
          summary: 'List Pets',
          responses: { '200': { description: 'OK' } },
        },
      },
    },
  });

  // 1. Valid 200 fetch
  const ok = await fetchRemoteSpecSafely({
    url: 'https://specs.example.com/openapi.json',
    dnsLookup: async () => [{ address: '93.184.216.34', family: 4 }],
    fetchImpl: async () =>
      new Response(sampleSpec, {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
  });
  assert.equal(ok.finalUrl, 'https://specs.example.com/openapi.json');
  assert.equal(ok.text, sampleSpec);

  // 2. Direct cloud metadata & IPv4-mapped IPv6 blocked before network call
  let fetchCalled = false;
  await assert.rejects(
    () =>
      fetchRemoteSpecSafely({
        url: 'http://169.254.169.254/latest/meta-data/',
        fetchImpl: async () => {
          fetchCalled = true;
          return new Response('{}');
        },
      }),
    /Blocked SSRF/i,
  );
  await assert.rejects(
    () =>
      fetchRemoteSpecSafely({
        url: 'http://[::ffff:169.254.169.254]/spec.json',
        fetchImpl: async () => {
          fetchCalled = true;
          return new Response('{}');
        },
      }),
    /Blocked SSRF/i,
  );
  assert.equal(fetchCalled, false);

  // 3. DNS rebinding to link-local metadata IP blocked
  await assert.rejects(
    () =>
      fetchRemoteSpecSafely({
        url: 'https://rebind.example.test/openapi.json',
        dnsLookup: async () => [{ address: '169.254.169.254', family: 4 }],
        fetchImpl: async () => {
          fetchCalled = true;
          return new Response('{}');
        },
      }),
    /Blocked SSRF/i,
  );
  assert.equal(fetchCalled, false);

  // 4. 3xx redirect to cloud metadata IP blocked on hop re-validation
  await assert.rejects(
    () =>
      fetchRemoteSpecSafely({
        url: 'https://specs.example.com/redirect',
        dnsLookup: async () => [{ address: '93.184.216.34', family: 4 }],
        fetchImpl: async () =>
          new Response(null, {
            status: 302,
            headers: { Location: 'http://169.254.169.254/latest/meta-data/' },
          }),
      }),
    /Blocked SSRF/i,
  );

  // 5. Response exceeding maxBytes is rejected rather than truncated
  await assert.rejects(
    () =>
      fetchRemoteSpecSafely({
        url: 'https://specs.example.com/huge.json',
        maxBytes: 1024,
        dnsLookup: async () => [{ address: '93.184.216.34', family: 4 }],
        fetchImpl: async () => new Response('x'.repeat(2048), { status: 200 }),
      }),
    /1 KB size safety limit/i,
  );

  // 6. Non-2xx error redacts credentials and query tokens in URL
  await assert.rejects(
    async () => {
      await fetchRemoteSpecSafely({
        url: 'https://alice:super-pass-99@specs.example.com/v1.json?api_key=secret-key-88',
        dnsLookup: async () => [{ address: '93.184.216.34', family: 4 }],
        fetchImpl: async () =>
          new Response('Unauthorized', { status: 401, statusText: 'Unauthorized' }),
      });
    },
    (err: unknown) => {
      const msg = err instanceof Error ? err.message : String(err);
      assert.match(msg, /HTTP 401/i);
      assert.equal(msg.includes('super-pass-99'), false, 'error must not leak URL password');
      assert.equal(msg.includes('secret-key-88'), false, 'error must not leak query api_key');
      return true;
    },
  );
});

test('Whole-collection export generates valid OpenAPI 3.0 & Postman v2.1 JSON with strict secret redaction and round-trip compatibility', () => {
  const collection = {
    id: 'col-export-test',
    name: 'Payments / Core API',
    description: 'Core payment endpoints',
    servers: [{ url: 'https://api.payments.example.com/v1', description: 'Production' }],
    folders: [{ id: 'fld-auth', name: 'Auth', parentId: null }],
    endpoints: [
      createEmptyEndpoint({
        id: 'ep-1',
        folderId: 'fld-auth',
        name: 'Create Charge',
        method: 'POST',
        url: 'https://user:url-pass-1@api.payments.example.com/v1/charges/{chargeId}?api_key=url-qkey-2#access_token=url-frag-3',
        params: [
          { id: 'p1', key: 'expand', value: 'customer', enabled: true },
          { id: 'p2', key: 'token', value: 'param-tok-4', enabled: true },
        ],
        headers: [
          { id: 'h1', key: 'X-Trace-Id', value: 'trace-123', enabled: true },
          { id: 'h2', key: 'Authorization', value: 'Bearer hdr-secret-5', enabled: true },
          { id: 'h3', key: 'X-Env-Token', value: '{{apiToken}}', enabled: true },
        ],
        auth: { type: 'bearer', token: 'auth-bearer-6' },
        body: {
          mode: 'json',
          content: JSON.stringify({ amount: 500, client_secret: 'body-sec-7' }),
          formRows: [],
        },
      }),
      createEmptyEndpoint({
        id: 'ep-2',
        folderId: null,
        name: 'OAuth Token',
        method: 'POST',
        url: 'https://api.payments.example.com/v1/oauth/token',
        auth: { type: 'apikey', key: 'X-Api-Key', value: '{{myApiKey}}', in: 'header' },
        body: {
          mode: 'form-urlencoded',
          content: '',
          formRows: [
            { id: 'f1', key: 'grant_type', value: 'client_credentials', enabled: true },
            { id: 'f2', key: 'client_secret', value: 'form-sec-8', enabled: true },
          ],
        },
      }),
    ],
    source: { kind: 'manual' as const },
    updatedAt: '2026-12-19T00:00:00.000Z',
  };

  const leakedSecrets = [
    'url-pass-1',
    'url-qkey-2',
    'url-frag-3',
    'param-tok-4',
    'hdr-secret-5',
    'auth-bearer-6',
    'body-sec-7',
    'form-sec-8',
  ];

  // 1. OpenAPI 3.0 export
  const openApiJson = exportCollectionAsOpenApiJson(collection);
  for (const secret of leakedSecrets) {
    assert.equal(openApiJson.includes(secret), false, `OpenAPI export leaked secret: ${secret}`);
  }
  assert.ok(
    openApiJson.includes('{{apiToken}}'),
    'OpenAPI export should preserve {{template}} placeholders',
  );
  assert.ok(
    openApiJson.includes(REDACTED_VALUE),
    'OpenAPI export should include redaction markers',
  );

  const reimportedOpenApi = autoImportSpec(openApiJson, 'roundtrip.openapi.json');
  assert.equal(reimportedOpenApi.kind, 'openapi');
  assert.equal(reimportedOpenApi.collection.name, 'Payments / Core API');
  assert.equal(reimportedOpenApi.collection.endpoints.length, 2);

  // 2. Postman v2.1 export
  const postmanJson = exportCollectionAsPostmanJson(collection);
  for (const secret of leakedSecrets) {
    assert.equal(postmanJson.includes(secret), false, `Postman export leaked secret: ${secret}`);
  }
  assert.ok(
    postmanJson.includes('{{myApiKey}}'),
    'Postman export should preserve {{template}} auth values',
  );
  assert.ok(
    postmanJson.includes('{{apiToken}}'),
    'Postman export should preserve {{template}} header values',
  );
  assert.ok(
    postmanJson.includes(REDACTED_VALUE),
    'Postman export should include redaction markers',
  );

  const reimportedPostman = autoImportSpec(postmanJson, 'roundtrip.postman.json');
  assert.equal(reimportedPostman.kind, 'postman');
  assert.equal(reimportedPostman.collection.name, 'Payments / Core API');
  assert.equal(reimportedPostman.collection.endpoints.length, 2);

  // 3. Download filename helper
  assert.equal(
    buildCollectionDownloadFilename('Payments / Core API', 'openapi'),
    'payments-core-api.openapi.json',
  );
  assert.equal(
    buildCollectionDownloadFilename('Payments / Core API', 'postman'),
    'payments-core-api.postman_collection.json',
  );
  assert.equal(buildCollectionDownloadFilename('   ', 'openapi'), 'api-collection.openapi.json');
});

test('Step 5 review edge cases: finalUrl/#fragment redaction, redirect cap, empty body, timeout, deep JSON truncation, raw body, and bare token scrubbing', async () => {
  // 1. fetchRemoteSpecSafely returns redacted finalUrl (including #fragment secrets) directly
  const okRedacted = await fetchRemoteSpecSafely({
    url: 'https://user:pass-99@specs.example.com/v1.json?api_key=qsec-1#access_token=fragsec-2',
    dnsLookup: async () => [{ address: '93.184.216.34', family: 4 }],
    fetchImpl: async () => new Response('{"openapi":"3.0.3"}', { status: 200 }),
  });
  assert.equal(okRedacted.finalUrl.includes('pass-99'), false);
  assert.equal(okRedacted.finalUrl.includes('qsec-1'), false);
  assert.equal(okRedacted.finalUrl.includes('fragsec-2'), false);

  // 2. Redirect hop cap (> MAX_SSRF_REDIRECTS) rejected & response bodies cancelled
  let hops = 0;
  await assert.rejects(
    () =>
      fetchRemoteSpecSafely({
        url: 'https://specs.example.com/loop',
        dnsLookup: async () => [{ address: '93.184.216.34', family: 4 }],
        fetchImpl: async () => {
          hops += 1;
          return new Response(null, {
            status: 302,
            headers: { Location: `https://specs.example.com/hop-${hops}` },
          });
        },
      }),
    /Too many redirects/i,
  );

  // 3. Empty remote body rejected
  await assert.rejects(
    () =>
      fetchRemoteSpecSafely({
        url: 'https://specs.example.com/empty.json',
        dnsLookup: async () => [{ address: '93.184.216.34', family: 4 }],
        fetchImpl: async () => new Response('   ', { status: 200 }),
      }),
    /empty body/i,
  );

  // 4. AbortError timeout surfaces friendly timeout error
  await assert.rejects(
    () =>
      fetchRemoteSpecSafely({
        url: 'https://specs.example.com/slow.json',
        dnsLookup: async () => [{ address: '93.184.216.34', family: 4 }],
        fetchImpl: async () => {
          const abortErr = new Error('The operation was aborted');
          abortErr.name = 'AbortError';
          throw abortErr;
        },
      }),
    /timed out/i,
  );

  // 5. DNS error fails closed for fetchRemoteSpecSafely
  await assert.rejects(
    () =>
      fetchRemoteSpecSafely({
        url: 'https://unresolved.example.test/spec.json',
        dnsLookup: async () => {
          throw new Error('ENOTFOUND');
        },
        fetchImpl: async () => new Response('{}'),
      }),
    /Blocked SSRF check: DNS resolution failed/i,
  );

  // 6. Export edge cases: {{template}} inside JSON/form body secret keys, deep JSON nesting (>8), raw body, bare Bearer token in description, #fragment in server URL
  let deepObj: Record<string, unknown> = { secret: 'deep-nested-secret-999' };
  for (let i = 0; i < 10; i += 1) {
    deepObj = { nested: deepObj };
  }
  const edgeCol = {
    id: 'col-edge',
    name: 'Edge API',
    description: 'Uses bare-tok-777 in docs',
    servers: [{ url: 'https://api.example.com/v1#access_token=srv-frag-888' }],
    folders: [],
    endpoints: [
      createEmptyEndpoint({
        id: 'ep-edge-1',
        name: 'Template & Deep Body',
        method: 'POST',
        url: 'https://api.example.com/v1/edge',
        description: 'Echoes bare-tok-777',
        headers: [{ id: 'h1', key: 'Authorization', value: 'Bearer bare-tok-777', enabled: true }],
        body: {
          mode: 'json',
          content: JSON.stringify({
            client_secret: '{{clientSecret}}',
            deep: deepObj,
          }),
          formRows: [],
        },
      }),
      createEmptyEndpoint({
        id: 'ep-edge-2',
        name: 'Form Template & Raw',
        method: 'POST',
        url: 'https://api.example.com/v1/form',
        body: {
          mode: 'form-urlencoded',
          content: '',
          formRows: [{ id: 'f1', key: 'client_secret', value: '{{formSecret}}', enabled: true }],
        },
      }),
      createEmptyEndpoint({
        id: 'ep-edge-3',
        name: 'Raw Payload',
        method: 'POST',
        url: 'https://api.example.com/v1/raw',
        body: {
          mode: 'raw',
          content: 'raw-payload-hello',
          formRows: [],
        },
      }),
    ],
    source: { kind: 'manual' as const },
    updatedAt: '2026-12-19T00:00:00.000Z',
  };

  const openApiOut = exportCollectionAsOpenApiJson(edgeCol);
  const postmanOut = exportCollectionAsPostmanJson(edgeCol);

  for (const [label, out] of [
    ['OpenAPI', openApiOut],
    ['Postman', postmanOut],
  ] as const) {
    assert.equal(
      out.includes('deep-nested-secret-999'),
      false,
      `${label} leaked deep nested secret`,
    );
    assert.equal(out.includes('bare-tok-777'), false, `${label} leaked bare Bearer token`);
    assert.equal(out.includes('srv-frag-888'), false, `${label} leaked server #fragment secret`);
    assert.ok(out.includes('{{clientSecret}}'), `${label} must preserve JSON {{template}} secret`);
    assert.ok(
      out.includes('{{formSecret}}'),
      `${label} must preserve formRows {{template}} secret`,
    );
  }
  assert.ok(
    postmanOut.includes('raw-payload-hello'),
    'Postman export must include body.mode === "raw"',
  );
});

test('environment export (.env & Postman JSON) redacts secrets and preserves templates', () => {
  const env = {
    id: 'env-prod',
    name: 'Production US',
    baseUrl: 'https://api.example.com',
    variables: [
      { id: 'v1', key: 'baseUrl', value: 'https://api.example.com', secret: false, enabled: true },
      { id: 'v2', key: 'GREETING', value: 'hello world # note', secret: false, enabled: true },
      { id: 'v3', key: 'DISABLED_FLAG', value: 'true', secret: false, enabled: false },
      {
        id: 'v4',
        key: 'VAULT_KEY',
        value: 'super-secret-vault',
        secret: true,
        enabled: true,
        hasSecret: true,
      },
      { id: 'v5', key: 'api_token', value: 'leaked-plaintext-token', secret: false, enabled: true },
      { id: 'v6', key: 'auth_token', value: '{{dynamicToken}}', secret: false, enabled: true },
    ],
    updatedAt: '2026-12-19T00:00:00.000Z',
  };

  const dotEnv = exportEnvironmentAsDotEnv(env);
  assert.ok(dotEnv.includes('baseUrl=https://api.example.com'));
  assert.ok(dotEnv.includes('GREETING="hello world # note"'));
  assert.ok(dotEnv.includes('# DISABLED_FLAG=true'));
  assert.ok(dotEnv.includes('# VAULT_KEY=***REDACTED*** (secret)'));
  assert.ok(dotEnv.includes('# api_token=***REDACTED*** (secret)'));
  assert.ok(dotEnv.includes('auth_token={{dynamicToken}}'));
  assert.ok(!dotEnv.includes('super-secret-vault'));
  assert.ok(!dotEnv.includes('leaked-plaintext-token'));

  const postmanJson = JSON.parse(exportEnvironmentAsPostmanJson(env)) as {
    name: string;
    _postman_variable_scope: string;
    values: Array<{ key: string; value: string; type: string; enabled: boolean }>;
  };
  assert.equal(postmanJson.name, 'Production US');
  assert.equal(postmanJson._postman_variable_scope, 'environment');
  const vaultRow = postmanJson.values.find((r) => r.key === 'VAULT_KEY');
  const tokenRow = postmanJson.values.find((r) => r.key === 'api_token');
  const templateRow = postmanJson.values.find((r) => r.key === 'auth_token');
  assert.equal(vaultRow?.type, 'secret');
  assert.equal(vaultRow?.value, '');
  assert.equal(tokenRow?.type, 'secret');
  assert.equal(tokenRow?.value, '');
  assert.equal(templateRow?.type, 'default');
  assert.equal(templateRow?.value, '{{dynamicToken}}');

  assert.equal(buildEnvironmentDownloadFilename('Production US', 'dotenv'), 'production-us.env');
  assert.equal(
    buildEnvironmentDownloadFilename('Production US', 'postman'),
    'production-us.postman_environment.json',
  );
});

test('parseEnvironmentImport parses .env and Postman JSON with secret auto-detection', () => {
  const dotEnvParsed = parseEnvironmentImport(`
    # comment line
    export BASE_URL=https://api.example.com # inline comment
    NOTE="line1\\nline2"
    RAW='keep # literal'
    API_KEY=sk-live-secret-999
    OLD_SECRET=***REDACTED***
  `);
  assert.equal(dotEnvParsed.format, 'dotenv');
  assert.equal(dotEnvParsed.variables.length, 5);
  assert.deepEqual(dotEnvParsed.variables[0], {
    key: 'BASE_URL',
    value: 'https://api.example.com',
    enabled: true,
    secret: false,
  });
  assert.equal(dotEnvParsed.variables[1]?.value, 'line1\nline2');
  assert.equal(dotEnvParsed.variables[2]?.value, 'keep # literal');
  assert.equal(dotEnvParsed.variables[3]?.secret, true);
  assert.equal(dotEnvParsed.variables[3]?.value, 'sk-live-secret-999');
  assert.equal(dotEnvParsed.variables[4]?.secret, true);
  assert.equal(dotEnvParsed.variables[4]?.value, '');

  const postmanParsed = parseEnvironmentImport(
    JSON.stringify({
      name: 'Staging',
      values: [
        { key: 'host', value: 'https://stg.example.com', enabled: true, type: 'default' },
        { key: 'custom_val', value: 's3cr3t', enabled: true, type: 'secret' },
        { key: 'disabled_key', value: 'off', enabled: false, type: 'default' },
      ],
    }),
  );
  assert.equal(postmanParsed.format, 'postman');
  assert.equal(postmanParsed.name, 'Staging');
  assert.equal(postmanParsed.variables[1]?.secret, true);
  assert.equal(postmanParsed.variables[2]?.enabled, false);

  assert.throws(() => parseEnvironmentImport('   '), /empty/i);
  assert.throws(() => parseEnvironmentImport('{ invalid json'), /Invalid JSON/i);
});

test('collection run report export (Markdown & JSON) redacts URLs and error secrets', () => {
  const summary = {
    runId: 'run-abc123',
    collectionId: 'col-1',
    collectionName: 'Payments API',
    folderName: 'Checkout',
    startedAt: '2026-12-19T00:00:00.000Z',
    finishedAt: '2026-12-19T00:00:01.200Z',
    durationMs: 1200,
    total: 2,
    passed: 1,
    failed: 1,
    items: [
      {
        index: 1,
        total: 2,
        endpointId: 'ep-1',
        endpointName: 'Health',
        method: 'GET' as const,
        url: 'https://api.example.com/health',
        status: 200,
        ok: true,
        durationMs: 45,
        sizeBytes: 128,
        passed: true,
        assertionsPassed: 1,
        assertionsTotal: 1,
        failedAssertions: [],
      },
      {
        index: 2,
        total: 2,
        endpointId: 'ep-2',
        endpointName: 'Create Charge',
        method: 'POST' as const,
        url: 'https://user:pass@api.example.com/charges?api_key=sk_live_123#access_token=tok_456',
        status: 401,
        ok: false,
        durationMs: 115,
        sizeBytes: 64,
        passed: false,
        assertionsPassed: 0,
        assertionsTotal: 1,
        failedAssertions: [
          {
            ruleId: 'a1',
            type: 'status' as const,
            passed: false,
            expected: '200',
            actual: '401',
            message: 'Expected status 200, got 401',
          },
        ],
        error: 'Auth failed for Bearer eyJhbGciOiJIUzI1NiJ9.secret.sig',
      },
    ],
  };

  const md = exportCollectionRunAsMarkdown(summary);
  assert.ok(md.includes('# Collection Run Report: Payments API / Checkout'));
  assert.ok(md.includes('1 Passed / 1 Failed (2 Total, 50%)'));
  assert.ok(md.includes('## Failures'));
  assert.ok(!md.includes('sk_live_123'));
  assert.ok(!md.includes('tok_456'));
  assert.ok(!md.includes('user:pass'));
  assert.ok(!md.includes('eyJhbGciOiJIUzI1NiJ9'));

  const jsonStr = exportCollectionRunAsJson(summary);
  assert.ok(!jsonStr.includes('sk_live_123'));
  assert.ok(!jsonStr.includes('tok_456'));
  assert.ok(!jsonStr.includes('user:pass'));
  assert.ok(!jsonStr.includes('eyJhbGciOiJIUzI1NiJ9'));
  assert.equal(
    buildRunReportDownloadFilename('Payments API', 'markdown'),
    'payments-api-run-report.md',
  );
  assert.equal(
    buildRunReportDownloadFilename('Payments API', 'json'),
    'payments-api-run-report.json',
  );
});

test('Step 6 review edge cases: camelCase env keys, backslash/comment .env round-trip, template preservation, and short Basic scrubbing', () => {
  const env = {
    id: 'env-edge',
    name: 'Edge Env',
    baseUrl: 'https://api.example.com',
    variables: [
      { id: 'e1', key: 'accessToken', value: 'tok-camel-1', secret: false, enabled: true },
      { id: 'e2', key: 'clientSecret', value: 'sec-camel-2', secret: false, enabled: true },
      { id: 'e3', key: 'dbPassword', value: 'pwd-camel-3', secret: false, enabled: true },
      { id: 'e4', key: 'winPath', value: 'C:\\new\\dir', secret: false, enabled: true },
      { id: 'e5', key: 'authToken', value: '{{sessionToken}}', secret: false, enabled: true },
    ],
    updatedAt: '2026-12-19T00:00:00.000Z',
  };

  const dotEnv = exportEnvironmentAsDotEnv(env);
  assert.ok(!dotEnv.includes('tok-camel-1'));
  assert.ok(!dotEnv.includes('sec-camel-2'));
  assert.ok(!dotEnv.includes('pwd-camel-3'));
  assert.ok(dotEnv.includes('authToken={{sessionToken}}'));

  const parsed = parseEnvironmentImport(`
    WIN_PATH="C:\\\\new" # trailing comment
    SINGLE='keep "quotes"' # trailing single comment
    authToken={{sessionToken}}
  `);
  assert.equal(parsed.variables[0]?.value, 'C:\\new');
  assert.equal(parsed.variables[1]?.value, 'keep "quotes"');
  assert.equal(parsed.variables[2]?.secret, false);
  assert.equal(parsed.variables[2]?.value, '{{sessionToken}}');

  const md = exportCollectionRunAsMarkdown({
    runId: 'run-edge',
    collectionId: 'col-1',
    collectionName: 'Edge',
    startedAt: '2026-12-19T00:00:00.000Z',
    finishedAt: '2026-12-19T00:00:00.100Z',
    durationMs: 100,
    total: 1,
    passed: 0,
    failed: 1,
    items: [
      {
        index: 1,
        total: 1,
        endpointId: 'ep-1',
        endpointName: 'Line1\nLine2',
        method: 'GET',
        url: 'https://api.example.com/basic',
        status: 401,
        ok: false,
        durationMs: 20,
        sizeBytes: 10,
        passed: false,
        assertionsPassed: 0,
        assertionsTotal: 1,
        failedAssertions: [
          {
            ruleId: 'a1',
            type: 'status',
            passed: false,
            expected: '200',
            actual: '401',
            message: 'Rejected Basic YTpi',
          },
        ],
        error: 'Unauthorized Basic YTpi',
      },
    ],
  });
  assert.ok(!md.includes('YTpi'));
  assert.ok(md.includes('### 1. `GET` Line1 Line2'));
});

test('computeCollectionMergeDiff & filterIncomingCollectionByKeys compute secret-safe diffs and selective merge', () => {
  const baseSpecV1 = JSON.stringify({
    openapi: '3.0.3',
    info: { title: 'Billing API', version: '1.0.0' },
    servers: [{ url: 'https://user:superpass@api.billing.test/v1?api_key=sk-secret-v1' }],
    paths: {
      '/invoices': {
        get: {
          operationId: 'listInvoices',
          summary: 'List Invoices',
          responses: { '200': { description: 'OK' } },
        },
      },
      '/charges': {
        post: {
          operationId: 'createCharge',
          summary: 'Create Charge',
          requestBody: {
            content: {
              'application/json': {
                schema: { type: 'object', properties: { amount: { type: 'number' } } },
              },
            },
          },
          responses: { '201': { description: 'Created' } },
        },
      },
    },
  });

  const colV1 = importOpenApiDocument(baseSpecV1, 'billing.json');
  // New collection diff: all endpoints added, URL credentials redacted
  const initialDiff = computeCollectionMergeDiff([], colV1);
  assert.equal(initialDiff.existingCollectionId, null);
  assert.equal(initialDiff.added, 2);
  assert.equal(initialDiff.updated, 0);
  assert.equal(initialDiff.unchanged, 0);
  assert.ok(
    initialDiff.items.every(
      (it) => !it.url.includes('superpass') && !it.url.includes('sk-secret-v1'),
    ),
  );

  // Simulate existing collection with a manual endpoint & stored bearer secret
  const existingCol = {
    ...colV1,
    endpoints: [
      ...colV1.endpoints.map((ep) =>
        ep.source?.operationId === 'createCharge'
          ? { ...ep, auth: { type: 'bearer' as const, token: 'live-secret-token-999' } }
          : ep,
      ),
      {
        ...colV1.endpoints[0]!,
        id: 'ep-manual-health',
        name: 'Manual Health Check',
        method: 'GET' as const,
        url: 'https://api.billing.test/health',
        source: { kind: 'manual' as const },
      },
    ],
  };

  // v2 spec: listInvoices unchanged, createCharge renamed & new query param, refundCharge added
  const baseSpecV2 = JSON.stringify({
    openapi: '3.0.3',
    info: { title: 'Billing API', version: '2.0.0' },
    servers: [{ url: 'https://user:superpass@api.billing.test/v1?api_key=sk-secret-v2' }],
    paths: {
      '/invoices': {
        get: {
          operationId: 'listInvoices',
          summary: 'List Invoices',
          responses: { '200': { description: 'OK' } },
        },
      },
      '/charges': {
        post: {
          operationId: 'createCharge',
          summary: 'Create Charge v2',
          parameters: [
            { name: 'idempotency_key', in: 'header', required: true, schema: { type: 'string' } },
          ],
          requestBody: {
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: { amount: { type: 'number' }, currency: { type: 'string' } },
                },
              },
            },
          },
          responses: { '201': { description: 'Created' } },
        },
      },
      '/refunds': {
        post: {
          operationId: 'createRefund',
          summary: 'Create Refund',
          responses: { '201': { description: 'Refunded' } },
        },
      },
    },
  });

  const colV2 = importOpenApiDocument(baseSpecV2, 'billing.json');
  const mergeDiff = computeCollectionMergeDiff([existingCol], colV2);

  assert.equal(mergeDiff.existingCollectionId, existingCol.id);
  assert.equal(mergeDiff.added, 1);
  assert.equal(mergeDiff.updated, 1);
  assert.equal(mergeDiff.unchanged, 1);
  assert.equal(mergeDiff.preservedManual, 1);

  const updatedItem = mergeDiff.items.find((it) => it.status === 'updated');
  assert.ok(updatedItem);
  assert.ok(updatedItem.changes.some((c) => c.field === 'name'));
  assert.ok(updatedItem.changes.some((c) => c.field === 'headers'));
  // Ensure no secret leaked into diff summary
  const serializedDiff = JSON.stringify(mergeDiff);
  assert.ok(!serializedDiff.includes('live-secret-token-999'));
  assert.ok(!serializedDiff.includes('superpass'));
  assert.ok(!serializedDiff.includes('sk-secret-v2'));

  // Selective filter: only merge the newly added refund endpoint
  const refundEp = colV2.endpoints.find((ep) => ep.source?.operationId === 'createRefund')!;
  const refundKey = getEndpointMergeKey(refundEp);
  const filtered = filterIncomingCollectionByKeys(colV2, [refundKey]);
  assert.equal(filtered.endpoints.length, 1);
  assert.equal(filtered.endpoints[0]?.source?.operationId, 'createRefund');

  const merged = mergeImportedCollection([existingCol], filtered, { preserveUnmatched: true });
  assert.equal(merged.added, 1);
  assert.equal(merged.updated, 0);
  const mergedCol = merged.collections[0]!;
  // Existing createCharge should keep its original v1 name and auth since it wasn't selected
  const untouchedCharge = mergedCol.endpoints.find(
    (ep) => ep.source?.operationId === 'createCharge',
  )!;
  assert.equal(untouchedCharge.name, 'Create Charge');
  assert.equal(
    mergedCol.endpoints.some((ep) => ep.id === 'ep-manual-health'),
    true,
  );
  assert.equal(
    mergedCol.endpoints.some((ep) => ep.source?.operationId === 'createRefund'),
    true,
  );
});

test('Step 7 review edge cases: template/relative/username-only URL redaction, duplicate keys, nested/cyclic folders, and synced preservation', () => {
  const colWithTemplateUrls = {
    id: 'col-tpl-sec',
    name: 'Secret URLs',
    folders: [
      { id: 'f-root', name: 'Root', parentId: null },
      { id: 'f-child', name: 'Child', parentId: 'f-root' },
      { id: 'f-cycle-a', name: 'CycleA', parentId: 'f-cycle-b' },
      { id: 'f-cycle-b', name: 'CycleB', parentId: 'f-cycle-a' },
      { id: 'f-unused', name: 'Unused', parentId: null },
    ],
    endpoints: [
      {
        id: 'ep-1',
        name: 'Template Query + Fragment',
        folderId: 'f-child',
        method: 'GET' as const,
        url: '{{baseUrl}}/v1/users?api_key=sk-live-secret-1&ok=1#access_token=tok-frag-9',
        params: [],
        headers: [],
        auth: { type: 'none' as const },
        body: { mode: 'none' as const, content: '' },
        extractions: [],
        assertions: [],
        updatedAt: '2026-12-19T00:00:00.000Z',
      },
      {
        id: 'ep-2',
        name: 'Duplicate Method+URL #1',
        folderId: 'f-cycle-a',
        method: 'POST' as const,
        url: 'https://sk-username-only-secret@api.example.com/v1/events',
        params: [],
        headers: [],
        auth: { type: 'none' as const },
        body: { mode: 'json' as const, content: '{"kind":"a"}' },
        extractions: [],
        assertions: [],
        updatedAt: '2026-12-19T00:00:00.000Z',
      },
      {
        id: 'ep-3',
        name: 'Duplicate Method+URL #2',
        folderId: 'f-unused',
        method: 'POST' as const,
        url: 'https://sk-username-only-secret@api.example.com/v1/events',
        params: [],
        headers: [],
        auth: { type: 'none' as const },
        body: { mode: 'json' as const, content: '{"kind":"b"}' },
        extractions: [],
        assertions: [],
        updatedAt: '2026-12-19T00:00:00.000Z',
      },
    ],
    updatedAt: '2026-12-19T00:00:00.000Z',
  };

  const diff = computeCollectionMergeDiff([], colWithTemplateUrls);
  const serialized = JSON.stringify(diff);
  assert.ok(!serialized.includes('sk-live-secret-1'), 'template query api_key must be redacted');
  assert.ok(!serialized.includes('tok-frag-9'), 'template fragment access_token must be redacted');
  assert.ok(
    !serialized.includes('sk-username-only-secret'),
    'username-only userinfo token must be redacted',
  );
  assert.ok(serialized.includes('ok=1'), 'non-secret query param should remain visible');

  const uniqueKeys = new Set(diff.items.map((it) => it.key));
  assert.equal(uniqueKeys.size, 3);
  assert.notEqual(diff.items[1]?.key, diff.items[2]?.key);

  const filtered = filterIncomingCollectionByKeys(colWithTemplateUrls, [
    diff.items[0]!.key,
    diff.items[1]!.key,
  ]);
  assert.equal(filtered.endpoints.length, 2);
  const keptFolderIds = new Set(filtered.folders.map((f) => f.id));
  assert.equal(keptFolderIds.has('f-root'), true, 'ancestor folder must be retained');
  assert.equal(keptFolderIds.has('f-child'), true, 'direct folder must be retained');
  assert.equal(keptFolderIds.has('f-cycle-a'), true, 'cyclic folder A retained');
  assert.equal(
    keptFolderIds.has('f-cycle-b'),
    true,
    'cyclic folder B retained without infinite loop',
  );
  assert.equal(keptFolderIds.has('f-unused'), false, 'unused folder must be pruned');

  const existingSynced = {
    ...colWithTemplateUrls,
    endpoints: [
      {
        ...colWithTemplateUrls.endpoints[0]!,
        source: { kind: 'openapi' as const, externalId: 'op-synced-keep' },
      },
    ],
  };
  const incomingOne = {
    ...colWithTemplateUrls,
    endpoints: [
      {
        ...colWithTemplateUrls.endpoints[1]!,
        source: { kind: 'openapi' as const, externalId: 'op-synced-new' },
      },
    ],
  };
  const selectiveMerged = mergeImportedCollection([existingSynced], incomingOne, {
    preserveUnmatched: true,
  });
  const ids = selectiveMerged.collections[0]!.endpoints.map((e) => e.source?.externalId);
  assert.ok(ids.includes('op-synced-keep'), 'unmatched synced endpoint must be preserved');
  assert.ok(ids.includes('op-synced-new'), 'newly selected endpoint must be added');
});

test('GraphQL payload builder, variables validation, redaction, and multi-language/Postman/OpenAPI exporters', () => {
  assert.ok(GRAPHQL_INTROSPECTION_QUERY.includes('__schema'));

  // 1. Valid GraphQL payload with template substitution
  const built = buildGraphqlRequestPayload(
    {
      query: 'query GetUser($id: ID!) { user(id: $id) { id name } }',
      variables: '{"id": "{{userId}}"}',
      operationName: 'GetUser',
    },
    '',
    (s) => s.replace('{{userId}}', '42'),
  );
  assert.equal(built.ok, true);
  if (built.ok) {
    assert.deepEqual(JSON.parse(built.json), {
      query: 'query GetUser($id: ID!) { user(id: $id) { id name } }',
      variables: { id: '42' },
      operationName: 'GetUser',
    });
  }

  // 2. Reject invalid JSON and non-object JSON variables
  const badJson = buildGraphqlRequestPayload({ query: '{ health }', variables: '{bad' });
  assert.equal(badJson.ok, false);
  const arrayVars = buildGraphqlRequestPayload({ query: '{ health }', variables: '[1, 2]' });
  assert.equal(arrayVars.ok, false);

  // 3. Redact sensitive keys in both valid JSON and malformed/partial JSON variables, preserving {{var}}
  const redactedValid = redactGraphqlVariablesString(
    '{"id":"1","api_key":"sk_live_secret999","token":"{{authToken}}","nested":{"password":"pw_secret_value"}}',
    ['sk_live_secret999'],
  );
  assert.ok(!redactedValid.includes('sk_live_secret999'));
  assert.ok(!redactedValid.includes('pw_secret_value'));
  assert.ok(redactedValid.includes('***REDACTED***'));
  assert.ok(redactedValid.includes('{{authToken}}'));

  const redactedMalformed = redactGraphqlVariablesString(
    '{"id":"1", "password": "raw_partial_secret", "token": "{{keepMe}}"',
    [],
  );
  assert.ok(!redactedMalformed.includes('raw_partial_secret'));
  assert.ok(redactedMalformed.includes('***REDACTED***'));
  assert.ok(redactedMalformed.includes('{{keepMe}}'));

  // 4. Exporters (cURL, JS, Python, Go, OpenAPI, Postman) redact GraphQL secrets
  const gqlEp = createEmptyEndpoint({
    name: 'Login Mutation',
    method: 'POST',
    url: 'https://api.example.com/graphql',
    auth: { type: 'bearer', token: 'bearer_gql_secret_12345' },
    body: {
      mode: 'graphql',
      content: '',
      graphql: {
        query: 'mutation Login($password: String!) { login(password: $password) { token } }',
        variables: '{"password": "super_secret_password"}',
        operationName: 'Login',
      },
    },
  });

  const payload = buildRedactedGraphqlPayload(gqlEp.body.graphql, '', ['bearer_gql_secret_12345']);
  assert.ok(!payload.includes('super_secret_password'));
  assert.ok(payload.includes('***REDACTED***'));

  for (const lang of ['curl', 'javascript', 'python', 'go'] as const) {
    const sample = buildEndpointCodeSample(gqlEp, lang);
    assert.ok(
      !sample.includes('super_secret_password'),
      `${lang} sample leaked GraphQL variable secret`,
    );
    assert.ok(!sample.includes('bearer_gql_secret_12345'), `${lang} sample leaked bearer token`);
    assert.ok(
      sample.includes('application/json'),
      `${lang} sample should include application/json`,
    );
  }

  const col = {
    id: 'col-gql',
    name: 'GQL Collection',
    folders: [],
    endpoints: [gqlEp],
    updatedAt: new Date().toISOString(),
  };
  const postmanJson = exportCollectionAsPostmanJson(col);
  assert.ok(!postmanJson.includes('super_secret_password'));
  const postman = JSON.parse(postmanJson) as {
    item: Array<{
      request: { body: { mode: string; graphql: { query: string; variables: string } } };
    }>;
  };
  assert.equal(postman.item[0]!.request.body.mode, 'graphql');
  assert.ok(postman.item[0]!.request.body.graphql.variables.includes('***REDACTED***'));

  const openApiJson = exportCollectionAsOpenApiJson(col);
  assert.ok(!openApiJson.includes('super_secret_password'));
  assert.ok(openApiJson.includes('Login'));
});

test('executeHttpRequest executes GraphQL POST payload, redacts history snapshot, and blocks invalid variables', async () => {
  let capturedBody: string | undefined;
  let capturedContentType: string | null = null;
  let fetchCalled = false;

  const env = {
    id: 'env-gql',
    name: 'Local',
    baseUrl: 'https://gql.example.com',
    variables: [
      { id: 'v1', key: 'gqlSecret', value: '', secret: true, enabled: true, hasSecret: true },
    ],
    updatedAt: new Date().toISOString(),
  };

  const secrets = {
    async getEnvSecret(_envId: string, key: string) {
      return key === 'gqlSecret' ? 'gql_vault_secret_xyz' : null;
    },
    async setEnvSecret() {},
  };

  const ep = createEmptyEndpoint({
    name: 'Fetch Profile',
    method: 'POST',
    url: 'https://gql.example.com/graphql',
    body: {
      mode: 'graphql',
      content: '',
      graphql: {
        query: 'query Me($token: String!) { me(token: $token) { id } }',
        variables: '{"token": "{{gqlSecret}}"}',
        operationName: 'Me',
      },
    },
  });

  const res = await executeHttpRequest({
    endpoint: ep,
    environment: env,
    secrets,
    dnsLookup: async () => [{ address: '93.184.216.34', family: 4 }],
    fetchImpl: async (_url, init) => {
      fetchCalled = true;
      capturedBody = String(init?.body ?? '');
      capturedContentType = new Headers(init?.headers).get('content-type');
      return new Response(JSON.stringify({ data: { me: { id: 'u1' } } }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    },
  });

  assert.equal(fetchCalled, true);
  assert.equal(capturedContentType, 'application/json');
  assert.deepEqual(JSON.parse(capturedBody!), {
    query: 'query Me($token: String!) { me(token: $token) { id } }',
    variables: { token: 'gql_vault_secret_xyz' },
    operationName: 'Me',
  });
  assert.equal(res.response.status, 200);
  // History snapshot and redacted cURL must never contain the vault secret
  assert.ok(!JSON.stringify(res.historyEntry).includes('gql_vault_secret_xyz'));
  assert.ok(!(res.response.redactedCurl ?? '').includes('gql_vault_secret_xyz'));

  // Invalid GraphQL variables JSON must fail before hitting network
  fetchCalled = false;
  const badEp = createEmptyEndpoint({
    name: 'Bad Vars',
    method: 'POST',
    url: 'https://gql.example.com/graphql',
    body: {
      mode: 'graphql',
      content: '',
      graphql: {
        query: '{ health }',
        variables: '{invalid-json',
      },
    },
  });
  const badRes = await executeHttpRequest({
    endpoint: badEp,
    environment: env,
    secrets,
    dnsLookup: async () => [{ address: '93.184.216.34', family: 4 }],
    fetchImpl: async () => {
      fetchCalled = true;
      return new Response('{}');
    },
  });
  assert.equal(fetchCalled, false);
  assert.equal(badRes.response.ok, false);
  assert.match(badRes.response.error ?? '', /Invalid GraphQL variables JSON/i);
});

test('WebSocket SSRF validation, DNS rebinding block, live echo roundtrip, and secret redaction', async () => {
  // 1. Static protocol & SSRF validation
  assert.equal(validateWebSocketUrlSafety('ws://127.0.0.1:8080/ws').allowed, true);
  assert.equal(validateWebSocketUrlSafety('wss://echo.example.com/socket').allowed, true);
  assert.equal(validateWebSocketUrlSafety('http://127.0.0.1:8080').allowed, false);
  assert.equal(validateWebSocketUrlSafety('file:///etc/passwd').allowed, false);
  assert.equal(validateWebSocketUrlSafety('ws://169.254.169.254/latest/meta-data').allowed, false);
  assert.equal(validateWebSocketUrlSafety('wss://metadata.google.internal/ws').allowed, false);
  assert.equal(validateWebSocketUrlSafety('ws://[::ffff:169.254.169.254]/ws').allowed, false);

  const events: unknown[] = [];
  const mgr = createWsClientManager((ev) => events.push(ev));

  const env = {
    id: 'env-ws',
    name: 'Local',
    baseUrl: 'http://127.0.0.1',
    variables: [
      { id: 'v-ws', key: 'wsToken', value: '', secret: true, enabled: true, hasSecret: true },
    ],
    updatedAt: new Date().toISOString(),
  };
  const secrets = {
    async getEnvSecret(_envId: string, key: string) {
      return key === 'wsToken' ? 'ws_secret_token_98765' : null;
    },
    async setEnvSecret() {},
  };

  // 2. DNS-rebinding block
  const rebindState = await mgr.connect({
    url: 'ws://rebind.evil.test/socket',
    environment: env,
    secrets,
    dnsLookup: async () => [{ address: '169.254.169.254', family: 4 }],
  });
  assert.equal(rebindState.status, 'error');
  assert.match(rebindState.lastError ?? '', /Blocked SSRF/i);

  // 3. Live local WebSocket echo server on 127.0.0.1 ephemeral port
  let receivedAuthHeader: string | undefined;
  let receivedProtocol: string | undefined;
  const wss = new WebSocketServer({
    host: '127.0.0.1',
    port: 0,
    handleProtocols: (protocols) =>
      protocols.has('graphql-transport-ws') ? 'graphql-transport-ws' : false,
  });

  await new Promise<void>((resolve) => wss.once('listening', resolve));
  const addr = wss.address();
  assert.ok(addr && typeof addr === 'object');
  const port = addr.port;

  wss.on('connection', (sock, req) => {
    receivedAuthHeader = req.headers.authorization;
    receivedProtocol = sock.protocol;
    sock.on('message', (data) => {
      sock.send(`echo:${data.toString('utf8')}`);
    });
  });

  try {
    const connected = await mgr.connect({
      url: `ws://127.0.0.1:${port}/stream?token={{wsToken}}`,
      headers: [{ id: 'h1', key: 'Authorization', value: 'Bearer {{wsToken}}', enabled: true }],
      protocols: ['graphql-transport-ws'],
      environment: env,
      secrets,
    });

    assert.equal(connected.status, 'connected');
    assert.equal(connected.protocol, 'graphql-transport-ws');
    assert.ok(!connected.redactedUrl.includes('ws_secret_token_98765'));
    assert.ok(connected.redactedUrl.includes('***REDACTED***'));
    assert.equal(receivedAuthHeader, 'Bearer ws_secret_token_98765');
    assert.equal(receivedProtocol, 'graphql-transport-ws');

    // Send message containing secret and await echoed frame
    const sendRes = mgr.send(JSON.stringify({ msg: 'hello', leak: 'ws_secret_token_98765' }));
    assert.equal(sendRes.ok, true);
    assert.ok(sendRes.frame);
    assert.ok(!sendRes.frame!.payload.includes('ws_secret_token_98765'));
    assert.ok(sendRes.frame!.payload.includes('***REDACTED***'));

    await new Promise<void>((resolve) => setTimeout(resolve, 120));
    const afterRecv = mgr.getState();
    const recvFrames = afterRecv.messages.filter((m) => m.direction === 'received');
    assert.equal(recvFrames.length, 1);
    assert.ok(recvFrames[0]!.payload.startsWith('echo:'));
    assert.ok(!recvFrames[0]!.payload.includes('ws_secret_token_98765'));
    assert.ok(recvFrames[0]!.payload.includes('***REDACTED***'));

    // Disconnect & verify send fails cleanly when disconnected
    const disconnected = mgr.disconnect();
    assert.equal(disconnected.status, 'disconnected');
    const failedSend = mgr.send('should fail');
    assert.equal(failedSend.ok, false);

    // Clear message buffer
    const cleared = mgr.clear();
    assert.equal(cleared.messages.length, 0);
  } finally {
    mgr.dispose();
    await new Promise<void>((resolve) => wss.close(() => resolve()));
  }
});

test('Step 8 review regressions: stale WS connect race, raw URL query secret scrubbing, unclosed GQL var redaction, and MD/OpenAPI snippet GQL export', async () => {
  // 1. Unclosed malformed GraphQL variable string redaction
  const unclosed = redactGraphqlVariablesString('{"password": "unclosed_secret_val', []);
  assert.ok(!unclosed.includes('unclosed_secret_val'));
  assert.ok(unclosed.includes('***REDACTED***'));

  // 2. Cross-surface GraphQL variable secret scrubbing & Markdown/AI/OpenAPI snippet export
  const gqlEp = createEmptyEndpoint({
    name: 'Auth Mutation',
    method: 'POST',
    url: 'https://api.example.com/graphql',
    description: 'Uses shared_secret_val_999 for demo',
    body: {
      mode: 'graphql',
      content: '',
      graphql: {
        query: 'mutation Auth($secret: String!) { auth(secret: $secret) }',
        variables: '{"secret": "shared_secret_val_999"}',
        operationName: 'Auth',
      },
    },
  });
  const md = exportEndpointAsMarkdown(gqlEp, 'en');
  assert.ok(md.includes('GraphQL'), 'Markdown export must include GraphQL body section');
  assert.ok(
    !md.includes('shared_secret_val_999'),
    'Markdown export must scrub GraphQL variable secret',
  );

  const aiPrompt = buildEndpointAiPrompt(gqlEp, 'en');
  assert.ok(
    !aiPrompt.includes('shared_secret_val_999'),
    'AI prompt must scrub GraphQL variable secret',
  );

  const snippet = exportEndpointAsOpenApiSnippet(gqlEp);
  assert.ok(snippet.includes('requestBody'), 'OpenAPI snippet must include GraphQL requestBody');
  assert.ok(
    !snippet.includes('shared_secret_val_999'),
    'OpenAPI snippet must scrub GraphQL variable secret',
  );

  // 3. Stale WS connect() interrupted by disconnect() during async DNS lookup must not clobber state
  let resolveDns!: (recs: Array<{ address: string; family: number }>) => void;
  const slowDnsPromise = new Promise<Array<{ address: string; family: number }>>((r) => {
    resolveDns = r;
  });
  const mgr = createWsClientManager(() => {});
  const noopSecrets = {
    async getEnvSecret() {
      return null;
    },
    async setEnvSecret() {},
  };
  const connectPromise = mgr.connect({
    url: 'ws://slow-rebind.example.test/ws',
    environment: null,
    secrets: noopSecrets,
    dnsLookup: () => slowDnsPromise,
  });
  await new Promise<void>((r) => setTimeout(r, 10));
  mgr.disconnect();
  resolveDns([{ address: '169.254.169.254', family: 4 }]);
  await connectPromise;
  assert.equal(mgr.getState().status, 'disconnected');
  assert.equal(mgr.getState().lastError, undefined);
  mgr.dispose();

  // 4. Raw sensitive query param in WS URL is scrubbed from echoed frames
  const wss = new WebSocketServer({ host: '127.0.0.1', port: 0 });
  await new Promise<void>((resolve) => wss.once('listening', resolve));
  const addr = wss.address();
  assert.ok(addr && typeof addr === 'object');
  wss.on('connection', (sock) => {
    sock.on('message', (data) => sock.send(`echo:${data.toString('utf8')}`));
  });
  const mgr2 = createWsClientManager(() => {});
  try {
    const st = await mgr2.connect({
      url: `ws://127.0.0.1:${addr.port}/ws?api_key=raw_ws_key_777`,
      environment: null,
      secrets: noopSecrets,
    });
    assert.equal(st.status, 'connected');
    assert.ok(!st.redactedUrl.includes('raw_ws_key_777'));
    mgr2.send('ping raw_ws_key_777');
    await new Promise<void>((r) => setTimeout(r, 100));
    const recv = mgr2.getState().messages.find((m) => m.direction === 'received');
    assert.ok(recv);
    assert.ok(!recv!.payload.includes('raw_ws_key_777'));
    assert.ok(recv!.payload.includes('***REDACTED***'));
  } finally {
    mgr2.dispose();
    await new Promise<void>((resolve) => wss.close(() => resolve()));
  }
});

test('SSE incremental parser handles BOM, CRLF chunk boundaries, multiline data, comments, and LLM delta extraction', () => {
  const parser = createSseParser(64);
  const evs1 = parser.feed('\uFEFF: keepalive comment\r');
  assert.equal(evs1.length, 0);
  const evs2 = parser.feed('\nevent: token\nid: 42\nretry: 1500\ndata: line1\ndata: line2\n\n');
  assert.equal(evs2.length, 1);
  assert.equal(evs2[0]!.event, 'token');
  assert.equal(evs2[0]!.eventId, '42');
  assert.equal(evs2[0]!.retryMs, 1500);
  assert.equal(evs2[0]!.data, 'line1\nline2');

  // Trailing event without final blank line flushed on EOF
  const evs3 = parser.feed('data: trailing-chunk');
  assert.equal(evs3.length, 0);
  const flushed = parser.flush();
  assert.equal(flushed.length, 1);
  assert.equal(flushed[0]!.event, 'message');
  assert.equal(flushed[0]!.data, 'trailing-chunk');

  // Per-event cap truncation
  const capParser = createSseParser(16);
  const big = capParser.feed('data: 0123456789abcdef0123456789abcdef\n\n');
  assert.equal(big.length, 1);
  assert.equal(big[0]!.truncated, true);
  assert.ok(big[0]!.data.includes('[truncated]'));

  // LLM delta extractors: OpenAI Chat, OpenAI Responses, Anthropic, Gemini, [DONE]
  assert.deepEqual(
    extractLlmStreamDelta('{"choices":[{"delta":{"content":"Hi ","reasoning_content":"think"}}]}'),
    { text: 'Hi ', reasoning: 'think' },
  );
  assert.deepEqual(extractLlmStreamDelta('{"type":"response.output_text.delta","delta":"world"}'), {
    text: 'world',
  });
  assert.deepEqual(
    extractLlmStreamDelta(
      '{"type":"content_block_delta","delta":{"type":"thinking_delta","thinking":"step1"}}',
    ),
    { reasoning: 'step1' },
  );
  assert.deepEqual(
    extractLlmStreamDelta(
      '{"type":"content_block_delta","delta":{"type":"text_delta","text":"!"}}',
    ),
    { text: '!' },
  );
  assert.deepEqual(
    extractLlmStreamDelta('{"candidates":[{"content":{"parts":[{"text":"gem"}]}}]}'),
    { text: 'gem' },
  );
  assert.deepEqual(extractLlmStreamDelta('[DONE]'), { done: true });

  // Secret scrubbing on SSE payloads (including unclosed JSON string)
  const scrubbed = redactSseText('{"token":"raw_sse_tok_999', ['env_secret_abc123']);
  assert.ok(!scrubbed.includes('raw_sse_tok_999'));
  assert.ok(scrubbed.includes('***REDACTED***'));
});

test('SSE client manager enforces SSRF/DNS rebinding/redirect blocks, streams live LLM deltas with TTFT, redacts secrets, and guards stale stop race', async () => {
  const noopSecrets = {
    async getEnvSecret() {
      return null;
    },
    async setEnvSecret() {},
  };

  // 1. Direct SSRF metadata block
  const mgr = createSseClientManager(() => {});
  const blocked = await mgr.connect({
    url: 'http://169.254.169.254/latest/meta-data/',
    environment: null,
    secrets: noopSecrets,
  });
  assert.equal(blocked.status, 'error');
  assert.ok(blocked.lastError?.toLowerCase().includes('ssrf'));

  // 2. DNS rebinding block
  const rebound = await mgr.connect({
    url: 'http://rebind-sse.example.test/events',
    environment: null,
    secrets: noopSecrets,
    dnsLookup: async () => [{ address: '::ffff:169.254.169.254', family: 6 }],
  });
  assert.equal(rebound.status, 'error');
  assert.ok(rebound.lastError?.toLowerCase().includes('ssrf'));

  // 3. Stale connect() cancelled by stop() during slow DNS lookup
  let resolveSlowDns!: (recs: Array<{ address: string; family: number }>) => void;
  const slowDnsPromise = new Promise<Array<{ address: string; family: number }>>((r) => {
    resolveSlowDns = r;
  });
  const stalePromise = mgr.connect({
    url: 'http://slow-sse.example.test/events',
    environment: null,
    secrets: noopSecrets,
    dnsLookup: () => slowDnsPromise,
  });
  await new Promise<void>((r) => setTimeout(r, 10));
  mgr.stop();
  resolveSlowDns([{ address: '127.0.0.1', family: 4 }]);
  await stalePromise;
  assert.notEqual(mgr.getState().status, 'streaming');

  // 4. Live local SSE server: 3xx redirect to metadata blocked + valid POST LLM stream with secret redaction
  const httpMod = await import('node:http');
  let receivedAccept = '';
  let receivedBody = '';
  let receivedAuth = '';
  const server = httpMod.createServer((req, res) => {
    if (req.url === '/redirect-ssrf') {
      res.writeHead(302, { Location: 'http://169.254.169.254/latest/meta-data/' });
      res.end();
      return;
    }
    receivedAccept = String(req.headers['accept'] ?? '');
    receivedAuth = String(req.headers['authorization'] ?? '');
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => chunks.push(c));
    req.on('end', () => {
      receivedBody = Buffer.concat(chunks).toString('utf8');
      res.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Set-Cookie': 'session=secret_cookie_1234; HttpOnly',
      });
      res.write('data: {"choices":[{"delta":{"reasoning_content":"plan "}}]}\n\n');
      setTimeout(() => {
        res.write(
          'data: {"choices":[{"delta":{"content":"Hello sse_vault_secret_888 and raw_q_secret_777"}}]}\n\n',
        );
        res.write('data: [DONE]\n\n');
        res.end();
      }, 20);
    });
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  assert.ok(addr && typeof addr === 'object');
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  const eventsSeen: string[] = [];
  const liveMgr = createSseClientManager((ev) => {
    if (ev.type === 'event') eventsSeen.push(ev.event.data);
  });

  try {
    // 3xx redirect to cloud metadata must be blocked
    const redir = await liveMgr.connect({
      url: `${baseUrl}/redirect-ssrf`,
      environment: null,
      secrets: noopSecrets,
    });
    assert.equal(redir.status, 'error');
    assert.ok(redir.lastError?.toLowerCase().includes('ssrf'));

    // Live POST SSE stream with vault secret + query secret
    const env = {
      id: 'env-sse',
      name: 'SSE Env',
      baseUrl,
      updatedAt: new Date().toISOString(),
      variables: [{ id: 'v1', key: 'apiKey', value: '', enabled: true, secret: true }],
    };
    const secretResolver = {
      async getEnvSecret(_envId: string, key: string) {
        return key === 'apiKey' ? 'sse_vault_secret_888' : null;
      },
      async setEnvSecret() {},
    };

    const st = await liveMgr.connect({
      method: 'POST',
      url: '{{baseUrl}}/v1/chat/completions?api_key=raw_q_secret_777',
      headers: [{ id: 'h1', key: 'Authorization', value: 'Bearer {{apiKey}}', enabled: true }],
      body: { mode: 'json', content: '{"stream":true}' },
      environment: env,
      secrets: secretResolver,
    });
    assert.equal(st.status, 'streaming');
    assert.equal(receivedAccept, 'text/event-stream');
    assert.equal(receivedAuth, 'Bearer sse_vault_secret_888');
    assert.equal(receivedBody, '{"stream":true}');

    // Wait for stream completion
    await new Promise<void>((r) => setTimeout(r, 120));
    const finalState = liveMgr.getState();
    assert.equal(finalState.status, 'completed');
    assert.equal(finalState.httpStatus, 200);
    assert.equal(finalState.eventCount, 3);
    assert.equal(eventsSeen.length, 3);
    assert.ok(typeof finalState.ttftMs === 'number' && finalState.ttftMs >= 0);
    assert.equal(finalState.aggregatedReasoning, 'plan ');
    assert.ok(finalState.aggregatedText.includes('Hello '));
    // Secrets must be scrubbed everywhere: URL, response headers, event data, aggregated text, diagnostic prompt
    assert.ok(!finalState.redactedUrl.includes('raw_q_secret_777'));
    assert.equal(finalState.responseHeaders?.['set-cookie'], '***REDACTED***');
    assert.ok(!finalState.aggregatedText.includes('sse_vault_secret_888'));
    assert.ok(!finalState.aggregatedText.includes('raw_q_secret_777'));
    const prompt = buildSseDiagnosticPrompt(finalState, 'en');
    assert.ok(!prompt.includes('sse_vault_secret_888'));
    assert.ok(!prompt.includes('raw_q_secret_777'));
    assert.ok(prompt.includes('TTFT'));
  } finally {
    mgr.dispose();
    liveMgr.dispose();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test('Step 9 review regressions: cross-origin redirect strips API key headers, raw Bearer token scrubbing, premature close handling, and pre-truncation sizeBytes', async () => {
  const noopSecrets = {
    async getEnvSecret() {
      return null;
    },
    async setEnvSecret() {},
  };

  // 1. Pre-truncation sizeBytes on capped SSE event
  const capParser = createSseParser(10);
  const fullPayload = '0123456789abcdefghij'; // 20 bytes
  const capped = capParser.feed(`data: ${fullPayload}\n\n`);
  assert.equal(capped.length, 1);
  assert.equal(capped[0]!.truncated, true);
  assert.equal(capped[0]!.sizeBytes, 20);

  // 2. Cross-origin redirect strips X-API-Key & custom auth API key header + raw Bearer token scrubbing + premature close
  const httpMod = await import('node:http');
  let targetHeaders: Record<string, string | string[] | undefined> = {};
  const targetServer = httpMod.createServer((req, res) => {
    targetHeaders = { ...req.headers };
    if (req.url === '/abrupt') {
      res.writeHead(200, { 'Content-Type': 'text/event-stream' });
      res.write('data: partial\n\n');
      setTimeout(() => req.socket.destroy(), 20);
      return;
    }
    res.writeHead(200, { 'Content-Type': 'text/event-stream' });
    res.write('data: echoed standalone_raw_bearer_999\n\n');
    res.end();
  });
  await new Promise<void>((r) => targetServer.listen(0, '127.0.0.1', r));
  const tAddr = targetServer.address();
  assert.ok(tAddr && typeof tAddr === 'object');

  const originServer = httpMod.createServer((req, res) => {
    res.writeHead(302, { Location: `http://127.0.0.1:${tAddr.port}/final` });
    res.end();
  });
  await new Promise<void>((r) => originServer.listen(0, '127.0.0.1', r));
  const oAddr = originServer.address();
  assert.ok(oAddr && typeof oAddr === 'object');

  const mgr = createSseClientManager(() => {});
  try {
    // Cross-origin redirect (different port = different origin)
    const st = await mgr.connect({
      url: `http://127.0.0.1:${oAddr.port}/start`,
      headers: [
        {
          id: 'h1',
          key: 'Authorization',
          value: 'Bearer standalone_raw_bearer_999',
          enabled: true,
        },
        { id: 'h2', key: 'X-API-Key', value: 'cross_origin_secret_key_456', enabled: true },
      ],
      auth: { type: 'apikey', key: 'X-Custom-Auth', value: 'custom_auth_val_789', in: 'header' },
      environment: null,
      secrets: noopSecrets,
    });
    assert.ok(st.status === 'streaming' || st.status === 'completed');
    await new Promise<void>((r) => setTimeout(r, 80));
    assert.equal(targetHeaders['authorization'], undefined);
    assert.equal(targetHeaders['x-api-key'], undefined);
    assert.equal(targetHeaders['x-custom-auth'], undefined);
    const completed = mgr.getState();
    assert.equal(completed.status, 'completed');
    assert.ok(!completed.events[0]!.data.includes('standalone_raw_bearer_999'));
    assert.ok(completed.events[0]!.data.includes('***REDACTED***'));

    // Premature socket destroy transitions to error rather than staying streaming
    const abrupt = await mgr.connect({
      url: `http://127.0.0.1:${tAddr.port}/abrupt`,
      environment: null,
      secrets: noopSecrets,
    });
    assert.equal(abrupt.status, 'streaming');
    await new Promise<void>((r) => setTimeout(r, 100));
    assert.equal(mgr.getState().status, 'error');
  } finally {
    mgr.dispose();
    await new Promise<void>((r) => originServer.close(() => r()));
    await new Promise<void>((r) => targetServer.close(() => r()));
  }
});

test('GraphQL Schema Explorer: parseGraphqlIntrospection, type formatting, cyclic operation/variables generation, field snippets & search', () => {
  const sampleIntrospection = {
    data: {
      __schema: {
        queryType: { name: 'Query' },
        mutationType: { name: 'Mutation' },
        subscriptionType: null,
        types: [
          {
            kind: 'OBJECT',
            name: '__Schema',
            fields: [],
          },
          {
            kind: 'SCALAR',
            name: 'ID',
          },
          {
            kind: 'SCALAR',
            name: 'String',
          },
          {
            kind: 'SCALAR',
            name: 'Int',
          },
          {
            kind: 'ENUM',
            name: 'Role',
            description: 'User access role',
            enumValues: [
              { name: 'ADMIN', description: 'Administrator' },
              { name: 'MEMBER', isDeprecated: true, deprecationReason: 'Use USER instead' },
            ],
          },
          {
            kind: 'INPUT_OBJECT',
            name: 'CreateUserInput',
            inputFields: [
              {
                name: 'email',
                type: { kind: 'NON_NULL', name: null, ofType: { kind: 'SCALAR', name: 'String' } },
              },
              {
                name: 'role',
                type: { kind: 'ENUM', name: 'Role' },
                defaultValue: 'ADMIN',
              },
              {
                name: 'tags',
                type: {
                  kind: 'LIST',
                  name: null,
                  ofType: {
                    kind: 'NON_NULL',
                    name: null,
                    ofType: { kind: 'SCALAR', name: 'String' },
                  },
                },
              },
            ],
          },
          {
            kind: 'OBJECT',
            name: 'User',
            description: 'Registered account',
            fields: [
              {
                name: 'id',
                args: [],
                type: { kind: 'NON_NULL', name: null, ofType: { kind: 'SCALAR', name: 'ID' } },
              },
              {
                name: 'name',
                args: [],
                type: { kind: 'SCALAR', name: 'String' },
              },
              {
                name: 'role',
                args: [],
                type: { kind: 'ENUM', name: 'Role' },
              },
              {
                name: 'bestFriend',
                args: [],
                type: { kind: 'OBJECT', name: 'User' },
              },
            ],
          },
          {
            kind: 'UNION',
            name: 'SearchResult',
            possibleTypes: [{ kind: 'OBJECT', name: 'User' }],
          },
          {
            kind: 'OBJECT',
            name: 'Query',
            fields: [
              {
                name: 'user',
                description: 'Fetch a single user by ID',
                args: [
                  {
                    name: 'id',
                    type: { kind: 'NON_NULL', name: null, ofType: { kind: 'SCALAR', name: 'ID' } },
                  },
                ],
                type: { kind: 'OBJECT', name: 'User' },
              },
              {
                name: 'search',
                args: [{ name: 'q', type: { kind: 'SCALAR', name: 'String' } }],
                type: {
                  kind: 'LIST',
                  name: null,
                  ofType: { kind: 'UNION', name: 'SearchResult' },
                },
              },
            ],
          },
          {
            kind: 'OBJECT',
            name: 'Mutation',
            fields: [
              {
                name: 'createUser',
                args: [
                  {
                    name: 'input',
                    type: {
                      kind: 'NON_NULL',
                      name: null,
                      ofType: { kind: 'INPUT_OBJECT', name: 'CreateUserInput' },
                    },
                  },
                ],
                type: { kind: 'NON_NULL', name: null, ofType: { kind: 'OBJECT', name: 'User' } },
              },
            ],
          },
        ],
      },
    },
  };

  assert.equal(hasGraphqlIntrospectionSchema(sampleIntrospection), true);
  assert.equal(hasGraphqlIntrospectionSchema(JSON.stringify(sampleIntrospection)), true);
  assert.equal(hasGraphqlIntrospectionSchema('{"data":{"hello":"world"}}'), false);

  const parsed = parseGraphqlIntrospection(JSON.stringify(sampleIntrospection));
  assert.equal(parsed.ok, true);
  if (!parsed.ok) return;

  const { schema } = parsed;
  assert.equal(schema.queryTypeName, 'Query');
  assert.equal(schema.mutationTypeName, 'Mutation');
  assert.equal(schema.queries.length, 2);
  assert.equal(schema.mutations.length, 1);
  // Built-in __Schema must be excluded from user-facing types
  assert.equal(
    schema.types.some((t) => t.name === '__Schema'),
    false,
  );

  // Type formatting & unwrapping
  const listType = schema.typeMap.CreateUserInput!.inputFields.find((f) => f.name === 'tags')!.type;
  assert.equal(formatGraphqlTypeRef(listType), '[String!]');
  assert.deepEqual(unwrapGraphqlTypeRef(listType), {
    name: 'String',
    kind: 'SCALAR',
    isList: true,
    isNonNull: false,
  });

  // Query generation (with cyclic User -> bestFriend -> User protection)
  const userOp = generateGraphqlOperation(schema, 'query', 'user');
  assert.ok(userOp);
  assert.equal(userOp.operationName, 'User');
  assert.ok(userOp.query.includes('query User($id: ID!)'));
  assert.ok(userOp.query.includes('user(id: $id)'));
  assert.ok(userOp.query.includes('id'));
  assert.ok(userOp.query.includes('name'));
  assert.deepEqual(JSON.parse(userOp.variables), { id: '1' });

  // Mutation generation with InputObject + Enum default + List
  const createOp = generateGraphqlOperation(schema, 'mutation', 'createUser');
  assert.ok(createOp);
  assert.equal(createOp.operationName, 'CreateUser');
  assert.ok(createOp.query.includes('mutation CreateUser($input: CreateUserInput!)'));
  assert.deepEqual(JSON.parse(createOp.variables), {
    input: {
      email: '',
      role: 'ADMIN',
      tags: [''],
    },
  });

  // Union generation includes __typename and inline fragment
  const searchOp = generateGraphqlOperation(schema, 'query', 'search');
  assert.ok(searchOp);
  assert.ok(searchOp.query.includes('__typename'));
  assert.ok(searchOp.query.includes('... on User'));

  // Field snippet generation
  const snippet = generateGraphqlFieldSnippet(schema, schema.queries[0]!);
  assert.ok(snippet.startsWith('user(id: $id) {'));

  // Schema search across operations, types, and fields
  const hits = searchGraphqlSchema(schema, 'role');
  assert.ok(hits.some((h) => h.category === 'type' && h.name === 'Role'));
  assert.ok(
    hits.some((h) => h.category === 'field' && h.parentType === 'User' && h.name === 'role'),
  );

  // Error handling for disabled introspection / GraphQL errors / malformed JSON
  const errRes = parseGraphqlIntrospection({ errors: [{ message: 'Introspection is disabled' }] });
  assert.equal(errRes.ok, false);
  if (!errRes.ok) {
    assert.match(errRes.error, /Introspection is disabled/);
  }
  const badJson = parseGraphqlIntrospection('{not-json');
  assert.equal(badJson.ok, false);
});

test('GraphQL Schema Explorer: live HTTP introspection round-trip with SSRF guard & schema parsing', async () => {
  const { createServer } = await import('node:http');
  let receivedOpName = '';
  let receivedAuth = '';

  const server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => chunks.push(c));
    req.on('end', () => {
      receivedAuth = String(req.headers.authorization ?? '');
      try {
        const body = JSON.parse(Buffer.concat(chunks).toString('utf8')) as {
          query?: string;
          operationName?: string;
        };
        receivedOpName = body.operationName ?? '';
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(
          JSON.stringify({
            data: {
              __schema: {
                queryType: { name: 'Query' },
                mutationType: null,
                subscriptionType: null,
                types: [
                  {
                    kind: 'OBJECT',
                    name: 'Query',
                    fields: [
                      {
                        name: 'health',
                        args: [],
                        type: { kind: 'SCALAR', name: 'String' },
                      },
                    ],
                  },
                  { kind: 'SCALAR', name: 'String' },
                ],
              },
            },
          }),
        );
      } catch {
        res.writeHead(400);
        res.end('bad request');
      }
    });
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  assert.ok(addr && typeof addr === 'object');

  try {
    const ep = createEmptyEndpoint({
      id: 'ep-gql-live',
      name: 'Live GQL',
      method: 'POST',
      url: `http://127.0.0.1:${addr.port}/graphql`,
      auth: { type: 'bearer', token: 'gql-live-secret-token' },
      body: {
        mode: 'graphql',
        content: '',
        graphql: {
          query: GRAPHQL_INTROSPECTION_QUERY,
          operationName: 'IntrospectionQuery',
          variables: '',
        },
      },
    });

    const execResult = await executeHttpRequest({
      endpoint: ep,
      environment: null,
      secrets: {
        getEnvSecret: async () => null,
        setEnvSecret: async () => undefined,
        getEndpointAuthSecret: async () => null,
      },
      blockCloudMetadata: true,
    });

    assert.equal(execResult.response.status, 200);
    assert.equal(receivedOpName, 'IntrospectionQuery');
    assert.equal(receivedAuth, 'Bearer gql-live-secret-token');
    assert.equal((execResult.response.redactedCurl ?? '').includes('gql-live-secret-token'), false);

    const parsed = parseGraphqlIntrospection(execResult.response.body);
    assert.equal(parsed.ok, true);
    if (parsed.ok) {
      assert.equal(parsed.schema.queries.length, 1);
      assert.equal(parsed.schema.queries[0]?.name, 'health');
    }
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test('Step 10 review regressions: prototype-safe typeMap, cyclic INPUT_OBJECT, Unknown wrapper fallback, valid snippet insertion & secret URL redaction', () => {
  // 1. Prototype pollution & Object.prototype collision guard
  const hostileJson = `{
    "data": {
      "__schema": {
        "queryType": { "name": "Query" },
        "mutationType": { "name": "Mutation" },
        "types": [
          { "kind": "OBJECT", "name": "__proto__", "fields": [] },
          { "kind": "OBJECT", "name": "constructor", "fields": [] },
          { "kind": "OBJECT", "name": "prototype", "fields": [] },
          { "kind": "SCALAR", "name": "String" },
          {
            "kind": "INPUT_OBJECT",
            "name": "FilterInput",
            "inputFields": [
              { "name": "keyword", "type": { "kind": "SCALAR", "name": "String" } },
              {
                "name": "nested",
                "type": { "kind": "LIST", "name": null, "ofType": { "kind": "INPUT_OBJECT", "name": "FilterInput" } }
              },
              {
                "name": "truncated",
                "type": { "kind": "NON_NULL", "name": null, "ofType": null }
              }
            ]
          },
          {
            "kind": "OBJECT",
            "name": "Query",
            "fields": [
              {
                "name": "items",
                "args": [{ "name": "filter", "type": { "kind": "INPUT_OBJECT", "name": "FilterInput" } }],
                "type": { "kind": "SCALAR", "name": "String" }
              }
            ]
          },
          {
            "kind": "OBJECT",
            "name": "Mutation",
            "fields": [
              {
                "name": "ping",
                "args": [{ "name": "msg", "type": { "kind": "NON_NULL", "name": null, "ofType": { "kind": "SCALAR", "name": "String" } } }],
                "type": { "kind": "SCALAR", "name": "String" }
              }
            ]
          }
        ]
      }
    }
  }`;

  const parsed = parseGraphqlIntrospection(hostileJson);
  assert.equal(parsed.ok, true);
  if (!parsed.ok) return;
  const { schema } = parsed;

  assert.equal(Object.getPrototypeOf(schema.typeMap), null);
  assert.equal(getSchemaType(schema, '__proto__'), undefined);
  assert.equal(getSchemaType(schema, 'constructor'), undefined);
  assert.equal(getSchemaType(schema, 'toString'), undefined);
  assert.equal(
    schema.types.some((t) => t.name === '__proto__' || t.name === 'constructor'),
    false,
  );

  // 2. Truncated NON_NULL wrapper falls back to Unknown, not String
  const filterType = getSchemaType(schema, 'FilterInput');
  assert.ok(filterType);
  const truncField = filterType.inputFields.find((f) => f.name === 'truncated');
  assert.ok(truncField);
  assert.equal(formatGraphqlTypeRef(truncField.type), 'Unknown');

  // 3. Cyclic INPUT_OBJECT terminates cleanly
  const itemsOp = generateGraphqlOperation(schema, 'query', 'items');
  assert.ok(itemsOp);
  const parsedVars = JSON.parse(itemsOp.variables) as {
    filter: { keyword: string; nested: unknown[] };
  };
  assert.equal(parsedVars.filter.keyword, '');
  assert.ok(Array.isArray(parsedVars.filter.nested));

  // 4. insertGraphqlFieldSnippet wraps mutation with variable decls when empty, and inserts inside closing } when non-empty
  const mutField = schema.mutations[0]!;
  const snippet = generateGraphqlFieldSnippet(schema, mutField);
  const emptyInserted = insertGraphqlFieldSnippet('', snippet, 'mutation', mutField);
  assert.ok(emptyInserted.startsWith('mutation Ping($msg: String!) {'));
  assert.ok(emptyInserted.includes('  ping(msg: $msg)'));

  const existingInserted = insertGraphqlFieldSnippet(
    'query Existing {\n  health\n}',
    'items(filter: $filter)',
    'query',
  );
  assert.equal(existingInserted, 'query Existing {\n  health\n  items(filter: $filter)\n}');

  // 5. redactUrl with secretValues scrubs secrets embedded in URL path segments
  const scrubbedUrl = redactUrl('https://api.example.com/v1/tok-path-secret-999/graphql', [
    'tok-path-secret-999',
  ]);
  assert.equal(scrubbedUrl.includes('tok-path-secret-999'), false);
});

test('Step 11 WebSocket heartbeat: ping/pong RTT measurement & payload mode with secret redaction', async () => {
  const { WebSocketServer } = await import('ws');
  const { createWsClientManager } =
    await import('../examples/plugins/api-studio/src/worker/ws-client.js');

  const receivedByServer: string[] = [];
  const wss = new WebSocketServer({ host: '127.0.0.1', port: 0 });
  await new Promise<void>((resolve) => wss.once('listening', () => resolve()));
  const addr = wss.address();
  assert.ok(addr && typeof addr === 'object');
  const wsUrl = `ws://127.0.0.1:${addr.port}/hb`;

  wss.on('connection', (sock) => {
    sock.on('message', (data) => {
      receivedByServer.push(data.toString('utf8'));
    });
  });

  const secrets = {
    getEnvSecret: async (_envId: string, key: string) =>
      key === 'hbToken' ? 'hb-vault-secret-999' : null,
    setEnvSecret: async () => {},
  };
  const env = {
    id: 'env-hb',
    name: 'HB',
    variables: [
      { id: 'v1', key: 'hbToken', value: '', secret: true, enabled: true, hasSecret: true },
    ],
    updatedAt: new Date().toISOString(),
  };

  const client = createWsClientManager(() => {});
  try {
    // 1. Protocol-level Ping/Pong RTT
    const st1 = await client.connect({
      url: wsUrl,
      heartbeat: { enabled: true, mode: 'ping', intervalMs: 120 },
      environment: env,
      secrets,
      blockCloudMetadata: true,
    });
    assert.equal(st1.status, 'connected');
    await new Promise((r) => setTimeout(r, 320));
    const afterPing = client.getState();
    assert.ok((afterPing.pingsSent ?? 0) >= 1, 'should send at least 1 ping frame');
    assert.ok((afterPing.pongsReceived ?? 0) >= 1, 'should receive at least 1 pong frame');
    assert.equal(typeof afterPing.lastRttMs, 'number', 'should record lastRttMs on pong');
    assert.ok((afterPing.lastRttMs ?? -1) >= 0);

    client.disconnect();
    const pingsAfterDisconnect = client.getState().pingsSent ?? 0;
    await new Promise((r) => setTimeout(r, 200));
    assert.equal(
      client.getState().pingsSent ?? 0,
      pingsAfterDisconnect,
      'heartbeat must stop after disconnect',
    );

    // 2. Payload mode with secret template redaction
    const st2 = await client.connect({
      url: wsUrl,
      heartbeat: {
        enabled: true,
        mode: 'payload',
        intervalMs: 120,
        payload: '{"type":"keepalive","token":"{{hbToken}}"}',
      },
      environment: env,
      secrets,
      blockCloudMetadata: true,
    });
    assert.equal(st2.status, 'connected');
    await new Promise((r) => setTimeout(r, 260));
    const afterPayload = client.getState();
    assert.ok(
      receivedByServer.some((m) => m.includes('hb-vault-secret-999')),
      'server receives resolved payload',
    );
    const sentFrames = afterPayload.messages.filter((m) => m.direction === 'sent');
    assert.ok(sentFrames.length >= 1, 'sent heartbeat frame recorded');
    for (const f of sentFrames) {
      assert.equal(
        f.payload.includes('hb-vault-secret-999'),
        false,
        'vault secret must be redacted in stored frames',
      );
      assert.ok(f.payload.includes('***REDACTED***'));
    }
    client.disconnect();
  } finally {
    client.dispose();
    await new Promise<void>((resolve) => wss.close(() => resolve()));
  }
});

test('Step 11 WebSocket auto-reconnect: exponential backoff on server drop, suppressed on manual disconnect & SSRF block', async () => {
  const { WebSocketServer } = await import('ws');
  const { createWsClientManager } =
    await import('../examples/plugins/api-studio/src/worker/ws-client.js');

  let serverConnections = 0;
  const wss = new WebSocketServer({ host: '127.0.0.1', port: 0 });
  await new Promise<void>((resolve) => wss.once('listening', () => resolve()));
  const addr = wss.address();
  assert.ok(addr && typeof addr === 'object');
  const wsUrl = `ws://127.0.0.1:${addr.port}/reconnect`;

  wss.on('connection', (sock) => {
    serverConnections += 1;
    if (serverConnections === 1) {
      // Simulate unexpected server drop right after handshake
      setTimeout(() => sock.close(1011, 'Server restarting'), 40);
    }
  });

  const secrets = {
    getEnvSecret: async () => null,
    setEnvSecret: async () => {},
  };

  const statuses: string[] = [];
  const client = createWsClientManager((ev) => {
    if (ev.type === 'state') {
      statuses.push(ev.state.status);
    }
  });

  try {
    const initial = await client.connect({
      url: wsUrl,
      reconnect: { enabled: true, maxAttempts: 3, initialDelayMs: 80, maxDelayMs: 500 },
      environment: null,
      secrets,
      blockCloudMetadata: true,
    });
    assert.equal(initial.status, 'connected');

    // Wait for drop + reconnect
    await new Promise((r) => setTimeout(r, 320));
    const reconnectedState = client.getState();
    assert.equal(
      serverConnections,
      2,
      'client should automatically reconnect once after server drop',
    );
    assert.ok(statuses.includes('reconnecting'), 'should emit reconnecting status');
    assert.equal(reconnectedState.status, 'connected', 'should recover to connected state');
    assert.equal(reconnectedState.reconnectAttempt, 0, 'reconnectAttempt resets to 0 on open');

    // Explicit manual disconnect must NOT trigger reconnect
    client.disconnect();
    await new Promise((r) => setTimeout(r, 220));
    assert.equal(serverConnections, 2, 'manual disconnect must not trigger reconnect');
    assert.equal(client.getState().status, 'disconnected');

    // SSRF-blocked target must NEVER schedule reconnect even when reconnect.enabled is true
    const blocked = await client.connect({
      url: 'ws://169.254.169.254/latest/meta-data',
      reconnect: { enabled: true, maxAttempts: 5, initialDelayMs: 50, maxDelayMs: 200 },
      environment: null,
      secrets,
      blockCloudMetadata: true,
    });
    assert.equal(blocked.status, 'error');
    assert.equal(blocked.nextReconnectAt, undefined);
    await new Promise((r) => setTimeout(r, 150));
    assert.equal(
      client.getState().status,
      'error',
      'SSRF-blocked URL must never enter reconnecting',
    );
  } finally {
    client.dispose();
    await new Promise<void>((resolve) => wss.close(() => resolve()));
  }
});

test('Step 11 WebSocket saved session redaction & Markdown/JSON transcript export', async () => {
  const {
    buildWsTranscriptFilename,
    exportWsTranscriptAsJson,
    exportWsTranscriptAsMarkdown,
    sanitizeWsSessionForSave,
  } = await import('../examples/plugins/api-studio/src/shared/exporters.js');

  const rawSession = {
    id: 'wss-1',
    name: '  Realtime Feed  ',
    url: 'wss://alice:topsecretpw@realtime.example.com/ws?token=literal-q-tok&room=lobby#access_token=frag-tok',
    protocols: ['graphql-transport-ws', ''],
    headers: [
      { id: 'h1', key: 'Authorization', value: 'Bearer sk-literal-bearer-123', enabled: true },
      { id: 'h2', key: 'X-Api-Key', value: '{{myApiKey}}', enabled: true },
      { id: 'h3', key: 'X-Auth-Template', value: 'Bearer {{wsToken}}', enabled: true },
      { id: 'h4', key: 'X-Client', value: 'api-studio', enabled: true },
    ],
    heartbeat: {
      enabled: true,
      intervalMs: 15000,
      mode: 'payload' as const,
      payload: '{"type":"ping","api_key":"hb-literal-key","keep":"{{hbVar}}"}',
    },
    reconnect: {
      enabled: true,
      maxAttempts: 5,
      initialDelayMs: 1000,
      maxDelayMs: 30000,
    },
    samplePayload: '{"action":"auth","password":"body-literal-pw","token":"{{sessionToken}}"}',
    updatedAt: '2026-12-19T12:00:00.000Z',
  };

  const sanitized = sanitizeWsSessionForSave(rawSession);
  assert.equal(sanitized.name, 'Realtime Feed');
  assert.equal(sanitized.url.includes('topsecretpw'), false, 'URL password must be redacted');
  assert.equal(
    sanitized.url.includes('literal-q-tok'),
    false,
    'sensitive query param must be redacted',
  );
  assert.equal(
    sanitized.url.includes('frag-tok'),
    false,
    'sensitive fragment param must be redacted',
  );
  assert.ok(sanitized.url.includes('room=lobby'), 'non-sensitive query param preserved');
  assert.deepEqual(sanitized.protocols, ['graphql-transport-ws']);
  assert.equal(sanitized.headers[0]?.value, '***REDACTED***', 'literal Authorization redacted');
  assert.equal(sanitized.headers[1]?.value, '{{myApiKey}}', 'template header value preserved');
  assert.equal(sanitized.headers[2]?.value, 'Bearer {{wsToken}}', 'Bearer template preserved');
  assert.equal(sanitized.headers[3]?.value, 'api-studio', 'non-sensitive header preserved');
  assert.equal(sanitized.heartbeat?.payload?.includes('hb-literal-key'), false);
  assert.ok(sanitized.heartbeat?.payload?.includes('{{hbVar}}'));
  assert.equal(sanitized.samplePayload?.includes('body-literal-pw'), false);
  assert.ok(sanitized.samplePayload?.includes('{{sessionToken}}'));

  const wsState = {
    status: 'connected' as const,
    url: 'wss://realtime.example.com/ws?token=leak-me',
    redactedUrl: 'wss://realtime.example.com/ws?token=***REDACTED***',
    protocol: 'graphql-transport-ws',
    connectedAt: '2026-12-19T12:00:00.000Z',
    heartbeat: { enabled: true, intervalMs: 30000, mode: 'ping' as const },
    pingsSent: 4,
    pongsReceived: 4,
    lastRttMs: 12,
    messages: [
      {
        id: 'f1',
        direction: 'sent' as const,
        payload: '{"auth":"Bearer leak-bearer-777"}',
        sizeBytes: 34,
        timestamp: '2026-12-19T12:00:01.000Z',
      },
      {
        id: 'f2',
        direction: 'received' as const,
        payload: 'hello ```fence``` world',
        sizeBytes: 23,
        timestamp: '2026-12-19T12:00:02.000Z',
      },
    ],
  };

  const md = exportWsTranscriptAsMarkdown(wsState, wsState.messages);
  assert.ok(md.includes('# WebSocket Transcript'));
  assert.ok(md.includes('Last RTT: 12 ms'));
  assert.equal(md.includes('leak-bearer-777'), false, 'MD export must scrub Bearer tokens');
  assert.ok(md.includes('\\`\\`\\`fence\\`\\`\\`'), 'MD export must escape triple backticks');

  const jsonStr = exportWsTranscriptAsJson(wsState, wsState.messages);
  const parsedJson = JSON.parse(jsonStr) as {
    frameCount: number;
    lastRttMs: number;
    frames: Array<{ payload: string }>;
  };
  assert.equal(parsedJson.frameCount, 2);
  assert.equal(parsedJson.lastRttMs, 12);
  assert.equal(parsedJson.frames[0]?.payload.includes('leak-bearer-777'), false);

  assert.equal(
    buildWsTranscriptFilename('wss://realtime.example.com/ws?token=secret', 'markdown'),
    'realtime-example-com-ws-ws-transcript.md',
  );
  assert.equal(
    buildWsTranscriptFilename('wss://realtime.example.com/ws?token=secret', 'json'),
    'realtime-example-com-ws-ws-transcript.json',
  );
});

test('Step 11 review regressions: transcript JSON/query redaction, literal heartbeat secret scrubbing, URL-derived payload scrubbing, DNS rebinding on reconnect, exhaustion & dispose cleanup', async () => {
  const { WebSocketServer } = await import('ws');
  const { createWsClientManager } =
    await import('../examples/plugins/api-studio/src/worker/ws-client.js');
  const { exportWsTranscriptAsJson, exportWsTranscriptAsMarkdown, sanitizeWsSessionForSave } =
    await import('../examples/plugins/api-studio/src/shared/exporters.js');

  // 1. Transcript MD & JSON export must redact sensitive JSON keys AND query-style secrets (not just Bearer)
  const leakyWsState = {
    status: 'connected' as const,
    url: 'wss://api.example.com/ws',
    redactedUrl: 'wss://api.example.com/ws',
    heartbeat: {
      enabled: true,
      intervalMs: 15000,
      mode: 'payload' as const,
      payload: '{"api_key":"never-export"}',
    },
    messages: [
      {
        id: 'm1',
        direction: 'sent' as const,
        payload: '{"action":"login","api_key":"sk-json-leak-1","password":"pw-json-leak-2"}',
        sizeBytes: 70,
        timestamp: '2026-12-19T12:10:00.000Z',
      },
      {
        id: 'm2',
        direction: 'received' as const,
        payload: 'redirect https://example.com/cb?token=query-leak-3&ok=1',
        sizeBytes: 54,
        timestamp: '2026-12-19T12:10:01.000Z',
      },
    ],
  };
  const md = exportWsTranscriptAsMarkdown(leakyWsState, leakyWsState.messages);
  const js = exportWsTranscriptAsJson(leakyWsState, leakyWsState.messages);
  for (const leak of ['sk-json-leak-1', 'pw-json-leak-2', 'query-leak-3', 'never-export']) {
    assert.equal(md.includes(leak), false, `MD transcript leaked ${leak}`);
    assert.equal(js.includes(leak), false, `JSON transcript leaked ${leak}`);
  }
  const parsedJs = JSON.parse(js) as { heartbeat?: Record<string, unknown> };
  assert.equal(
    'payload' in (parsedJs.heartbeat ?? {}),
    false,
    'JSON export heartbeat omits payload key',
  );

  // 2. sanitizeWsSessionForSave scrubs URL-extracted literal secrets echoed in samplePayload & key=value payloads
  const urlDerived = sanitizeWsSessionForSave({
    id: 'wss-2',
    name: 'URL Secret Cross-Ref',
    url: 'wss://rt.example.com/ws?token=url-tok-secret-88',
    protocols: [],
    headers: [],
    heartbeat: {
      enabled: true,
      intervalMs: 10000,
      mode: 'payload',
      payload: 'token=kv-hb-secret-77&ping=1',
    },
    samplePayload: '{"sid":"url-tok-secret-88","ok":true}',
    updatedAt: '2026-12-19T12:10:00.000Z',
  });
  assert.equal(
    urlDerived.samplePayload?.includes('url-tok-secret-88'),
    false,
    'URL literal secret scrubbed from samplePayload',
  );
  assert.equal(
    urlDerived.heartbeat?.payload?.includes('kv-hb-secret-77'),
    false,
    'key=value secret scrubbed from heartbeat.payload',
  );

  // 3. Worker state.heartbeat.payload & stored sent heartbeat frames scrub literal secrets (not in vault)
  const wss = new WebSocketServer({ host: '127.0.0.1', port: 0 });
  await new Promise<void>((resolve) => wss.once('listening', () => resolve()));
  const addr = wss.address();
  assert.ok(addr && typeof addr === 'object');
  const wsUrl = `ws://127.0.0.1:${addr.port}/sec`;

  const secrets = {
    getEnvSecret: async () => null,
    setEnvSecret: async () => {},
  };

  let conns = 0;
  wss.on('connection', (sock) => {
    conns += 1;
    if (conns === 2) {
      // Drop immediately for DNS rebinding reconnect test
      setTimeout(() => sock.close(1011, 'Drop for rebind'), 30);
    }
  });

  const client = createWsClientManager(() => {});
  try {
    const st = await client.connect({
      url: wsUrl,
      heartbeat: {
        enabled: true,
        mode: 'payload',
        intervalMs: 110,
        payload: '{"type":"hb","api_key":"literal-hb-leak-44"}',
      },
      environment: null,
      secrets,
      blockCloudMetadata: true,
    });
    assert.equal(st.status, 'connected');
    assert.equal(
      st.heartbeat?.payload?.includes('literal-hb-leak-44'),
      false,
      'state.heartbeat.payload must scrub literal secrets',
    );
    await new Promise((r) => setTimeout(r, 220));
    const sentFrames = client.getState().messages.filter((m) => m.direction === 'sent');
    assert.ok(sentFrames.length >= 1);
    for (const f of sentFrames) {
      assert.equal(
        f.payload.includes('literal-hb-leak-44'),
        false,
        'stored sent heartbeat frame must scrub literal secrets',
      );
    }
    client.disconnect();

    // 4. DNS rebinding on reconnect attempt 2: attempt 1 resolves to 127.0.0.1 and drops; attempt 2 resolves to 169.254.169.254 -> blocked & stops
    let lookupCalls = 0;
    const rebindClient = createWsClientManager(() => {});
    try {
      const s1 = await rebindClient.connect({
        url: `ws://rebind.example.test:${addr.port}/sec`,
        reconnect: { enabled: true, maxAttempts: 3, initialDelayMs: 60, maxDelayMs: 200 },
        environment: null,
        secrets,
        blockCloudMetadata: true,
        dnsLookup: async () => {
          lookupCalls += 1;
          // Pre-connect + ws handshake for attempt 1 return 127.0.0.1; subsequent calls for attempt 2 return cloud metadata IP
          if (lookupCalls <= 2) {
            return [{ address: '127.0.0.1', family: 4 }];
          }
          return [{ address: '169.254.169.254', family: 4 }];
        },
      });
      assert.equal(s1.status, 'connected');
      await new Promise((r) => setTimeout(r, 260));
      const afterRebind = rebindClient.getState();
      assert.equal(
        afterRebind.status,
        'error',
        'DNS rebinding on reconnect must block and set error',
      );
      assert.equal(
        afterRebind.nextReconnectAt,
        undefined,
        'SSRF block on reconnect must stop further retries',
      );
      assert.ok((afterRebind.lastError ?? '').includes('Blocked SSRF'));
    } finally {
      rebindClient.dispose();
    }
  } finally {
    client.dispose();
    await new Promise<void>((resolve) => wss.close(() => resolve()));
  }

  // 5. Initial connect() to closed port with reconnect enabled settles as 'reconnecting' and exhausts cleanly
  const closedWss = new WebSocketServer({ host: '127.0.0.1', port: 0 });
  await new Promise<void>((resolve) => closedWss.once('listening', () => resolve()));
  const closedAddr = closedWss.address();
  assert.ok(closedAddr && typeof closedAddr === 'object');
  const closedPort = closedAddr.port;
  await new Promise<void>((resolve) => closedWss.close(() => resolve()));

  const exhaustClient = createWsClientManager(() => {});
  try {
    const firstRes = await exhaustClient.connect({
      url: `ws://127.0.0.1:${closedPort}/closed`,
      reconnect: { enabled: true, maxAttempts: 1, initialDelayMs: 60, maxDelayMs: 120 },
      environment: null,
      secrets,
      blockCloudMetadata: true,
    });
    assert.equal(
      firstRes.status,
      'reconnecting',
      'initial failed connect with auto-reconnect enabled settles as reconnecting',
    );
    assert.equal(firstRes.reconnectAttempt, 1);
    assert.ok(firstRes.nextReconnectAt);
    await new Promise((r) => setTimeout(r, 220));
    const exhausted = exhaustClient.getState();
    assert.equal(exhausted.nextReconnectAt, undefined);
    assert.ok(
      exhausted.messages.some((m) => m.payload.includes('max reconnect attempts 1 reached')),
      'exhausted reconnect logs max attempts message',
    );
  } finally {
    exhaustClient.dispose();
  }

  // 6. dispose() cancels active reconnectTimer cleanly
  let eventsAfterDispose = 0;
  let isDisposed = false;
  const disposeClient = createWsClientManager(() => {
    if (isDisposed) eventsAfterDispose += 1;
  });
  const pendingRes = await disposeClient.connect({
    url: `ws://127.0.0.1:${closedPort}/dispose-test`,
    reconnect: { enabled: true, maxAttempts: 5, initialDelayMs: 80, maxDelayMs: 200 },
    environment: null,
    secrets,
    blockCloudMetadata: true,
  });
  assert.equal(pendingRes.status, 'reconnecting');
  isDisposed = true;
  disposeClient.dispose();
  await new Promise((r) => setTimeout(r, 180));
  assert.equal(eventsAfterDispose, 0, 'no events emitted after dispose() cancels reconnect timer');
});

test('Path Params: extract, sync with OpenAPI docMeta, URL-encode substitution, and executor/cURL support', async () => {
  // 1. Extraction supports {param} and /:param while ignoring {{envVar}}, ports, queries, hashes, and custom method suffixes
  assert.deepEqual(
    extractPathParamNames(
      'https://api.github.com:443/repos/{owner}/{repo}/issues/:issue_number?filter={ignored}#{hash}',
    ),
    ['owner', 'repo', 'issue_number'],
  );
  assert.deepEqual(extractPathParamNames('{{baseUrl}}/v1/projects/{projectId}:cancel'), [
    'projectId',
  ]);
  assert.deepEqual(extractPathParamNames('https://{{host}}/plain/path'), []);

  // 2. Sync falls back to docMeta examples when unset, but respects explicit user edits (including clearing to empty)
  const docParams = [
    {
      name: 'owner',
      in: 'path' as const,
      required: true,
      type: 'string',
      example: 'octocat',
      description: 'Repo owner',
    },
    { name: 'repo', in: 'path' as const, required: true, type: 'string', example: 'Hello-World' },
  ];
  const initialSynced = syncPathParams(
    'https://api.github.com/repos/{owner}/{repo}',
    undefined,
    docParams,
  );
  assert.deepEqual(
    initialSynced.map((r) => [r.key, r.value, r.description]),
    [
      ['owner', 'octocat', 'Repo owner'],
      ['repo', 'Hello-World', undefined],
    ],
  );

  const userCleared = syncPathParams(
    'https://api.github.com/repos/{owner}/{repo}',
    [
      { id: 'p1', key: 'owner', value: '', enabled: true },
      { id: 'p2', key: 'repo', value: 'atelier-handoff', enabled: true },
    ],
    docParams,
  );
  assert.equal(userCleared[0]?.value, '');
  assert.equal(userCleared[1]?.value, 'atelier-handoff');

  // 3. Substitution encodes special characters and expands {{var}} inside path values
  const substituted = applyPathParamsToUrl(
    'https://api.example.com/repos/{owner}/{repo}?tab=readme#top',
    [
      { id: 'p1', key: 'owner', value: '{{org}}', enabled: true },
      { id: 'p2', key: 'repo', value: 'a/b?c#d', enabled: true },
    ],
    (raw) => resolveTemplateString(raw, { variables: { org: 'CoderLambert' } }),
  );
  assert.equal(
    substituted,
    'https://api.example.com/repos/CoderLambert/a%2Fb%3Fc%23d?tab=readme#top',
  );

  // 4. OpenAPI import populates pathParams and cURL exporter substitutes them cleanly
  const imported = importOpenApiDocument(
    {
      openapi: '3.0.3',
      info: { title: 'GitHub Mini', version: '1.0.0' },
      servers: [{ url: 'https://api.github.com' }],
      paths: {
        '/repos/{owner}/{repo}': {
          get: {
            summary: 'Get Repo',
            parameters: [
              {
                name: 'owner',
                in: 'path',
                required: true,
                schema: { type: 'string' },
                example: 'octocat',
              },
              {
                name: 'repo',
                in: 'path',
                required: true,
                schema: { type: 'string' },
                example: 'Hello-World',
              },
            ],
            responses: { '200': { description: 'OK' } },
          },
        },
      },
    },
    'github-mini.json',
  );
  const repoEp = imported.endpoints[0]!;
  assert.deepEqual(
    repoEp.pathParams?.map((r) => [r.key, r.value]),
    [
      ['owner', 'octocat'],
      ['repo', 'Hello-World'],
    ],
  );
  const curl = buildEndpointCurl(repoEp);
  assert.ok(
    curl.includes('https://api.github.com/repos/octocat/Hello-World'),
    `Expected substituted path in cURL, got: ${curl}`,
  );

  // 5. HTTP executor resolves {{baseUrl}} + {owner}/{repo} + docMeta fallback & redacts sensitive path params
  let capturedUrl = '';
  const result = await executeHttpRequest({
    endpoint: createEmptyEndpoint({
      method: 'GET',
      url: '{{baseUrl}}/repos/{owner}/{repo}/secret/{token}',
      pathParams: [
        { id: 'p1', key: 'owner', value: '{{myOwner}}', enabled: true },
        { id: 'p2', key: 'repo', value: 'my repo', enabled: true },
        { id: 'p3', key: 'token', value: 'super-secret-path-tok', enabled: true },
      ],
    }),
    environment: {
      id: 'env-1',
      name: 'Test',
      variables: [
        { id: 'v1', key: 'baseUrl', value: 'https://api.github.com', secret: false, enabled: true },
        { id: 'v2', key: 'myOwner', value: 'octocat', secret: false, enabled: true },
      ],
      updatedAt: '2026-12-19T00:00:00.000Z',
    },
    secrets: {
      getEnvSecret: async () => null,
      setEnvSecret: async () => {},
      getEndpointAuthSecret: async () => null,
    },
    blockCloudMetadata: false,
    fetchImpl: (async (input: string | URL | Request) => {
      capturedUrl = String(input);
      return new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }) as typeof fetch,
  });

  assert.equal(
    capturedUrl,
    'https://api.github.com/repos/octocat/my%20repo/secret/super-secret-path-tok',
  );
  assert.equal(result.response.ok, true);
  assert.equal(result.historyEntry.url.includes('super-secret-path-tok'), false);
});

test('Sprint 1 (P2-01): executeHttpRequest attaches redacted actualRequest on success and network error', async () => {
  const env = {
    id: 'env-p201',
    name: 'Prod',
    baseUrl: 'https://api.example.test',
    variables: [
      { id: 'v-tok', key: 'apiToken', value: '', secret: true, enabled: true, hasSecret: true },
      { id: 'v-org', key: 'orgId', value: 'acme', secret: false, enabled: true },
    ],
    updatedAt: '2026-12-19T00:00:00.000Z',
  };
  const secrets = {
    async getEnvSecret(_envId: string, key: string) {
      return key === 'apiToken' ? 'sk_live_vault_secret_8899' : null;
    },
    async setEnvSecret() {},
  };

  const ep = createEmptyEndpoint({
    name: 'Create Order',
    method: 'POST',
    url: '{{baseUrl}}/v1/orgs/{{orgId}}/orders/{orderId}',
    pathParams: [{ id: 'p-1', key: 'orderId', value: 'ord_42', enabled: true, type: 'string' }],
    params: [
      { id: 'q-1', key: 'token', value: '{{apiToken}}', enabled: true, type: 'string' },
      { id: 'q-2', key: 'dryRun', value: 'true', enabled: true, type: 'boolean' },
    ],
    headers: [
      { id: 'h-1', key: 'Cookie', value: 'sid=super_secret_cookie; theme=dark', enabled: true },
      { id: 'h-2', key: 'X-Trace-Id', value: 'trace-123', enabled: true },
    ],
    auth: { type: 'bearer', token: '{{apiToken}}' },
    body: {
      mode: 'json',
      content: '{"note":"ok","leaked":"{{apiToken}}"}',
    },
  });

  const okRes = await executeHttpRequest({
    endpoint: ep,
    environment: env,
    secrets,
    fetchImpl: async () =>
      new Response(JSON.stringify({ id: 'ord_42' }), {
        status: 201,
        headers: { 'content-type': 'application/json' },
      }),
  });

  const actual = okRes.response.actualRequest;
  assert.ok(actual, 'actualRequest should be populated on success');
  assert.equal(actual.method, 'POST');
  assert.ok(actual.url.includes('/v1/orgs/acme/orders/ord_42'));
  assert.ok(actual.url.includes('dryRun=true'));
  assert.ok(
    !actual.url.includes('sk_live_vault_secret_8899'),
    'vault secret must be redacted from actualRequest URL',
  );
  assert.equal(actual.headers.Authorization, '***REDACTED***');
  assert.equal(actual.headers.Cookie, '***REDACTED***');
  assert.equal(actual.headers['X-Trace-Id'], 'trace-123');
  assert.deepEqual(actual.cookies, [
    { name: 'sid', value: '***REDACTED***' },
    { name: 'theme', value: '***REDACTED***' },
  ]);
  assert.ok(actual.body && !actual.body.includes('sk_live_vault_secret_8899'));
  assert.ok(actual.body.includes('***REDACTED***'));

  // Network error path must also attach redacted actualRequest
  const errRes = await executeHttpRequest({
    endpoint: ep,
    environment: env,
    secrets,
    fetchImpl: async () => {
      throw new Error('ECONNREFUSED for sk_live_vault_secret_8899');
    },
  });
  assert.equal(errRes.response.ok, false);
  assert.ok(errRes.response.actualRequest, 'actualRequest should be populated on network error');
  assert.equal(errRes.response.actualRequest.headers.Authorization, '***REDACTED***');
  assert.ok(!errRes.response.actualRequest.url.includes('sk_live_vault_secret_8899'));
  assert.ok(!(errRes.response.error ?? '').includes('sk_live_vault_secret_8899'));
});

test('Sprint 1 (P1-05): executeHttpRequest honors validationEnabled toggle and expectedResponseStatus schema selection', async () => {
  const schema200 = {
    type: 'object',
    required: ['id'],
    properties: { id: { type: 'integer' } },
  };
  const schema400 = {
    type: 'object',
    required: ['errorCode'],
    properties: { errorCode: { type: 'string' } },
  };
  const baseEp = createEmptyEndpoint({
    name: 'Get Pet',
    method: 'GET',
    url: 'https://api.example.test/pets/1',
    responseSchema: schema200,
    docMeta: {
      responses: [
        { statusCode: '200', description: 'OK', schema: schema200 },
        { statusCode: '400', description: 'Bad Request', schema: schema400 },
      ],
    },
  });
  const noopSecrets = {
    async getEnvSecret() {
      return null;
    },
    async setEnvSecret() {},
  };

  // 1. validationEnabled: false bypasses schema validation completely
  const skipped = await executeHttpRequest({
    endpoint: { ...baseEp, validationEnabled: false },
    environment: null,
    secrets: noopSecrets,
    fetchImpl: async () =>
      new Response(JSON.stringify({ wrong: true }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
  });
  assert.equal(skipped.response.schemaValidation, undefined);

  // 2. Auto mode selects 400 schema when HTTP 400 is returned
  const auto400 = await executeHttpRequest({
    endpoint: { ...baseEp, validationEnabled: true, expectedResponseStatus: 'auto' },
    environment: null,
    secrets: noopSecrets,
    fetchImpl: async () =>
      new Response(JSON.stringify({ errorCode: 'INVALID_ID' }), {
        status: 400,
        headers: { 'content-type': 'application/json' },
      }),
  });
  assert.equal(auto400.response.schemaValidation?.checked, true);
  assert.equal(auto400.response.schemaValidation?.valid, true);
  assert.equal(auto400.response.schemaValidation?.statusCode, '400');

  // 3. Explicit expectedResponseStatus='400' validates against 400 schema even if status is 200
  const forced400 = await executeHttpRequest({
    endpoint: { ...baseEp, validationEnabled: true, expectedResponseStatus: '400' },
    environment: null,
    secrets: noopSecrets,
    fetchImpl: async () =>
      new Response(JSON.stringify({ id: 7 }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
  });
  assert.equal(forced400.response.schemaValidation?.checked, true);
  assert.equal(forced400.response.schemaValidation?.valid, false);
  assert.equal(forced400.response.schemaValidation?.statusCode, '400');
});

test('Sprint 1 (P1-02 & P1-03): BaseURL split/merge prevents double-origin paste and syncPathParams preserves OpenAPI type', () => {
  // 1. Template {{baseUrl}} splits cleanly
  const tplSplit = splitEndpointBaseUrl(
    '{{baseUrl}}/v1/users/{id}?active=1',
    'http://127.0.0.1:3000',
  );
  assert.deepEqual(tplSplit, {
    basePrefix: '{{baseUrl}}',
    pathPart: '/v1/users/{id}?active=1',
    bound: true,
  });

  // 2. Active baseUrl prefix splits cleanly
  const envSplit = splitEndpointBaseUrl('https://api.demo.test/v2/items', 'https://api.demo.test/');
  assert.deepEqual(envSplit, {
    basePrefix: 'https://api.demo.test',
    pathPart: '/v2/items',
    bound: true,
  });

  // 3. Foreign origin stays unbound
  const foreignSplit = splitEndpointBaseUrl('https://other.host/ping', 'https://api.demo.test');
  assert.deepEqual(foreignSplit, {
    basePrefix: '',
    pathPart: 'https://other.host/ping',
    bound: false,
  });

  // 4. Merging relative path adds slash safely, while pasting a full URL replaces without double-origin
  assert.equal(mergeEndpointBaseUrl('{{baseUrl}}', 'users/42'), '{{baseUrl}}/users/42');
  assert.equal(mergeEndpointBaseUrl('{{baseUrl}}', '/users/42'), '{{baseUrl}}/users/42');
  assert.equal(
    mergeEndpointBaseUrl('{{baseUrl}}', 'https://staging.example.com/v2/orders'),
    'https://staging.example.com/v2/orders',
  );
  assert.equal(
    mergeEndpointBaseUrl('https://api.demo.test', '{{customHost}}/health'),
    '{{customHost}}/health',
  );

  // 5. syncPathParams carries OpenAPI parameter type into KeyValueRow.type
  const synced = syncPathParams('/pets/{petId}/tags/{tagName}', undefined, [
    {
      name: 'petId',
      in: 'path',
      required: true,
      type: 'integer',
      example: '101',
      description: 'Pet numeric ID',
    },
    { name: 'tagName', in: 'path', required: true, type: 'string', defaultValue: 'cute' },
  ]);
  assert.equal(synced.length, 2);
  assert.equal(synced[0]?.type, 'integer');
  assert.equal(synced[0]?.value, '101');
  assert.equal(synced[1]?.type, 'string');
  assert.equal(synced[1]?.value, 'cute');
});

test('Sprint 1 review regressions: actualRequest scrubs literal secrets in JSON, malformed JSON, and headerless KV bodies + fallback schema statusCode', async () => {
  // 1. Valid nested JSON body with literal sensitive keys (not in vault)
  const jsonSnap = buildRedactedActualRequest({
    method: 'POST',
    url: 'https://api.example.test/auth/login',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      username: 'alice',
      password: 'literal_password_123',
      nested: { api_key: 'sk-literal-456', accessToken: 'tok_literal_789', safeField: 'keep-me' },
    }),
  });
  assert.ok(jsonSnap.body);
  assert.ok(!jsonSnap.body.includes('literal_password_123'));
  assert.ok(!jsonSnap.body.includes('sk-literal-456'));
  assert.ok(!jsonSnap.body.includes('tok_literal_789'));
  assert.ok(jsonSnap.body.includes('keep-me'));
  assert.ok(jsonSnap.body.includes('***REDACTED***'));

  // 2. Malformed/truncated JSON body with literal secret
  const malformedSnap = buildRedactedActualRequest({
    method: 'POST',
    url: 'https://api.example.test/auth/raw',
    headers: { 'Content-Type': 'application/json' },
    body: '{"user":"bob","password":"raw_malformed_secret","token":"unclosed_secret_tail',
  });
  assert.ok(malformedSnap.body);
  assert.ok(!malformedSnap.body.includes('raw_malformed_secret'));
  assert.ok(!malformedSnap.body.includes('unclosed_secret_tail'));
  assert.ok(malformedSnap.body.includes('***REDACTED***'));

  // 3. Headerless form/KV body with literal secret
  const kvSnap = buildRedactedActualRequest({
    method: 'POST',
    url: 'https://api.example.test/auth/form',
    headers: {},
    body: 'grant_type=client_credentials&client_secret=super_secret_kv_999&scope=read',
  });
  assert.ok(kvSnap.body);
  assert.ok(!kvSnap.body.includes('super_secret_kv_999'));
  assert.ok(kvSnap.body.includes('scope=read'));
  assert.ok(kvSnap.body.includes('client_secret=***REDACTED***'));

  // 4. Fallback responseSchema does not mislabel with an unfound expectedResponseStatus
  const ep = createEmptyEndpoint({
    name: 'Fallback Status',
    method: 'GET',
    url: 'https://api.example.test/items/1',
    responseSchema: { type: 'object', required: ['id'], properties: { id: { type: 'integer' } } },
    expectedResponseStatus: '201',
    docMeta: { responses: [] },
  });
  const noopSecrets = {
    async getEnvSecret() {
      return null;
    },
    async setEnvSecret() {},
  };
  const res = await executeHttpRequest({
    endpoint: ep,
    environment: null,
    secrets: noopSecrets,
    fetchImpl: async () =>
      new Response(JSON.stringify({ id: 1 }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
  });
  assert.equal(res.response.schemaValidation?.checked, true);
  assert.equal(res.response.schemaValidation?.valid, true);
  assert.equal(res.response.schemaValidation?.statusCode, undefined);
});

test('Sprint 2 (P2-02): Cookie Jar domain/path/Secure/expiry matching, Set-Cookie ingestion & redaction', async () => {
  assert.equal(domainMatchesCookie('example.com', 'api.example.com', false), true);
  assert.equal(domainMatchesCookie('example.com', 'notexample.com', false), false);
  assert.equal(domainMatchesCookie('example.com', 'api.example.com', true), false);
  assert.equal(domainMatchesCookie('127.0.0.1', '127.0.0.1', false), true);
  assert.equal(pathMatchesCookie('/api', '/api/v1/users'), true);
  assert.equal(pathMatchesCookie('/api', '/apiv2/users'), false);

  const now = Date.parse('2026-06-01T00:00:00Z');
  const parsed = parseSetCookiesForUrl(
    [
      'sid=secret-session-xyz; Domain=example.com; Path=/api; HttpOnly; Secure; Expires=Wed, 21 Oct 2035 07:28:00 GMT',
      'evil=hijack; Domain=other.com; Path=/',
      'temp=old; Path=/; Max-Age=0',
    ],
    'https://api.example.com/api/login',
    now,
  );
  assert.equal(parsed.length, 2, 'cross-domain cookie must be rejected');
  assert.equal(parsed[0]!.entry.name, 'sid');
  assert.equal(parsed[0]!.entry.secure, true);
  assert.equal(parsed[0]!.deleted, false);
  assert.equal(parsed[1]!.entry.name, 'temp');
  assert.equal(parsed[1]!.deleted, true);

  const jar = applySetCookiesToJar([], parsed, now);
  assert.equal(jar.length, 1);
  assert.equal(matchCookiesForUrl(jar, 'https://api.example.com/api/me', now).length, 1);
  assert.equal(matchCookiesForUrl(jar, 'http://api.example.com/api/me', now).length, 0);
  assert.equal(matchCookiesForUrl(jar, 'https://api.example.com/other', now).length, 0);

  const seenCookies: string[] = [];
  const mockFetch: typeof fetch = async (input, init) => {
    const url = String(input);
    const hdrs = (init?.headers ?? {}) as Record<string, string>;
    seenCookies.push(hdrs.Cookie ?? hdrs.cookie ?? '');
    if (url.endsWith('/login')) {
      return new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: {
          'content-type': 'application/json',
          'set-cookie': 'session_tok=super-secret-cookie-999; Path=/; HttpOnly',
        },
      });
    }
    return new Response(JSON.stringify({ user: 'alice' }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  };
  const noopSecrets = {
    async getEnvSecret() {
      return null;
    },
    async setEnvSecret() {},
  };

  const loginRes = await executeHttpRequest({
    endpoint: createEmptyEndpoint({ name: 'Login', method: 'POST', url: 'https://app.test/login' }),
    environment: null,
    secrets: noopSecrets,
    cookieJar: [],
    fetchImpl: mockFetch,
  });
  assert.equal(loginRes.updatedCookieJar?.length, 1);
  assert.equal(loginRes.updatedCookieJar?.[0]?.name, 'session_tok');

  const profileRes = await executeHttpRequest({
    endpoint: createEmptyEndpoint({
      name: 'Profile',
      method: 'GET',
      url: 'https://app.test/me',
      cookies: [{ id: 'c1', key: 'theme', value: 'dark-secret-val', enabled: true }],
    }),
    environment: null,
    secrets: noopSecrets,
    cookieJar: loginRes.updatedCookieJar,
    fetchImpl: mockFetch,
  });
  assert.match(seenCookies[1] ?? '', /session_tok=super-secret-cookie-999/);
  assert.match(seenCookies[1] ?? '', /theme=dark-secret-val/);
  const serializedActual = JSON.stringify(profileRes.response.actualRequest);
  assert.doesNotMatch(serializedActual, /super-secret-cookie-999/);
  assert.doesNotMatch(serializedActual, /dark-secret-val/);
  assert.doesNotMatch(profileRes.response.redactedCurl ?? '', /super-secret-cookie-999/);
  assert.equal(
    profileRes.response.actualRequest?.cookies.every((c) => c.value === '***REDACTED***'),
    true,
  );
});

test('Sprint 2 (P2-03): Pre-Request pipeline (setVar, wait, runEndpoint) enforces cycle guard & secret scrubbing', async () => {
  const vault = new Map<string, string>();
  const env: ApiEnvironment = {
    id: 'env-pre',
    name: 'PreEnv',
    baseUrl: 'https://pre.test',
    variables: [],
    updatedAt: new Date().toISOString(),
  };
  const secrets = {
    async getEnvSecret(envId: string, key: string) {
      return vault.get(`${envId}:${key}`) ?? null;
    },
    async setEnvSecret(envId: string, key: string, val: string) {
      vault.set(`${envId}:${key}`, val);
    },
  };

  const loginEp = createEmptyEndpoint({
    id: 'ep-login',
    name: 'Auth Login',
    method: 'POST',
    url: 'https://pre.test/auth/login',
    preProcessors: [{ id: 'nested', enabled: true, type: 'runEndpoint', endpointId: 'ep-main' }],
    extractions: [
      {
        id: 'ext-1',
        enabled: true,
        source: 'jsonpath',
        expression: '$.token',
        targetVar: 'authToken',
        secret: true,
      },
    ],
  });

  const mainEp = createEmptyEndpoint({
    id: 'ep-main',
    name: 'Fetch Data',
    method: 'GET',
    url: 'https://pre.test/data?trace={{traceId}}',
    auth: { type: 'bearer', token: '{{authToken}}' },
    preProcessors: [
      {
        id: 'p1',
        enabled: true,
        type: 'setVar',
        targetVar: 'traceId',
        value: 'tr-101',
        secret: false,
      },
      {
        id: 'p2',
        enabled: true,
        type: 'setVar',
        targetVar: 'apiKeySecret',
        value: 'sk-pre-secret-777',
        secret: true,
      },
      { id: 'p3', enabled: true, type: 'wait', delayMs: 5 },
      { id: 'p4', enabled: true, type: 'runEndpoint', endpointId: 'ep-login' },
      { id: 'p5', enabled: true, type: 'runEndpoint', endpointId: 'ep-main' },
    ],
  });

  let seenAuth = '';
  let seenUrl = '';
  const mockFetch: typeof fetch = async (input, init) => {
    const url = String(input);
    const hdrs = (init?.headers ?? {}) as Record<string, string>;
    if (url.endsWith('/auth/login')) {
      return new Response(JSON.stringify({ token: 'jwt-live-secret-token-888' }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }
    seenAuth = hdrs.Authorization ?? '';
    seenUrl = url;
    return new Response(JSON.stringify({ ok: true }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  };

  const res = await executeHttpRequest({
    endpoint: mainEp,
    environment: env,
    secrets,
    resolveEndpointById: (id) => (id === 'ep-login' ? loginEp : id === 'ep-main' ? mainEp : null),
    fetchImpl: mockFetch,
  });

  assert.equal(seenAuth, 'Bearer jwt-live-secret-token-888');
  assert.match(seenUrl, /trace=tr-101/);
  assert.equal(res.response.preProcessorResults?.length, 5);
  assert.equal(
    res.response.preProcessorResults?.[4]?.ok,
    false,
    'self-referential runEndpoint must fail',
  );
  const logJson = JSON.stringify(res.response.preProcessorResults);
  assert.doesNotMatch(logJson, /sk-pre-secret-777/);
  assert.doesNotMatch(logJson, /jwt-live-secret-token-888/);
  assert.doesNotMatch(JSON.stringify(res.response.actualRequest), /jwt-live-secret-token-888/);
});

test('Sprint 2 (P2-04 & P2-05): Request settings (followRedirects, encodePath, useCookieJar) & inferJsonSchemaFromValue', async () => {
  const seenUrls: string[] = [];
  const mockFetch: typeof fetch = async (input) => {
    const url = String(input);
    seenUrls.push(url);
    if (url.includes('/redirect')) {
      return new Response('', {
        status: 302,
        headers: { location: 'https://settings.test/final' },
      });
    }
    return new Response(JSON.stringify({ ok: true }), {
      status: 200,
      headers: { 'content-type': 'application/json', 'set-cookie': 'ignored=val; Path=/' },
    });
  };
  const noopSecrets = {
    async getEnvSecret() {
      return null;
    },
    async setEnvSecret() {},
  };

  const noRedirRes = await executeHttpRequest({
    endpoint: createEmptyEndpoint({
      name: 'NoRedirect',
      method: 'GET',
      url: 'https://settings.test/redirect',
      settings: { followRedirects: false },
    }),
    environment: null,
    secrets: noopSecrets,
    fetchImpl: mockFetch,
  });
  assert.equal(noRedirRes.response.status, 302);
  assert.equal(noRedirRes.response.headers.location, 'https://settings.test/final');

  const rawPathRes = await executeHttpRequest({
    endpoint: createEmptyEndpoint({
      name: 'RawPath',
      method: 'GET',
      url: 'https://settings.test/files/{filePath}',
      pathParams: [{ id: 'p1', key: 'filePath', value: 'docs/readme.md', enabled: true }],
      settings: { encodePath: false, useCookieJar: false },
    }),
    environment: null,
    secrets: noopSecrets,
    cookieJar: [],
    fetchImpl: mockFetch,
  });
  assert.equal(seenUrls[seenUrls.length - 1], 'https://settings.test/files/docs/readme.md');
  assert.equal(rawPathRes.updatedCookieJar?.length, 0);

  const inferred = inferJsonSchemaFromValue({
    id: '550e8400-e29b-41d4-a716-446655440000',
    email: 'dev@example.com',
    createdAt: '2026-12-19T07:00:00Z',
    count: 42,
    score: 9.5,
    active: true,
    tags: ['api', 'studio'],
  });
  assert.equal(inferred.type, 'object');
  const props = inferred.properties as Record<string, Record<string, unknown>>;
  assert.equal(props.id?.format, 'uuid');
  assert.equal(props.email?.format, 'email');
  assert.equal(props.createdAt?.format, 'date-time');
  assert.equal(props.count?.type, 'integer');
  assert.equal(props.score?.type, 'number');
  assert.equal(props.active?.type, 'boolean');
  assert.equal((props.tags?.items as Record<string, unknown>)?.type, 'string');
});

test('Sprint 2 Review Hardening: setVar secret downgrade prevention, encodePath injection/traversal, __proto__ safety, redirect cookies, blocked pre-op preservation & jar sanitization', async () => {
  // 1. Pre-request setVar cannot downgrade a referenced secret or sensitive var name into non-secret storage
  const vaultSecrets = new Map<string, string>([['env-sec:apiToken', 'sk-super-secret-9999']]);
  const nonSecretWrites: Array<{ key: string; value: string }> = [];
  const secEnv: ApiEnvironment = {
    id: 'env-sec',
    name: 'Prod',
    baseUrl: 'https://sec.test',
    variables: [{ id: 'v1', key: 'apiToken', value: '', enabled: true, secret: true }],
    updatedAt: '2026-12-19T00:00:00.000Z',
  };
  const secretResolver = {
    async getEnvSecret(envId: string, key: string) {
      return vaultSecrets.get(`${envId}:${key}`) ?? null;
    },
    async setEnvSecret(envId: string, key: string, value: string) {
      vaultSecrets.set(`${envId}:${key}`, value);
    },
  };
  const noopFetch: typeof fetch = async () =>
    new Response(JSON.stringify({ ok: true }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });

  const downgradeRes = await executeHttpRequest({
    endpoint: createEmptyEndpoint({
      name: 'SecretGuard',
      method: 'GET',
      url: 'https://sec.test/check',
      preProcessors: [
        {
          id: 's1',
          enabled: true,
          type: 'setVar',
          targetVar: 'copiedVal',
          value: 'prefix-{{apiToken}}',
          secret: false,
        },
        {
          id: 's2',
          enabled: true,
          type: 'setVar',
          targetVar: 'authToken',
          value: 'tok-inline-1234',
          secret: false,
        },
      ],
    }),
    environment: secEnv,
    secrets: secretResolver,
    fetchImpl: noopFetch,
    onNonSecretExtracted: (_envId, key, value) => {
      nonSecretWrites.push({ key, value });
    },
  });
  assert.equal(
    nonSecretWrites.length,
    0,
    'secret-derived or sensitive-named setVar must never write to non-secret store',
  );
  assert.equal(downgradeRes.extractedNonSecrets.length, 0);
  assert.ok(downgradeRes.extractedSecrets.includes('copiedVal'));
  assert.ok(downgradeRes.extractedSecrets.includes('authToken'));
  assert.equal(vaultSecrets.get('env-sec:copiedVal'), 'prefix-sk-super-secret-9999');
  assert.doesNotMatch(
    JSON.stringify(downgradeRes.response.preProcessorResults),
    /sk-super-secret-9999|tok-inline-1234/,
  );

  // 2. encodePath: false still escapes ?, #, CR/LF, backslash, and .. traversal segments
  const injectedUrl = applyPathParamsToUrl(
    'https://files.test/v1/{filePath}/info',
    [{ id: 'p1', key: 'filePath', value: '../../etc/passwd?admin=1#frag', enabled: true }],
    (v) => v,
    false,
  );
  assert.equal(injectedUrl, 'https://files.test/v1/etc/passwd%3Fadmin=1%23frag/info');
  const parsedInjected = new URL(injectedUrl);
  assert.equal(parsedInjected.search, '', 'encodePath: false must not allow query injection');
  assert.equal(parsedInjected.hash, '', 'encodePath: false must not allow fragment injection');
  assert.ok(
    parsedInjected.pathname.startsWith('/v1/'),
    'encodePath: false must prevent .. path traversal',
  );

  // 3. inferJsonSchemaFromValue __proto__ safety
  const protoPayload = JSON.parse('{"__proto__":{"polluted":true},"id":123}');
  const protoSchema = inferJsonSchemaFromValue(protoPayload);
  const protoProps = protoSchema.properties as Record<string, unknown>;
  assert.equal(
    Object.getPrototypeOf(protoProps),
    Object.prototype,
    'properties prototype must not be mutated',
  );
  assert.equal(Object.prototype.hasOwnProperty.call(protoProps, '__proto__'), true);
  assert.equal((protoProps as Record<string, Record<string, unknown>>).id?.type, 'integer');

  // 4. Same-origin 3xx redirect preserves manual + endpoint cookies; cross-origin strips them
  const seenCookieHeaders: Array<{ url: string; cookie: string | null }> = [];
  const redirectFetch: typeof fetch = async (input, init) => {
    const url = String(input);
    const hdrs = new Headers(init?.headers);
    seenCookieHeaders.push({ url, cookie: hdrs.get('cookie') });
    if (url === 'https://origin-a.test/start') {
      return new Response('', {
        status: 302,
        headers: {
          location: 'https://origin-a.test/hop2',
          'set-cookie': 'jar_sid=from_hop1; Path=/',
        },
      });
    }
    if (url === 'https://origin-a.test/hop2') {
      return new Response('', {
        status: 302,
        headers: { location: 'https://origin-b.test/final' },
      });
    }
    return new Response(JSON.stringify({ done: true }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  };
  await executeHttpRequest({
    endpoint: createEmptyEndpoint({
      name: 'RedirectCookies',
      method: 'GET',
      url: 'https://origin-a.test/start',
      headers: [{ id: 'h1', key: 'Cookie', value: 'manual_ck=man1', enabled: true }],
      cookies: [{ id: 'c1', key: 'ep_ck', value: 'ep1', enabled: true }],
      settings: { followRedirects: true, useCookieJar: true },
    }),
    environment: null,
    secrets: {
      async getEnvSecret() {
        return null;
      },
      async setEnvSecret() {},
    },
    cookieJar: [
      {
        id: 'origin-b.test|/|_b',
        domain: 'origin-b.test',
        path: '/',
        name: 'b_only',
        value: 'bval',
        secure: false,
        httpOnly: false,
        enabled: true,
        updatedAt: new Date().toISOString(),
      },
    ],
    blockCloudMetadata: false,
    fetchImpl: redirectFetch,
  });
  const hop2Cookie =
    seenCookieHeaders.find((x) => x.url === 'https://origin-a.test/hop2')?.cookie ?? '';
  assert.ok(hop2Cookie.includes('jar_sid=from_hop1'), 'same-origin hop must include jar cookie');
  assert.ok(
    hop2Cookie.includes('manual_ck=man1'),
    'same-origin hop must preserve manual Cookie header',
  );
  assert.ok(hop2Cookie.includes('ep_ck=ep1'), 'same-origin hop must preserve per-endpoint cookie');

  const finalCookie =
    seenCookieHeaders.find((x) => x.url === 'https://origin-b.test/final')?.cookie ?? '';
  assert.equal(
    finalCookie,
    'b_only=bval',
    'cross-origin hop must strip origin-a manual/endpoint cookies and send only origin-b jar cookies',
  );

  // 5. makeBlockedResult retains preProcessorResults & updatedCookieJar
  const blockedRes = await executeHttpRequest({
    endpoint: createEmptyEndpoint({
      name: 'BlockedAfterPre',
      method: 'GET',
      url: 'http://169.254.169.254/latest/meta-data/',
      preProcessors: [
        {
          id: 'pre1',
          enabled: true,
          type: 'setVar',
          targetVar: 'traceTag',
          value: 'ok-1',
          secret: false,
        },
      ],
    }),
    environment: secEnv,
    secrets: secretResolver,
    blockCloudMetadata: true,
    fetchImpl: noopFetch,
  });
  assert.equal(blockedRes.response.status, null);
  assert.equal(blockedRes.response.preProcessorResults?.length, 1);
  assert.equal(blockedRes.response.preProcessorResults?.[0]?.ok, true);
  assert.ok(Array.isArray(blockedRes.updatedCookieJar));

  // 6. sanitizeCookieJarEntries validates, prunes expired, deduplicates, and caps at 500
  const rawEntries: unknown[] = [
    null,
    'bad',
    { domain: '', name: 'x', value: '1' },
    { domain: 'api.test', name: 'expired', value: 'old', expires: '2000-01-01T00:00:00.000Z' },
  ];
  for (let i = 0; i < 520; i += 1) {
    rawEntries.push({
      domain: 'api.test',
      path: '/',
      name: `ck_${i}`,
      value: `v_${i}`,
      enabled: true,
      updatedAt: new Date(1_700_000_000_000 + i * 1000).toISOString(),
    });
  }
  const sanitized = sanitizeCookieJarEntries(rawEntries);
  assert.equal(sanitized.length, 500, 'sanitizeCookieJarEntries must enforce 500-entry cap');
  assert.equal(
    sanitized.some((c) => c.name === 'expired'),
    false,
    'expired entries must be pruned',
  );
});

test('Sprint 3 (P3-04): Full JSON Schema validation rules (string/number/array/object/format/ReDoS-safe pattern/additionalProperties/anyOf/oneOf)', async () => {
  const schema: Record<string, unknown> = {
    type: 'object',
    required: ['email', 'score', 'tags'],
    additionalProperties: false,
    properties: {
      email: {
        type: 'string',
        format: 'email',
        minLength: 5,
        maxLength: 50,
        pattern: '^[a-z0-9._%+-]+@example\\.com$',
      },
      id: { type: 'string', format: 'uuid', nullable: true },
      ip: { type: 'string', format: 'ipv4' },
      score: { type: 'number', minimum: 0, maximum: 100, multipleOf: 0.5 },
      age: { type: 'integer', exclusiveMinimum: 0, exclusiveMaximum: 150 },
      tags: {
        type: 'array',
        minItems: 1,
        maxItems: 3,
        uniqueItems: true,
        items: { type: 'string' },
      },
      status: {
        oneOf: [
          { type: 'string', enum: ['ok'] },
          { type: 'integer', minimum: 200 },
        ],
      },
    },
  };

  const validRes = validateResponseAgainstSchema(
    {
      email: 'dev@example.com',
      id: null,
      ip: '192.168.1.10',
      score: 95.5,
      age: 28,
      tags: ['api', 'v3'],
      status: 'ok',
    },
    schema,
  );
  assert.equal(validRes.valid, true, `Expected valid, got: ${JSON.stringify(validRes.violations)}`);

  const invalidRes = validateResponseAgainstSchema(
    {
      email: 'bad@other.org',
      ip: '999.1.1.1',
      score: 100.3,
      age: 0,
      tags: ['dup', 'dup'],
      status: 100,
      extraField: 'unexpected',
    },
    schema,
  );
  assert.equal(invalidRes.valid, false);
  const kinds = new Set(invalidRes.violations.map((v) => v.kind));
  assert.ok(kinds.has('format-mismatch'), 'must flag invalid ipv4 format');
  assert.ok(
    kinds.has('constraint-mismatch'),
    'must flag pattern/multipleOf/exclusiveMin/uniqueItems',
  );
  assert.ok(kinds.has('additional-property'), 'must flag undeclared additional property');

  // ReDoS catastrophic pattern safety: must complete rapidly without catastrophic backtracking
  const redosStart = Date.now();
  const redosRes = validateResponseAgainstSchema(
    { name: 'a'.repeat(40) + '!' },
    {
      type: 'object',
      properties: { name: { type: 'string', pattern: '^(a+)+$' } },
    },
  );
  assert.ok(Date.now() - redosStart < 200, 'ReDoS pattern must be skipped safely without hanging');
  assert.equal(redosRes.valid, true, 'unsafe nested quantifier pattern is safely skipped');

  // ReDoS bypass hardening: {m,n} inside quantified groups, nested alternations, named backrefs, and sequential unbounded quantifiers
  for (const unsafePat of [
    '^(a{1,})+$',
    '^(a|(b|aa))+$',
    '^(?<g>a)\\k<g>$',
    '^\\w+\\w+\\w+\\w+\\w+!$',
  ]) {
    const startMs = Date.now();
    const r = validateResponseAgainstSchema(
      { s: 'a'.repeat(35) + '!' },
      { type: 'object', properties: { s: { type: 'string', pattern: unsafePat } } },
    );
    assert.ok(Date.now() - startMs < 200, `Unsafe regex ${unsafePat} must not hang`);
    assert.equal(r.valid, true, `Unsafe regex ${unsafePat} must be safely skipped`);
  }

  // anyOf / oneOf depth propagation with self-referential $ref + nullable: true before oneOf
  const cyclicDoc: Record<string, unknown> = {
    components: {
      schemas: {
        Node: {
          nullable: true,
          oneOf: [
            { type: 'string' },
            { type: 'object', properties: { child: { $ref: '#/components/schemas/Node' } } },
          ],
        },
      },
    },
  };
  const nullOneOfRes = validateResponseAgainstSchema(
    null,
    { $ref: '#/components/schemas/Node' },
    cyclicDoc,
  );
  assert.equal(nullOneOfRes.valid, true, 'nullable: true must pass before oneOf check');
  const deepCyclic = {
    child: { child: { child: { child: { child: { child: { child: 'leaf' } } } } } },
  };
  const cyclicRes = validateResponseAgainstSchema(
    deepCyclic,
    { $ref: '#/components/schemas/Node' },
    cyclicDoc,
  );
  assert.equal(cyclicRes.checked, true, 'cyclic oneOf/$ref must terminate without stack overflow');

  // Prototype safety in generateExampleFromSchema & allOf merge
  const protoSchemaDoc = JSON.parse(
    '{"allOf":[{"type":"object","properties":{"__proto__":{"type":"string"},"ok":{"type":"boolean"}}}]}',
  );
  const genEx = generateExampleFromSchema(protoSchemaDoc) as Record<string, unknown>;
  assert.equal(
    Object.getPrototypeOf(genEx),
    Object.prototype,
    'generateExampleFromSchema must not mutate prototype',
  );
  assert.equal(genEx.ok, true);

  // strictAdditionalProperties toggle via executeHttpRequest
  const mockFetch: typeof fetch = async () =>
    new Response(JSON.stringify({ id: 1, undeclared: true }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  const strictRes = await executeHttpRequest({
    endpoint: createEmptyEndpoint({
      name: 'StrictProps',
      method: 'GET',
      url: 'https://strict.test/item',
      responseSchema: {
        type: 'object',
        properties: { id: { type: 'integer' } },
      },
      settings: { strictAdditionalProperties: true },
    }),
    environment: null,
    secrets: {
      async getEnvSecret() {
        return null;
      },
      async setEnvSecret() {},
    },
    fetchImpl: mockFetch,
  });
  assert.equal(strictRes.response.schemaValidation?.valid, false);
  assert.equal(strictRes.response.schemaValidation?.violations[0]?.kind, 'additional-property');
});

test('Sprint 3 (P3-02): Multi-case CRUD, deep-clone isolation, materialization & Collection Runner expansion', () => {
  const baseEp = createEmptyEndpoint({
    id: 'ep-orders',
    name: 'Create Order',
    method: 'POST',
    url: 'https://shop.test/v1/orders/{orgId}',
    pathParams: [{ id: 'p1', key: 'orgId', value: 'org-1', enabled: true }],
    params: [{ id: 'q1', key: 'dryRun', value: 'false', enabled: true }],
    body: { mode: 'json', content: '{"item":"book"}' },
    assertions: [{ id: 'a1', enabled: true, type: 'status', expected: '201' }],
  });

  const okCase = createCaseFromEndpoint(baseEp, '正常下单', { id: 'case-ok' });
  const badEpDraft = {
    ...baseEp,
    body: { mode: 'json' as const, content: '{}' },
    assertions: [{ id: 'a2', enabled: true, type: 'status' as const, expected: '400' }],
    expectedResponseStatus: '400',
  };
  const badCase = createCaseFromEndpoint(badEpDraft, '缺少必填参数', { id: 'case-bad' });

  // Deep clone isolation
  okCase.params[0]!.value = 'mutated';
  assert.equal(baseEp.params[0]!.value, 'false', 'mutating case must not mutate base endpoint');

  // Upsert & delete
  let cases = upsertEndpointCase(baseEp.cases, okCase);
  cases = upsertEndpointCase(cases, badCase);
  assert.equal(cases.length, 2);
  const updatedOk = { ...okCase, name: '正常下单 v2' };
  cases = upsertEndpointCase(cases, updatedOk);
  assert.equal(cases.length, 2);
  assert.equal(cases[0]?.name, '正常下单 v2');

  // Materialization preserves base url/method/id while applying case overrides
  const materialized = materializeEndpointForCase({ ...baseEp, cases }, badCase);
  assert.equal(materialized.id, 'ep-orders');
  assert.equal(materialized.body.content, '{}');
  assert.equal(materialized.expectedResponseStatus, '400');

  // Collection runner expansion
  const plainEp = createEmptyEndpoint({
    id: 'ep-health',
    name: 'Health',
    method: 'GET',
    url: 'https://shop.test/health',
  });
  const targets = expandRunTargetsWithCases([{ ...baseEp, cases }, plainEp], true);
  assert.equal(targets.length, 3, '2 cases + 1 plain endpoint = 3 run targets');
  assert.equal(targets[0]?.caseId, 'case-ok');
  assert.equal(targets[1]?.caseId, 'case-bad');
  assert.equal(targets[2]?.caseId, undefined);

  // Delete case
  const afterDel = deleteEndpointCase(cases, 'case-ok');
  assert.equal(afterDel.length, 1);
  assert.equal(afterDel[0]?.id, 'case-bad');
});

test('Hardening Pass: literal body secret redaction in redactedCurl, history, and form-urlencoded', () => {
  const ep = createEmptyEndpoint({
    id: 'ep-redact-hardening',
    name: 'Auth Login',
    method: 'POST',
    url: 'https://api.example.com/oauth/token',
    body: {
      mode: 'json',
      content: JSON.stringify({
        username: 'alice',
        password: 'literal-secret-password',
        api_key: 'sk-live-999',
      }),
    },
  });
  const curl = buildRedactedCurl(ep, ep.url, []);
  assert.ok(
    !curl.includes('literal-secret-password'),
    'redactedCurl must scrub literal JSON password',
  );
  assert.ok(!curl.includes('sk-live-999'), 'redactedCurl must scrub literal JSON api_key');

  const hist = buildHistoryEntry(
    ep,
    {
      status: 200,
      statusText: 'OK',
      ok: true,
      durationMs: 12,
      sizeBytes: 2,
      headers: {},
      body: '{}',
      truncated: false,
      contentType: 'application/json',
      resolvedUrl: ep.url,
      redactedCurl: curl,
      assertions: [],
      extractions: [],
      timestamp: new Date().toISOString(),
    },
    [],
  );
  assert.ok(
    !hist.requestSnapshot.body.content.includes('literal-secret-password'),
    'history snapshot must scrub literal JSON password',
  );
  assert.ok(
    !hist.requestSnapshot.body.content.includes('sk-live-999'),
    'history snapshot must scrub literal JSON api_key',
  );

  const formEp = createEmptyEndpoint({
    id: 'ep-form-redact',
    name: 'OAuth Token',
    method: 'POST',
    url: 'https://api.example.com/oauth/token',
    body: {
      mode: 'form-urlencoded',
      content: '',
      formRows: [
        { id: 'r1', key: 'grant_type', value: 'client_credentials', enabled: true },
        { id: 'r2', key: 'client_secret', value: 'cs-top-secret-1234', enabled: true },
        { id: 'r3', key: 'refresh_token', value: 'rt-top-secret-5678', enabled: true },
      ],
    },
  });
  const formCurl = buildRedactedCurl(formEp, formEp.url, []);
  assert.ok(
    !formCurl.includes('cs-top-secret-1234'),
    'form-urlencoded curl must redact client_secret',
  );
  assert.ok(
    !formCurl.includes('rt-top-secret-5678'),
    'form-urlencoded curl must redact refresh_token',
  );

  const actualReq = buildRedactedActualRequest({
    method: 'POST',
    url: formEp.url,
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: 'grant_type=client_credentials&client_secret=cs-top-secret-1234&refresh_token=rt-top-secret-5678',
    secretValues: [],
  });
  assert.ok(
    !(actualReq.body ?? '').includes('cs-top-secret-1234'),
    'actualRequest form body must redact client_secret',
  );
  assert.ok(
    !(actualReq.body ?? '').includes('rt-top-secret-5678'),
    'actualRequest form body must redact refresh_token',
  );
});

test('Hardening Pass: executeHttpRequest fails closed on DNS error and isolates cookies across 2-hop cross-origin redirects', async () => {
  const ep = createEmptyEndpoint({
    id: 'ep-dns-fail',
    name: 'DNS Fail',
    method: 'GET',
    url: 'https://unresolved.example.test/api',
  });
  const dnsFailRes = await executeHttpRequest({
    endpoint: ep,
    environment: null,
    secrets: { getEnvSecret: async () => null, setEnvSecret: async () => {} },
    blockCloudMetadata: true,
    dnsLookup: async () => {
      throw new Error('ENOTFOUND');
    },
    fetchImpl: async () => {
      throw new Error('fetch should not be called when DNS fails closed');
    },
  });
  assert.equal(dnsFailRes.response.ok, false);
  assert.match(dnsFailRes.response.error ?? '', /DNS|Blocked/i);

  // 2-hop cross-origin redirect: origin-a.test -> origin-b.test/step1 -> origin-b.test/step2
  const seenRequests: Array<{ url: string; method: string; headers: Record<string, string> }> = [];
  const redirectEp = createEmptyEndpoint({
    id: 'ep-2hop',
    name: '2-Hop Redirect',
    method: 'POST',
    url: 'https://origin-a.test/start',
    headers: [{ id: 'h1', key: 'Cookie', value: 'manual_a=secret-a', enabled: true }],
    cookies: [{ id: 'c1', key: 'ep_a', value: 'ep-secret-a', enabled: true }],
    body: { mode: 'json', content: '{"hello":"world"}' },
  });
  const redirectRes = await executeHttpRequest({
    endpoint: redirectEp,
    environment: null,
    secrets: { getEnvSecret: async () => null, setEnvSecret: async () => {} },
    blockCloudMetadata: true,
    dnsLookup: async () => [{ address: '93.184.216.34', family: 4 }],
    fetchImpl: async (url, init) => {
      const hdrs = (init?.headers ?? {}) as Record<string, string>;
      seenRequests.push({
        url: String(url),
        method: String(init?.method ?? 'GET'),
        headers: { ...hdrs },
      });
      if (String(url).includes('origin-a.test/start')) {
        return new Response(null, {
          status: 302,
          headers: { Location: 'https://origin-b.test/step1' },
        });
      }
      if (String(url).includes('origin-b.test/step1')) {
        return new Response(null, {
          status: 302,
          headers: { Location: 'https://origin-b.test/step2' },
        });
      }
      return new Response('{"ok":true}', {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    },
  });
  assert.equal(redirectRes.response.status, 200);
  assert.equal(seenRequests.length, 3);
  assert.ok((seenRequests[0]?.headers.Cookie ?? '').includes('ep_a=ep-secret-a'));
  assert.ok(
    !(seenRequests[1]?.headers.Cookie ?? '').includes('ep_a'),
    'hop 1 cross-origin must drop origin-a cookies',
  );
  assert.ok(
    !(seenRequests[2]?.headers.Cookie ?? '').includes('ep_a'),
    'hop 2 on origin-b must NOT re-attach origin-a cookies',
  );
  assert.ok(
    !(seenRequests[2]?.headers.Cookie ?? '').includes('manual_a'),
    'hop 2 on origin-b must NOT re-attach origin-a manual Cookie',
  );
  assert.equal(seenRequests[1]?.method, 'GET', '302 POST->GET downgrade');
  assert.equal(
    seenRequests[1]?.headers['Content-Type'],
    undefined,
    'POST->GET downgrade strips Content-Type',
  );
});

test('Hardening Pass: Cookie Jar rejects single-label Domain=com and clamps overflowing Max-Age', () => {
  const parsed = parseSetCookiesForUrl(
    ['bad_tld=1; Domain=com; Path=/', 'huge_age=ok; Max-Age=9999999999999999; Path=/'],
    'https://api.example.com/v1/items',
  );
  assert.equal(
    parsed.some((p) => p.entry.name === 'bad_tld'),
    false,
    'single-label TLD Domain must be rejected',
  );
  const huge = parsed.find((p) => p.entry.name === 'huge_age');
  assert.ok(huge, 'huge Max-Age should be clamped without throwing RangeError');
  assert.ok(
    typeof huge.entry.expires === 'string' && !Number.isNaN(Date.parse(huge.entry.expires)),
  );
});

test('Hardening Pass: Schema Validator edge cases (additionalProperties without properties, multipleOf, uniqueItems, unbounded {m,}, cyclic oneOf)', () => {
  // additionalProperties: false without properties
  const noPropsRes = validateResponseAgainstSchema(
    { extra: 1 },
    { type: 'object', additionalProperties: false },
  );
  assert.equal(
    noPropsRes.valid,
    false,
    'additionalProperties:false without properties must reject extra keys',
  );

  // multipleOf precision
  assert.equal(
    validateResponseAgainstSchema(5e-10, { type: 'number', multipleOf: 1 }).valid,
    false,
    '5e-10 must not pass multipleOf:1',
  );
  assert.equal(
    validateResponseAgainstSchema(0.3, { type: 'number', multipleOf: 0.1 }).valid,
    true,
    '0.3 must pass multipleOf:0.1',
  );

  // uniqueItems canonical key order & >100 items
  const reorderedRes = validateResponseAgainstSchema(
    [
      { a: 1, b: 2 },
      { b: 2, a: 1 },
    ],
    { type: 'array', uniqueItems: true },
  );
  assert.equal(reorderedRes.valid, false, 'key-reordered equal objects must fail uniqueItems');
  const largeArr = Array.from({ length: 120 }, (_, i) => i);
  largeArr[119] = 42;
  assert.equal(
    validateResponseAgainstSchema(largeArr, { type: 'array', uniqueItems: true }).valid,
    false,
    'duplicate at index 119 must fail uniqueItems',
  );

  // unbounded {m,} ReDoS guard
  const unboundedBraceRes = validateResponseAgainstSchema('aaaaaaaaaaaaaaaaaaaaaaaaaaaa!', {
    type: 'string',
    pattern: '^\\w{1,}\\w{1,}\\w{1,}\\w{1,}!$',
  });
  assert.equal(unboundedBraceRes.valid, true, 'unsafe 4x {1,} pattern should be skipped safely');

  // deeply nested cyclic oneOf hitting depth cap must not fail with spurious matchCount > 1
  const deepDoc = {
    components: {
      schemas: {
        Node: {
          oneOf: [
            { type: 'object', properties: { next: { $ref: '#/components/schemas/Node' } } },
            { type: 'string' },
          ],
        },
      },
    },
  };
  let deepVal: Record<string, unknown> = { next: 'leaf' };
  for (let i = 0; i < 12; i++) deepVal = { next: deepVal };
  const deepRes = validateResponseAgainstSchema(
    deepVal,
    { $ref: '#/components/schemas/Node' },
    deepDoc,
  );
  assert.equal(
    deepRes.valid,
    true,
    'deeply nested cyclic oneOf hitting depth cap must not emit false failure',
  );
});

test('Hardening Pass: client store multi-case tabId invariants and deleteEndpoint tab pruning', async () => {
  const storage = new Map<string, unknown>();
  const baseEp = createEmptyEndpoint({
    id: 'ep-store-1',
    name: 'List Orders',
    method: 'GET',
    url: 'https://shop.test/orders',
  });
  const col = {
    id: 'col-1',
    name: 'Shop',
    folders: [],
    endpoints: [baseEp],
    updatedAt: new Date().toISOString(),
  };
  const fakeSdk = {
    context: {
      projectId: 'proj-1',
      locale: 'en' as const,
      getActiveProjectId: () => 'proj-1',
      getLocale: () => 'en' as const,
      onProjectChange: () => () => undefined,
      onLocaleChange: () => () => undefined,
      onThemeChange: () => () => undefined,
    },
    storage: {
      async get(k: string) {
        return storage.get(k) ?? null;
      },
      async put(k: string, v: unknown) {
        storage.set(k, v);
      },
    },
    worker: {
      async call(method: string, params: Record<string, unknown>) {
        if (method === 'state.sync') {
          return {
            collections: params.collections ?? [col],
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
    ui: { toast() {} },
    capabilities: {},
  };

  const createApiStudioStore = await loadCreateApiStudioStore();
  const { actions, getState } = createApiStudioStore(fakeSdk as never);
  actions.openEndpointTab('col-1', baseEp);
  assert.equal(getState().activeTabId, 'tab-ep-store-1');

  await actions.saveActiveAsCase('Happy Path');
  const afterSave = getState();
  const activeCaseTab = afterSave.tabs.find(
    (t: { tabId: string }) => t.tabId === afterSave.activeTabId,
  );
  assert.ok(activeCaseTab?.activeCaseId, 'tab should now point to saved case');
  assert.equal(
    activeCaseTab.tabId,
    `tab-ep-store-1::case::${activeCaseTab.activeCaseId}`,
    'saveActiveAsCase must update tabId to case key invariant',
  );

  // Opening base endpoint must not produce duplicate React keys
  actions.openEndpointTab('col-1', baseEp);
  const tabIds = getState().tabs.map((t: { tabId: string }) => t.tabId);
  assert.equal(new Set(tabIds).size, tabIds.length, 'all open tabIds must be unique');

  // Exiting active case when base tab already exists deduplicates cleanly
  actions.selectTab(activeCaseTab.tabId);
  actions.exitActiveCase();
  assert.equal(getState().activeTabId, 'tab-ep-store-1');
  assert.equal(
    getState().tabs.filter((t: { tabId: string }) => t.tabId === 'tab-ep-store-1').length,
    1,
  );

  // Deleting endpoint prunes open tabs for that endpoint
  await actions.deleteEndpoint('col-1', 'ep-store-1');
  assert.equal(
    getState().tabs.some((t: { endpoint: { id: string } }) => t.endpoint.id === 'ep-store-1'),
    false,
    'deleteEndpoint must prune all open tabs for the deleted endpoint',
  );
});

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
  const stylesSrc = readFileSync(join(clientDir, 'styles.css'), 'utf8');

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

test('Guardrail Contract: store.ts endpoint auth secrets, case isolation, and concurrent send preservation', async () => {
  const storage = new Map<string, unknown>();
  const savedSecrets = new Map<string, string>();
  const toasts: Array<{ message: string; tone?: string }> = [];
  let failNextSecretSave = false;
  let resolveSend!: (val: unknown) => void;

  const baseEp = createEmptyEndpoint({
    id: 'ep-guard-1',
    name: 'Pay Order',
    method: 'POST',
    url: 'https://shop.test/pay',
    auth: { type: 'bearer', token: 'tok-live-secret-999', hasStoredSecret: false },
    body: { mode: 'json', content: '{"amount":100}' },
  });
  const col = {
    id: 'col-guard',
    name: 'Payments',
    folders: [],
    endpoints: [baseEp],
    updatedAt: new Date().toISOString(),
  };

  const fakeSdk = {
    context: {
      projectId: 'proj-guard',
      locale: 'en' as const,
      getActiveProjectId: () => 'proj-guard',
      getLocale: () => 'en' as const,
      onProjectChange: () => () => undefined,
      onLocaleChange: () => () => undefined,
      onThemeChange: () => () => undefined,
    },
    storage: {
      async get(k: string) {
        return storage.get(k) ?? null;
      },
      async put(k: string, v: unknown) {
        storage.set(k, v);
      },
    },
    worker: {
      async call(method: string, params: Record<string, unknown>) {
        if (method === 'secrets.setEndpointAuth') {
          if (failNextSecretSave) throw new Error('Vault locked');
          savedSecrets.set(String(params.endpointId), String(params.value));
          return { ok: true, hasStoredSecret: true };
        }
        if (method === 'state.sync') {
          return {
            collections: params.collections ?? [col],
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
        if (method === 'http.send') {
          return await new Promise((resolve) => {
            resolveSend = resolve;
          });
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

  const createApiStudioStore = await loadCreateApiStudioStore();
  const { actions, getState } = createApiStudioStore(fakeSdk as never);
  await actions.createNewCollection('Payments');
  const colId = getState().collections[0]!.id;
  actions.openEndpointTab(colId, baseEp);
  await actions.saveActiveEndpoint();
  assert.equal(
    savedSecrets.get('ep-guard-1'),
    'tok-live-secret-999',
    'bearer secret must persist via secrets.setEndpointAuth',
  );

  // Secret write failure must toast and roll back hasStoredSecret: false in persisted storage
  failNextSecretSave = true;
  actions.updateActiveEndpoint((cur: Record<string, unknown>) => ({
    ...cur,
    auth: { type: 'bearer', token: 'tok-fail-secret', hasStoredSecret: false },
  }));
  await actions.saveActiveEndpoint();
  failNextSecretSave = false;
  assert.ok(
    toasts.some((t) => t.tone === 'error' && t.message.includes('secret save failed')),
    'failed secrets.setEndpointAuth must surface error toast',
  );
  const storedState = [...storage.values()][0] as {
    collections: Array<{ endpoints: Array<{ id: string; auth: { hasStoredSecret?: boolean } }> }>;
  };
  const storedEp = storedState.collections[0]?.endpoints.find((e) => e.id === 'ep-guard-1');
  assert.equal(
    storedEp?.auth.hasStoredSecret,
    false,
    'failed secret write must not mark hasStoredSecret: true',
  );

  // Concurrent sendActiveRequest must NOT clobber collection edits made while http.send is in flight
  const sendPromise = actions.sendActiveRequest();
  await actions.createNewEndpointInCollection(colId);
  const countBeforeResolve = getState().collections[0]?.endpoints.length ?? 0;
  assert.ok(countBeforeResolve >= 2);
  resolveSend({
    response: {
      status: 200,
      statusText: 'OK',
      ok: true,
      durationMs: 10,
      sizeBytes: 2,
      headers: {},
      body: '{}',
      resolvedUrl: baseEp.url,
      redactedCurl: 'curl',
      assertions: [],
      extractedVariables: [],
      timestamp: new Date().toISOString(),
    },
    historyEntry: {
      id: 'h1',
      timestamp: new Date().toISOString(),
      method: 'POST',
      url: baseEp.url,
      status: 200,
      durationMs: 10,
      sizeBytes: 2,
      ok: true,
      requestSnapshot: {
        method: 'POST',
        url: baseEp.url,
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
    },
    extractedNonSecrets: [],
    extractedSecrets: [],
    snapshot: {
      collections: [col], // stale snapshot with only 1 endpoint!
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
    },
  });
  await sendPromise;
  assert.equal(
    getState().collections[0]?.endpoints.length,
    countBeforeResolve,
    'stale http.send snapshot must not overwrite concurrent collection edits',
  );
});

test('P4-01: Official Hub templates catalog, 12 MiB cap, cache LRU/TTL, and 1,000+ endpoint stress import', async () => {
  const { API_HUB_TEMPLATES, findHubTemplateById } =
    await import('../examples/plugins/api-studio/src/shared/hub-templates.js');
  const { createOfficialHubSpecCache, fetchRemoteSpecSafely, MAX_OFFICIAL_HUB_SPEC_BYTES } =
    await import('../examples/plugins/api-studio/src/worker/http-executor.js');
  const { validateRequestUrlSafety } =
    await import('../examples/plugins/api-studio/src/shared/ssrf.js');
  const { autoImportSpec } = await import('../examples/plugins/api-studio/src/shared/importers.js');

  // 1. Catalog contract: verified HTTPS officialSpecUrl on core public APIs
  const withOfficial = API_HUB_TEMPLATES.filter((t) => Boolean(t.officialSpecUrl));
  assert.ok(withOfficial.length >= 4, 'Expected at least 4 templates with officialSpecUrl');
  for (const tpl of withOfficial) {
    assert.equal(findHubTemplateById(tpl.id)?.id, tpl.id);
    assert.ok(tpl.officialSpecUrl!.startsWith('https://'), `${tpl.id} must use https://`);
    assert.ok(tpl.officialEndpointEstimate, `${tpl.id} should declare officialEndpointEstimate`);
    const safety = validateRequestUrlSafety(tpl.officialSpecUrl!, { blockCloudMetadata: true });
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
  const mockSdk: any = {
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
      call: async (method: string, payload: any) => {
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
          assert.equal(payload.templateId, 'github-rest');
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
  let resolveSlowFetch: (() => void) | null = null;
  const origCall = mockSdk.worker.call;
  mockSdk.worker.call = async (method: string, payload: any) => {
    if (method === 'hub.importOfficialSpec') {
      await new Promise<void>((r) => {
        resolveSlowFetch = r;
      });
      return origCall(method, payload);
    }
    return origCall(method, payload);
  };
  const persistedBeforeSwitch = persistedCount;
  const slowPromise = store.actions.importHubOfficialSpec('github-rest');
  // Simulate project switch while request is in flight
  await store.actions.hydrateProject('proj-other');
  resolveSlowFetch!();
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
  } = await import('../examples/plugins/api-studio/src/shared/sidebar-virtual.js');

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
      { ...endpoints[1]!, id: 'ep-nested-1', folderId: 'f-child' },
      { ...endpoints[2]!, id: 'ep-cyc-1', folderId: 'f-cyc-a' },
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
    await import('../examples/plugins/api-studio/src/worker/http-executor.js');
  const { buildSidebarFlatRows } =
    await import('../examples/plugins/api-studio/src/shared/sidebar-virtual.js');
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

  const store = createApiStudioStore(mockSdk as never);
  await store.actions.createNewCollection('Alpha API');
  const alphaId = store.getState().activeCollectionId!;
  await store.actions.createNewEndpointInCollection(alphaId, null, { name: 'Alpha Ping' });
  await store.actions.createNewCollection('Beta API');
  const betaId = store.getState().activeCollectionId!;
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
    await import('../examples/plugins/api-studio/src/shared/storage-chunks.js');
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
  const store1 = createApiStudioStore(makeSdk() as never);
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
    storedState.collectionManifest[0]!.chunkCount >= 4,
    'large collection should be split into >= 4 chunks',
  );

  // Rehydrate fresh store instance -> must reassemble chunks AND sync via state.syncChunk
  const store2 = createApiStudioStore(makeSdk() as never);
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
