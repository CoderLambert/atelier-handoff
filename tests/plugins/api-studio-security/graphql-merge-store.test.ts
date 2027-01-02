/**
 * @file API Studio GraphQL 协议、集合合并 Diff 与 Store 鉴权隔离单测。
 * @implementation 从原 api-studio-ssrf-and-security.test.ts 按主题拆分，覆盖集合合并 Diff、GraphQL 载荷构建/执行/Schema 自省安全以及 store.ts 鉴权与并发隔离契约。
 * @updated 2027-01-02T06:52:00+00:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  GRAPHQL_INTROSPECTION_QUERY,
  buildGraphqlRequestPayload,
  buildRedactedGraphqlPayload,
  formatGraphqlTypeRef,
  generateGraphqlFieldSnippet,
  generateGraphqlOperation,
  getSchemaType,
  insertGraphqlFieldSnippet,
  parseGraphqlIntrospection,
  redactGraphqlVariablesString,
} from '../../../examples/plugins/api-studio/src/shared/graphql.js';
import {
  buildEndpointCodeSample,
  exportCollectionAsOpenApiJson,
  exportCollectionAsPostmanJson,
} from '../../../examples/plugins/api-studio/src/shared/exporters.js';
import {
  computeCollectionMergeDiff,
  filterIncomingCollectionByKeys,
  getEndpointMergeKey,
  importOpenApiDocument,
  mergeImportedCollection,
} from '../../../examples/plugins/api-studio/src/shared/importers.js';
import { redactUrl } from '../../../examples/plugins/api-studio/src/shared/redaction.js';
import { createEmptyEndpoint } from '../../../examples/plugins/api-studio/src/shared/types.js';
import { executeHttpRequest } from '../../../examples/plugins/api-studio/src/worker/http-executor.js';
import { loadCreateApiStudioStore, requireDefined } from './helpers.js';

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
        ...requireDefined(colV1.endpoints[0]),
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
  const refundEp = requireDefined(
    colV2.endpoints.find((ep) => ep.source?.operationId === 'createRefund'),
    'refundEp',
  );
  const refundKey = getEndpointMergeKey(refundEp);
  const filtered = filterIncomingCollectionByKeys(colV2, [refundKey]);
  assert.equal(filtered.endpoints.length, 1);
  assert.equal(filtered.endpoints[0]?.source?.operationId, 'createRefund');

  const merged = mergeImportedCollection([existingCol], filtered, { preserveUnmatched: true });
  assert.equal(merged.added, 1);
  assert.equal(merged.updated, 0);
  const mergedCol = requireDefined(merged.collections[0], 'mergedCol');
  // Existing createCharge should keep its original v1 name and auth since it wasn't selected
  const untouchedCharge = requireDefined(
    mergedCol.endpoints.find((ep) => ep.source?.operationId === 'createCharge'),
    'untouchedCharge',
  );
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
    requireDefined(diff.items[0]).key,
    requireDefined(diff.items[1]).key,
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
        ...requireDefined(colWithTemplateUrls.endpoints[0]),
        source: { kind: 'openapi' as const, externalId: 'op-synced-keep' },
      },
    ],
  };
  const incomingOne = {
    ...colWithTemplateUrls,
    endpoints: [
      {
        ...requireDefined(colWithTemplateUrls.endpoints[1]),
        source: { kind: 'openapi' as const, externalId: 'op-synced-new' },
      },
    ],
  };
  const selectiveMerged = mergeImportedCollection([existingSynced], incomingOne, {
    preserveUnmatched: true,
  });
  const ids = requireDefined(selectiveMerged.collections[0]).endpoints.map(
    (e) => e.source?.externalId,
  );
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
  assert.equal(requireDefined(postman.item[0]).request.body.mode, 'graphql');
  assert.ok(
    requireDefined(postman.item[0]).request.body.graphql.variables.includes('***REDACTED***'),
  );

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
  assert.deepEqual(JSON.parse(requireDefined(capturedBody, 'capturedBody')), {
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
  const mutField = requireDefined(schema.mutations[0], 'mutField');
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

test('Guardrail Contract: store.ts endpoint auth secrets, case isolation, and concurrent send preservation', async () => {
  const storage = new Map<string, unknown>();
  const savedSecrets = new Map<string, string>();
  const toasts: Array<{ message: string; tone?: string }> = [];
  let failNextSecretSave = false;
  let resolveSend: ((val: unknown) => void) | undefined;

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
  const { actions, getState } = createApiStudioStore(fakeSdk);
  await actions.createNewCollection('Payments');
  const colId = requireDefined(getState().collections[0]).id;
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
  requireDefined(
    resolveSend,
    'resolveSend',
  )({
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
