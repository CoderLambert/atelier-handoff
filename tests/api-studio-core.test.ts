/**
 * @file 验证 API Studio 核心纯逻辑模块的单元测试覆盖。
 * @implementation 覆盖 cURL/OpenAPI/Swagger/Postman/YAML 导入与幂等合并、{{var}} 模板替换与循环防护、JSONPath 提取与断言、OpenAPI 响应契约校验、敏感信息脱敏、SSRF 云元数据拦截、Apifox 同步器与本地 Mock Server 路由编译。
 * @updated 2026-12-18T12:48:00-08:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  autoImportSpec,
  importOpenApiDocument,
  importPostmanCollection,
  mergeImportedCollection,
  parseCurlCommand,
} from '../examples/plugins/api-studio/src/shared/importers.js';
import {
  evaluateJsonPath,
  runAssertions,
  runExtractions,
} from '../examples/plugins/api-studio/src/shared/jsonpath.js';
import {
  buildAskAiDiagnosticPrompt,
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
  extractTemplateTokens,
  resolveTemplateString,
} from '../examples/plugins/api-studio/src/shared/template.js';
import {
  REDACTED_VALUE,
  createEmptyEndpoint,
} from '../examples/plugins/api-studio/src/shared/types.js';
import { executeHttpRequest } from '../examples/plugins/api-studio/src/worker/http-executor.js';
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

  // Nested $ref violation must be caught without rootDoc
  const validation = validateResponseAgainstSchema({ id: 'o1', user: {} }, ep.responseSchema);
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
