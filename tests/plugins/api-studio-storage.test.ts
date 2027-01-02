/**
 * @file API Studio 持久化存储、环境变量、历史记录与状态管理单测。
 * @implementation 从原 api-studio-core.test.ts 按存储与状态领域拆分，保持用例全量覆盖。
 * @updated 2026-12-26T01:45:00-08:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { parseSetCookiesForUrl } from '../../examples/plugins/api-studio/src/shared/cookie-jar.js';
import {
  formatGraphqlTypeRef,
  generateGraphqlFieldSnippet,
  generateGraphqlOperation,
  hasGraphqlIntrospectionSchema,
  parseGraphqlIntrospection,
  searchGraphqlSchema,
  unwrapGraphqlTypeRef,
} from '../../examples/plugins/api-studio/src/shared/graphql.js';
import { createEmptyEndpoint } from '../../examples/plugins/api-studio/src/shared/types.js';

const STORE_MODULE_PATH = '../../examples/plugins/api-studio/src/client/store.js';
async function loadCreateApiStudioStore() {
  const mod = await import(STORE_MODULE_PATH);
  return mod.createApiStudioStore;
}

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
