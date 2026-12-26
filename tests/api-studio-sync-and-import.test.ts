/**
 * @file API Studio OpenAPI/Postman/cURL 导入导出、同步、Schema 与文档生成单测。
 * @implementation 从原 api-studio-core.test.ts 按导入导出与同步领域拆分，保持用例全量覆盖。
 * @updated 2026-12-26T01:45:00-08:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { inferJsonSchemaFromValue } from '../examples/plugins/api-studio/src/shared/schema-engine.js';
import { buildSchemaRootDoc } from '../examples/plugins/api-studio/src/shared/data-models.js';
import { buildEndpointCurl } from '../examples/plugins/api-studio/src/shared/exporters.js';
import {
  autoImportSpec,
  importOpenApiDocument,
  importPostmanCollection,
  mergeImportedCollection,
} from '../examples/plugins/api-studio/src/shared/importers.js';
import { shellQuote } from '../examples/plugins/api-studio/src/shared/redaction.js';
import {
  generateExampleFromSchema,
  validateResponseAgainstSchema,
} from '../examples/plugins/api-studio/src/shared/schema-engine.js';
import {
  applyPathParamsToUrl,
  extractPathParamNames,
  mergeEndpointBaseUrl,
  resolveTemplateString,
  splitEndpointBaseUrl,
  syncPathParams,
} from '../examples/plugins/api-studio/src/shared/template.js';
import { createEmptyEndpoint } from '../examples/plugins/api-studio/src/shared/types.js';
import { executeHttpRequest } from '../examples/plugins/api-studio/src/worker/http-executor.js';
import { createLocalMockServer } from '../examples/plugins/api-studio/src/worker/mock-server.js';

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
