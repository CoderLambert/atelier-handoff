/**
 * @file 验证 API Studio Sprint 5 数据模型（Data Models / OpenAPI components.schemas）全链路功能。
 * @implementation 覆盖 P5-01~P5-06：OpenAPI 3.0/Swagger 2.0 模型无损导入导出、SQLite v1->v2 迁移与重命名 $ref 原子级联、JSONC 注释提取与智能合并、TypeScript/Zod 代码生成（含循环引用）、解除关联、冷启动 Worker MCP tools.listSchemas/getSchema，以及客户端 Store 与 SSR UI 渲染。
 * @updated 2026-12-19T21:46:00-08:00
 */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  buildSchemaRootDoc,
  dereferenceSchemaOnce,
  extractRefSchemaName,
  findSchemaUsages,
  generateTypeScriptFromSchema,
  generateZodFromSchema,
  inferSchemaFromJsonc,
  makeSchemaRef,
  parseJsoncWithComments,
  resolveSchemaDeep,
  rewriteSchemaRefs,
  smartMergeSchemas,
} from '../../examples/plugins/api-studio/src/shared/data-models.js';
import { exportCollectionAsOpenApiJson } from '../../examples/plugins/api-studio/src/shared/exporters.js';
import {
  autoImportSpec,
  mergeImportedCollection,
} from '../../examples/plugins/api-studio/src/shared/importers.js';
import {
  generateExampleFromSchema,
  resolveSchemaRef,
  validateResponseAgainstSchema,
} from '../../examples/plugins/api-studio/src/shared/schema-engine.js';
import {
  createEmptyDataModel,
  createEmptyEndpoint,
  type ApiCollection,
  type ApiDataModel,
} from '../../examples/plugins/api-studio/src/shared/types.js';
import { openApiStudioDb } from '../../examples/plugins/api-studio/src/worker/storage/sqlite-store.js';
import { createApiStudioStore } from '../../examples/plugins/api-studio/src/client/store.js';
import { SchemaEditorView } from '../../examples/plugins/api-studio/src/client/components/SchemaEditorView.js';
import { DocView } from '../../examples/plugins/api-studio/src/client/components/DocView.js';
import { Sidebar } from '../../examples/plugins/api-studio/src/client/components/Sidebar.js';
import { createTranslator } from '../../examples/plugins/api-studio/src/client/i18n.js';
import {
  createExternalPluginWorkerHost,
  createPluginLifecycleService,
} from '#server/modules/plugins/index.js';
import { Store } from '../../server/store.js';

const OPENAPI_3_WITH_MODELS = JSON.stringify({
  openapi: '3.0.3',
  info: { title: 'Shop Models API', version: '1.0.0' },
  servers: [{ url: 'https://shop.example.com' }],
  components: {
    schemas: {
      User: {
        type: 'object',
        description: 'Platform user account',
        'x-apifox-folder': 'Core/Accounts',
        required: ['id', 'email'],
        properties: {
          id: { type: 'integer', example: 1001 },
          email: { type: 'string', format: 'email', description: 'Primary email' },
          role: { type: 'string', enum: ['admin', 'member'] },
        },
      },
      Order: {
        type: 'object',
        'x-apifox-folder': 'Commerce',
        required: ['orderId', 'buyer'],
        properties: {
          orderId: { type: 'string', format: 'uuid' },
          buyer: {
            $ref: '#/components/schemas/User',
            description: 'Buyer account snapshot',
            nullable: true,
          },
          items: {
            type: 'array',
            items: { type: 'string' },
          },
        },
      },
    },
  },
  paths: {
    '/orders/{orderId}': {
      get: {
        summary: 'Get Order',
        parameters: [
          { name: 'orderId', in: 'path', required: true, schema: { type: 'string' } },
          {
            name: 'tags',
            in: 'query',
            schema: { type: 'array', items: { type: 'string' } },
          },
        ],
        responses: {
          '200': {
            description: 'OK',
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
});

function expectImportedCollection(res: ReturnType<typeof autoImportSpec>): ApiCollection {
  if (res.kind === 'curl') throw new Error('Expected collection import');
  return res.collection;
}

function propOf(
  schema: { readonly properties?: unknown } | null | undefined,
  key: string,
): Record<string, unknown> | undefined {
  const props = schema?.properties as Record<string, Record<string, unknown>> | undefined;
  return props?.[key];
}

test('P5-01: OpenAPI 3.0 & Swagger 2.0 lossless components.schemas import, $ref resolution & OpenAPI export round-trip', () => {
  const importedCol = expectImportedCollection(autoImportSpec(OPENAPI_3_WITH_MODELS));
  const schemas = importedCol.schemas ?? [];
  assert.equal(schemas.length, 2);

  const userModel = schemas.find((s) => s.name === 'User');
  const orderModel = schemas.find((s) => s.name === 'Order');
  assert.ok(userModel);
  assert.ok(orderModel);
  assert.equal(userModel.folderPath, 'Core/Accounts');
  assert.equal(orderModel.folderPath, 'Commerce');

  // Endpoint preserves $ref link instead of flattening it away
  const getOrder = importedCol.endpoints[0]!;
  assert.equal(getOrder.responseSchema?.$ref, '#/components/schemas/Order');

  // Parameter display type still resolves cleanly
  const tagsParam = getOrder.docMeta?.parameters?.find((p) => p.name === 'tags');
  assert.equal(tagsParam?.type, 'array<string>');

  // Schema rootDoc enables validator & mock example generation across nested $ref
  const rootDoc = buildSchemaRootDoc(schemas);
  const validPayload = {
    orderId: '550e8400-e29b-41d4-a716-446655440000',
    buyer: { id: 42, email: 'alice@example.com', role: 'admin' },
    items: ['sku-1'],
  };
  const validReport = validateResponseAgainstSchema(
    validPayload,
    getOrder.responseSchema!,
    rootDoc,
  );
  assert.equal(validReport.valid, true, JSON.stringify(validReport.violations));

  const invalidReport = validateResponseAgainstSchema(
    { orderId: '550e8400-e29b-41d4-a716-446655440000', buyer: { id: 'not-int', email: 'bad' } },
    getOrder.responseSchema!,
    rootDoc,
  );
  assert.equal(invalidReport.valid, false);
  assert.ok(invalidReport.violations.some((v) => v.path.includes('buyer')));

  // Example generation follows $ref transitively
  const generated = generateExampleFromSchema(getOrder.responseSchema!, rootDoc) as Record<
    string,
    unknown
  >;
  assert.ok(generated && typeof generated === 'object');
  assert.ok('orderId' in generated);
  assert.ok(
    generated.buyer &&
      typeof generated.buyer === 'object' &&
      'email' in (generated.buyer as Record<string, unknown>),
  );

  // OpenAPI 3.0 export preserves components.schemas & x-apifox-folder
  const exportedJson = exportCollectionAsOpenApiJson(importedCol);
  const exportedObj = JSON.parse(exportedJson) as {
    components?: { schemas?: Record<string, Record<string, unknown>> };
  };
  assert.ok(exportedObj.components?.schemas?.User);
  assert.equal(exportedObj.components?.schemas?.User?.['x-apifox-folder'], 'Core/Accounts');
  assert.ok(exportedObj.components?.schemas?.Order);

  // Swagger 2.0 definitions normalize #/definitions/* -> #/components/schemas/*
  const swagger2 = JSON.stringify({
    swagger: '2.0',
    info: { title: 'Petstore v2', version: '2.0' },
    host: 'pets.example.com',
    schemes: ['https'],
    definitions: {
      Pet: {
        type: 'object',
        required: ['name'],
        properties: { name: { type: 'string' } },
      },
    },
    paths: {
      '/pets': {
        get: {
          summary: 'List Pets',
          responses: {
            '200': {
              description: 'OK',
              schema: { type: 'array', items: { $ref: '#/definitions/Pet' } },
            },
          },
        },
      },
    },
  });
  const swCol = expectImportedCollection(autoImportSpec(swagger2));
  assert.equal(swCol.schemas?.length, 1);
  assert.equal(swCol.schemas?.[0]?.name, 'Pet');
  assert.equal(
    (swCol.endpoints[0]?.responseSchema?.items as { $ref?: string } | undefined)?.$ref,
    '#/components/schemas/Pet',
  );

  // Sibling metadata preservation in resolveSchemaRef
  const resolvedBuyer = resolveSchemaRef(
    { $ref: '#/components/schemas/User', description: 'Buyer override', nullable: true },
    rootDoc,
  );
  assert.ok(resolvedBuyer);
  assert.equal(resolvedBuyer.description, 'Buyer override');
  assert.equal(resolvedBuyer.nullable, true);
  assert.ok(propOf(resolvedBuyer, 'email'));
});

test('P5-01 & P5-02: SQLite v1->v2 migration, FTS5 schema search, atomic rename $ref cascade & usages', () => {
  const dir = mkdtempSync(join(tmpdir(), 'api-studio-schema-db-'));
  const dbPath = join(dir, 'studio.db');
  try {
    // 1. Create a real DB, then downgrade to v1 (drop schemas & schemas_fts, user_version = 1)
    const initDb = openApiStudioDb(dbPath);
    initDb.close();
    const rawDb = new DatabaseSync(dbPath);
    rawDb.exec(
      'DROP TABLE IF EXISTS schemas_fts; DROP TABLE IF EXISTS schemas; PRAGMA user_version = 1;',
    );
    rawDb.close();

    // 2. Re-opening with openApiStudioDb migrates cleanly from v1 -> v2
    const db = openApiStudioDb(dbPath);
    const col: ApiCollection = {
      ...expectImportedCollection(autoImportSpec(OPENAPI_3_WITH_MODELS)),
      id: 'col-shop',
    };
    db.upsertCollection(col);

    // 3. Collection summary & index include schemaCount and lightweight schemas list
    const summaries = db.listCollectionSummaries();
    assert.equal(summaries[0]?.schemaCount, 2);
    const index = db.getCollectionIndex('col-shop');
    assert.equal(index?.schemas?.length, 2);

    // 4. FTS5 search finds schemas by name/description/folder
    const ftsHits = db.searchSchemasFts({ query: 'Accounts' });
    assert.equal(ftsHits.length, 1);
    assert.equal(ftsHits[0]?.name, 'User');

    // 5. getSchemaUsages locates both sibling schema (Order) and endpoint (Get Order)
    const userUsages = db.getSchemaUsages('col-shop', 'User');
    assert.ok(userUsages.some((u) => u.kind === 'schema' && u.name === 'Order'));
    const orderUsages = db.getSchemaUsages('col-shop', 'Order');
    assert.ok(orderUsages.some((u) => u.kind === 'endpoint' && u.name === 'Get Order'));

    // 6. Atomic rename User -> AccountUser cascades $ref inside Order AND updates FTS5
    const userModel = db.getSchemaByName('col-shop', 'User')!;
    const renameResult = db.upsertSchema('col-shop', {
      ...userModel,
      name: 'AccountUser',
      updatedAt: new Date().toISOString(),
    });
    assert.equal(renameResult.renamedFrom, 'User');
    assert.ok(renameResult.rewrittenSchemas >= 1);

    const updatedOrder = db.getSchemaByName('col-shop', 'Order')!;
    assert.equal(propOf(updatedOrder.schema, 'buyer')?.$ref, '#/components/schemas/AccountUser');

    // Also rename Order -> PurchaseOrder to verify endpoint $ref cascade
    const orderRename = db.upsertSchema('col-shop', {
      ...updatedOrder,
      name: 'PurchaseOrder',
      updatedAt: new Date().toISOString(),
    });
    assert.equal(orderRename.renamedFrom, 'Order');
    assert.equal(orderRename.rewrittenEndpoints, 1);

    const fullCol = db.getFullCollection('col-shop')!;
    assert.equal(fullCol.endpoints[0]?.responseSchema?.$ref, '#/components/schemas/PurchaseOrder');

    // 7. Delete schema removes it from table & FTS5
    assert.equal(db.deleteSchema('col-shop', userModel.id), true);
    assert.equal(db.getSchemaByName('col-shop', 'AccountUser'), null);
    assert.equal(db.searchSchemasFts({ query: 'AccountUser' }).length, 0);

    // 8. Delete collection cleans up remaining schemas & FTS5
    assert.equal(db.deleteCollection('col-shop'), true);
    assert.equal(db.listSchemas('col-shop').length, 0);
    assert.equal(db.searchSchemasFts({ query: 'PurchaseOrder' }).length, 0);
    db.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('P5-04 & P5-05: JSONC comment extraction, smartMergeSchemas, TypeScript/Zod codegen (with cycles) & dereferenceSchemaOnce', () => {
  // 1. JSONC parsing preserves URLs with // inside strings while capturing inline & leading comments
  const jsonc = `{
    // Unique account identifier
    "id": 1001,
    "email": "dev@example.com", // Primary contact email
    /* Public profile homepage */
    "homepage": "https://example.com/u/1001",
    "createdAt": "2026-12-19T10:00:00Z",
    "nickname": null,
    "tags": ["vip"]
  }`;
  const parsed = parseJsoncWithComments(jsonc);
  assert.equal((parsed.value as Record<string, unknown>).homepage, 'https://example.com/u/1001');
  assert.equal(parsed.fieldComments.get('id'), 'Unique account identifier');
  assert.equal(parsed.fieldComments.get('email'), 'Primary contact email');
  assert.equal(parsed.fieldComments.get('homepage'), 'Public profile homepage');

  const inferred = inferSchemaFromJsonc(jsonc);
  assert.equal(propOf(inferred, 'id')?.type, 'integer');
  assert.equal(propOf(inferred, 'id')?.description, 'Unique account identifier');
  assert.equal(propOf(inferred, 'email')?.format, 'email');
  assert.equal(propOf(inferred, 'homepage')?.format, 'uri');
  assert.equal(propOf(inferred, 'createdAt')?.format, 'date-time');
  assert.equal(propOf(inferred, 'nickname')?.nullable, true);

  // 2. smartMergeSchemas preserves existing description, enum, and bounds while adding new fields
  const existing = {
    type: 'object',
    properties: {
      id: { type: 'integer', description: 'Curated ID description', minimum: 1 },
      status: { type: 'string', enum: ['active', 'paused'] },
    },
    required: ['id'],
  };
  const merged = smartMergeSchemas(existing, {
    type: 'object',
    properties: {
      id: { type: 'integer' },
      status: { type: 'string' },
      email: { type: 'string', format: 'email' },
    },
    required: ['id', 'email'],
  });
  assert.equal(propOf(merged, 'id')?.description, 'Curated ID description');
  assert.equal(propOf(merged, 'id')?.minimum, 1);
  assert.deepEqual(propOf(merged, 'status')?.enum, ['active', 'paused']);
  assert.equal(propOf(merged, 'email')?.format, 'email');

  // 3. RFC 6901 escaping for model names with / and ~
  const weirdRef = makeSchemaRef('v1/User~Admin');
  assert.equal(weirdRef, '#/components/schemas/v1~1User~0Admin');
  assert.equal(extractRefSchemaName(weirdRef), 'v1/User~Admin');

  // 4. Transitive + cyclic TypeScript & Zod codegen
  const schemaMap: Record<string, any> = {
    Profile: {
      type: 'object',
      required: ['bio'],
      properties: {
        bio: { type: 'string' },
      },
    },
    Node: {
      type: 'object',
      required: ['id'],
      properties: {
        id: { type: 'string' },
        profile: { $ref: '#/components/schemas/Profile' },
        next: { $ref: '#/components/schemas/Node', nullable: true },
      },
    },
  };
  const rootDoc = buildSchemaRootDoc(schemaMap);
  const tsCode = generateTypeScriptFromSchema('Node', schemaMap.Node, rootDoc);
  assert.ok(tsCode.includes('export interface Profile'));
  assert.ok(tsCode.includes('export interface Node'));
  assert.ok(tsCode.includes('next?: Node | null;'));

  const zodCode = generateZodFromSchema('Node', schemaMap.Node, rootDoc);
  assert.ok(zodCode.includes("import { z } from 'zod';"));
  assert.ok(zodCode.includes('export const ProfileSchema'));
  assert.ok(zodCode.includes('export const NodeSchema'));
  assert.ok(zodCode.includes('z.lazy(() => NodeSchema)'));
  const allOfZod = generateZodFromSchema(
    'Combined',
    {
      allOf: [
        { $ref: '#/components/schemas/Profile' },
        { type: 'object', properties: { extra: { type: 'boolean' } } },
      ],
    },
    rootDoc,
  );
  assert.ok(allOfZod.includes('ProfileSchema.and('));

  // 5. dereferenceSchemaOnce unlinks top-level $ref while keeping sibling description
  const unlinked = dereferenceSchemaOnce(
    { $ref: '#/components/schemas/Profile', description: 'Inline snapshot', nullable: true },
    rootDoc,
  );
  assert.equal(unlinked.$ref, undefined);
  assert.equal(unlinked.description, 'Inline snapshot');
  assert.equal(unlinked.nullable, true);
  assert.ok(propOf(unlinked, 'bio'));

  // 6. resolveSchemaDeep handles cyclic refs without stack overflow
  const deep = resolveSchemaDeep(schemaMap.Node, rootDoc);
  assert.ok(propOf(propOf(deep, 'profile'), 'bio'));

  // 7. rewriteSchemaRefs & findSchemaUsages
  const models: ApiDataModel[] = [
    createEmptyDataModel('col-1', { id: 'm1', name: 'Profile', schema: schemaMap.Profile }),
    createEmptyDataModel('col-1', { id: 'm2', name: 'Node', schema: schemaMap.Node }),
  ];
  const ep = createEmptyEndpoint({
    id: 'ep1',
    name: 'Get Node',
    responseSchema: { $ref: '#/components/schemas/Node' },
  });
  const usages = findSchemaUsages('Node', [ep], models);
  assert.equal(usages.length, 1); // responseSchema in ep1 (self-ref excluded)
  const rewritten = rewriteSchemaRefs(ep.responseSchema!, 'Node', 'TreeNode');
  assert.equal(rewritten.changed, true);
  assert.equal(rewritten.value.$ref, '#/components/schemas/TreeNode');
});

test('P5-06: Cold-start Worker MCP tools.listSchemas & tools.getSchema (resolveRefs, typescript, zod)', async () => {
  const root = mkdtempSync(join(tmpdir(), 'api-studio-mcp-schemas-'));
  const store = new Store(root);
  const pluginDir = resolve('examples/plugins/api-studio');
  let workerHost: ReturnType<typeof createExternalPluginWorkerHost> | null = null;
  let pluginId = '';
  try {
    const lifecycle = createPluginLifecycleService({
      repo: store.plugins,
      transaction: (work) => store.transaction(work),
      emitEvent: () => {},
    });
    await lifecycle.updateTrustPolicy({ allowTrustedHostPlugins: true });

    const manifest = JSON.parse(readFileSync(join(pluginDir, 'atelier-plugin.json'), 'utf8'));
    pluginId = manifest.id;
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

    workerHost = createExternalPluginWorkerHost({
      dataDir: root,
      lifecycle,
      gracefulShutdownTimeoutMs: 1_500,
    });

    // Import OpenAPI with components.schemas into Worker SQLite, then terminate Worker
    const imp = (await workerHost.call(
      manifest.id,
      'import.parse',
      { content: OPENAPI_3_WITH_MODELS, origin: 'paste' },
      { projectId: 'proj-schema-mcp' },
    )) as { collectionId: string };
    assert.ok(imp.collectionId);

    await workerHost.terminateAndWait(manifest.id, 1_500);
    assert.equal(workerHost.isRunning(manifest.id), false);

    // Cold-start Worker via MCP tools.listSchemas
    const listed = (await workerHost.call(
      manifest.id,
      'tools.listSchemas',
      { query: 'Order' },
      { projectId: 'proj-schema-mcp' },
    )) as {
      total: number;
      schemas: Array<{ id: string; name: string; folderPath: string; collectionId: string }>;
    };
    assert.equal(listed.total, 1);
    assert.equal(listed.schemas[0]?.name, 'Order');
    assert.equal(listed.schemas[0]?.folderPath, 'Commerce');

    // Cold-start MCP tools.getSchema with resolveRefs + typescript + zod
    const tsRes = (await workerHost.call(
      manifest.id,
      'tools.getSchema',
      { name: 'Order', format: 'typescript' },
      { projectId: 'proj-schema-mcp' },
    )) as {
      schema: { name: string };
      code?: string;
      usages?: Array<{ kind: string; name: string }>;
    };
    assert.equal(tsRes.schema.name, 'Order');
    assert.ok(tsRes.code?.includes('export interface Order'));
    assert.ok(tsRes.code?.includes('export interface User'));
    assert.ok(tsRes.usages?.some((u) => u.kind === 'endpoint' && u.name === 'Get Order'));

    const zodRes = (await workerHost.call(
      manifest.id,
      'tools.getSchema',
      { name: 'Order', format: 'zod' },
      { projectId: 'proj-schema-mcp' },
    )) as { code?: string };
    assert.ok(zodRes.code?.includes('export const OrderSchema'));

    const resolvedRes = (await workerHost.call(
      manifest.id,
      'tools.getSchema',
      { name: 'Order', resolveRefs: true, format: 'json-schema' },
      { projectId: 'proj-schema-mcp' },
    )) as { schema: { schema: { properties?: { buyer?: { properties?: { email?: unknown } } } } } };
    assert.ok(resolvedRes.schema.schema.properties?.buyer?.properties?.email);
  } finally {
    if (workerHost && pluginId) {
      await workerHost.terminateAndWait(pluginId, 1_500);
    }
    store.close();
    rmSync(root, { recursive: true, force: true });
  }
});

test('P5-02, P5-03 & P5-05: Client store schema lifecycle & SSR rendering of SchemaEditorView, Sidebar schemas mode & DocView $ref chips', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'api-studio-schema-ui-'));
  const db = openApiStudioDb(join(dir, 'studio.db'));
  try {
    const col: ApiCollection = {
      ...expectImportedCollection(autoImportSpec(OPENAPI_3_WITH_MODELS)),
      id: 'col-ui',
    };
    db.upsertCollection(col);
    db.markMigratedFromKv();

    const mockSdk = {
      pluginId: 'community.api-studio',
      context: { getActiveProjectId: () => 'proj-ui', onProjectChange: () => () => {} },
      storage: {
        get: async () => null,
        put: async () => {},
        delete: async () => ({ deleted: true }),
        list: async () => [],
      },
      worker: {
        call: async (method: string, params: Record<string, unknown> = {}) => {
          if (method === 'workspace.bootstrap') {
            return {
              storageMode: 'sqlite',
              migratedFromKv: true,
              collections: db.listCollectionSummaries(),
              activeCollectionId: 'col-ui',
              activeCollectionIndex: db.getCollectionIndex('col-ui'),
              environments: [],
              activeEnvironmentId: null,
              cookieJar: [],
              apifoxConfig: {
                baseUrl: 'https://api.apifox.com',
                projectId: '',
                locale: 'zh-CN',
                hasToken: false,
              },
              history: [],
              mock: {
                running: false,
                port: null,
                url: null,
                routeCount: 0,
                requestCount: 0,
                recentLogs: [],
              },
            };
          }
          if (method === 'schemas.list')
            return { schemas: db.listSchemas(String(params.collectionId)) };
          if (method === 'schemas.get') {
            return db.getSchema(String(params.schemaId));
          }
          if (method === 'schemas.getMap')
            return { schemas: db.getSchemaMapForCollection(String(params.collectionId)) };
          if (method === 'schemas.upsert') {
            const colId = String(params.collectionId);
            const res = db.upsertSchema(colId, params.schema as ApiDataModel);
            return {
              ok: true,
              ...res,
              index: db.getCollectionIndex(colId),
              schemaMap: db.getSchemaMapForCollection(colId),
            };
          }
          if (method === 'schemas.delete') {
            const colId = String(params.collectionId);
            const ok = db.deleteSchema(colId, String(params.schemaId));
            return {
              ok,
              index: db.getCollectionIndex(colId),
              schemaMap: db.getSchemaMapForCollection(colId),
            };
          }
          if (method === 'collections.delete') {
            db.deleteCollection(String(params.collectionId));
            return { ok: true };
          }
          if (method === 'schemas.usages') {
            return { usages: db.getSchemaUsages(String(params.collectionId), String(params.name)) };
          }
          if (method === 'ws.getState') {
            return { status: 'disconnected', url: '', redactedUrl: '', messages: [] };
          }
          return {};
        },
        onEvent: async () => () => {},
      },
      events: { subscribe: () => () => {} },
      ui: { toast: () => {} },
    };

    const store = createApiStudioStore(mockSdk as never);
    await store.actions.hydrateProject('proj-ui');

    // Switch sidebar to schemas mode & jump to Order model by name
    store.actions.setSidebarMode('schemas');
    assert.equal(store.getState().sidebarMode, 'schemas');
    assert.equal(store.getState().schemasByCollection['col-ui']?.length, 2);

    await store.actions.jumpToSchemaByName('col-ui', 'Order');
    assert.ok(store.getState().activeSchemaTabId);
    const activeSchemaTab = store.getState().schemaTabs[0]!;
    assert.equal(activeSchemaTab.model.name, 'Order');

    // Create, update, save, duplicate, delete schema lifecycle
    const created = await store.actions.createNewSchema('col-ui', 'Address', 'Core');
    assert.ok(created);
    assert.equal(store.getState().schemasByCollection['col-ui']?.length, 3);
    store.actions.updateActiveSchema((m) => ({ ...m, description: 'Shipping address' }));
    await store.actions.saveActiveSchema();
    assert.equal(db.getSchemaByName('col-ui', 'Address')?.description, 'Shipping address');

    await store.actions.duplicateSchema('col-ui', created.id);
    assert.equal(store.getState().schemasByCollection['col-ui']?.length, 4);

    await store.actions.deleteSchema('col-ui', created.id);
    assert.equal(store.getState().schemasByCollection['col-ui']?.length, 3);

    // SSR render SchemaEditorView, Sidebar (schemas mode) & DocView ($ref chip)
    const mockUi = {
      Button: ({ children, ...props }: Record<string, unknown>) =>
        React.createElement(
          'button',
          { type: 'button', className: String(props.className ?? '') },
          children as React.ReactNode,
        ),
      CodeViewer: ({ code }: { code?: string }) => React.createElement('pre', null, code ?? ''),
      SchemaViewer: ({ schema }: { schema?: unknown }) =>
        React.createElement('pre', null, JSON.stringify(schema ?? {})),
      MarkdownRenderer: ({ content }: { content?: string }) =>
        React.createElement('div', null, content ?? ''),
      Badge: ({ children }: { children?: React.ReactNode }) =>
        React.createElement('span', null, children),
      Input: (props: Record<string, unknown>) => React.createElement('input', props),
      Switch: ({ checked }: { checked?: boolean }) =>
        React.createElement('input', { type: 'checkbox', checked, readOnly: true }),
      Checkbox: ({ checked }: { checked?: boolean }) =>
        React.createElement('input', { type: 'checkbox', checked, readOnly: true }),
      Textarea: (props: Record<string, unknown>) => React.createElement('textarea', props),
      Select: ({ value }: { value?: string }) =>
        React.createElement('select', { defaultValue: value }),
    } as never;
    const t = createTranslator('zh');
    const currentState = store.getState();
    const orderModel = db.getSchemaByName('col-ui', 'Order')!;

    const editorHtml = renderToStaticMarkup(
      React.createElement(SchemaEditorView, {
        store: currentState,
        activeSchemaTab: {
          tabId: 'schema:col-ui:order',
          collectionId: 'col-ui',
          model: orderModel,
          dirty: false,
          saving: false,
        },
        actions: store.actions,
        sdk: mockSdk as never,
        ui: mockUi,
        t,
      }),
    );
    assert.ok(editorHtml.includes('as-schema-editor'));
    assert.ok(editorHtml.includes('Order'));
    assert.ok(editorHtml.includes('User'));

    const sidebarHtml = renderToStaticMarkup(
      React.createElement(Sidebar, {
        store: currentState,
        actions: store.actions,
        ui: mockUi,
        t,
      }),
    );
    assert.ok(sidebarHtml.includes('Core/Accounts'), sidebarHtml.slice(0, 1500));
    assert.ok(sidebarHtml.includes('Order'));

    const docHtml = renderToStaticMarkup(
      React.createElement(DocView, {
        store: currentState,
        activeTab: {
          tabId: 'ep:col-ui:0',
          collectionId: 'col-ui',
          endpoint: col.endpoints[0]!,
          subView: 'doc',
          dirty: false,
          sending: false,
          response: null,
        },
        actions: store.actions,
        sdk: mockSdk as never,
        ui: mockUi,
        t,
      }),
    );
    assert.ok(docHtml.includes('as-ref-chip'));
    assert.ok(docHtml.includes('Order'));
  } finally {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test('Sprint 5 review regressions: mergeImportedCollection schemas, saveActiveSchema rename tab cascade, and deleteCollection/project-switch cleanup', async () => {
  // 1. mergeImportedCollection merges incoming schemas, preserves existing IDs & local manual models
  const base = expectImportedCollection(autoImportSpec(OPENAPI_3_WITH_MODELS));
  const manualModel = createEmptyDataModel(base.id, {
    id: 'manual-m1',
    name: 'ManualNote',
    schema: { type: 'object', properties: { note: { type: 'string' } } },
  });
  const existingCol: ApiCollection = { ...base, schemas: [...(base.schemas ?? []), manualModel] };
  const prevUserId = base.schemas!.find((m) => m.name === 'User')!.id;

  const updatedSpec = JSON.parse(OPENAPI_3_WITH_MODELS);
  updatedSpec.components.schemas.User.description = 'Updated user desc';
  updatedSpec.components.schemas.Invoice = {
    type: 'object',
    properties: { total: { type: 'number' } },
  };
  const incomingCol = expectImportedCollection(autoImportSpec(JSON.stringify(updatedSpec)));
  const merged = mergeImportedCollection([existingCol], { ...incomingCol, id: existingCol.id });
  const mergedSchemas = merged.collections[0]!.schemas ?? [];
  assert.equal(
    mergedSchemas.length,
    4,
    'User (updated), Order, Invoice (new), ManualNote (preserved)',
  );
  const mergedUser = mergedSchemas.find((m) => m.name === 'User')!;
  assert.equal(mergedUser.id, prevUserId, 'existing model ID must be preserved on re-import');
  assert.equal(mergedUser.description, 'Updated user desc');
  assert.ok(mergedSchemas.some((m) => m.name === 'Invoice'));
  assert.ok(mergedSchemas.some((m) => m.name === 'ManualNote'));

  // 2. Client store rename cascades into open endpoint tab + deleteCollection clears schemaTabs & caches
  const dir = mkdtempSync(join(tmpdir(), 'api-studio-s5-reg-'));
  const db = openApiStudioDb(join(dir, 'studio.db'));
  try {
    const col: ApiCollection = { ...base, id: 'col-reg' };
    db.upsertCollection(col);
    db.markMigratedFromKv();
    const mockSdk = {
      pluginId: 'community.api-studio',
      context: { getActiveProjectId: () => 'proj-r1', onProjectChange: () => () => {} },
      storage: {
        get: async () => null,
        put: async () => {},
        delete: async () => ({ deleted: true }),
        list: async () => [],
      },
      worker: {
        call: async (method: string, params: Record<string, unknown> = {}) => {
          if (method === 'workspace.bootstrap') {
            return {
              storageMode: 'sqlite',
              migratedFromKv: true,
              collections: db.listCollectionSummaries(),
              activeCollectionId: 'col-reg',
              activeCollectionIndex: db.getCollectionIndex('col-reg'),
              environments: [],
              activeEnvironmentId: null,
              cookieJar: [],
              apifoxConfig: {
                baseUrl: 'https://api.apifox.com',
                projectId: '',
                locale: 'zh-CN',
                hasToken: false,
              },
              history: [],
              mock: {
                running: false,
                port: null,
                url: null,
                routeCount: 0,
                requestCount: 0,
                recentLogs: [],
              },
            };
          }
          if (method === 'endpoints.get') return db.getEndpoint(String(params.endpointId));
          if (method === 'schemas.get') return db.getSchema(String(params.schemaId));
          if (method === 'schemas.getMap')
            return { schemas: db.getSchemaMapForCollection(String(params.collectionId)) };
          if (method === 'schemas.upsert') {
            const colId = String(params.collectionId);
            const res = db.upsertSchema(colId, params.schema as ApiDataModel);
            return {
              ok: true,
              ...res,
              index: db.getCollectionIndex(colId),
              schemaMap: db.getSchemaMapForCollection(colId),
            };
          }
          if (method === 'collections.delete') {
            db.deleteCollection(String(params.collectionId));
            return { ok: true };
          }
          if (method === 'ws.getState')
            return { status: 'disconnected', url: '', redactedUrl: '', messages: [] };
          return {};
        },
        onEvent: async () => () => {},
      },
      events: { subscribe: () => () => {} },
      ui: { toast: () => {} },
    };

    const store = createApiStudioStore(mockSdk as never);
    await store.actions.hydrateProject('proj-r1');

    // Open endpoint tab that references #/components/schemas/Order, then open Order & rename to OrderDTO
    const ep = col.endpoints[0]!;
    store.actions.openEndpointTab('col-reg', ep);
    await store.actions.jumpToSchemaByName('col-reg', 'Order');
    store.actions.updateActiveSchema((m) => ({ ...m, name: 'OrderDTO' }));
    await store.actions.saveActiveSchema();

    const openEpTab = store.getState().tabs.find((t) => t.endpoint.id === ep.id);
    assert.equal(openEpTab?.endpoint.responseSchema?.$ref, '#/components/schemas/OrderDTO');

    // Deleting collection cleans up schemaTabs, activeSchemaTabId, schemasByCollection, schemaMapByCollection
    await store.actions.deleteCollection('col-reg');
    assert.equal(store.getState().schemaTabs.length, 0);
    assert.equal(store.getState().activeSchemaTabId, null);
    assert.equal(store.getState().schemasByCollection['col-reg'], undefined);
    assert.equal(store.getState().schemaMapByCollection['col-reg'], undefined);
  } finally {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test('Round 2 review regressions: JSONC string commas, TS/Zod identifier collision disambiguation & Zod pattern', () => {
  // 1. JSONC trailing comma inside string literal must NOT be stripped, while real trailing commas ARE stripped
  const trickyJsonc = `{
    "msg": "a, }",
    "arr": "[1,]", // inline comment
    "list": [1, 2,],
  }`;
  const parsed = parseJsoncWithComments(trickyJsonc);
  assert.deepEqual(parsed.value, { msg: 'a, }', arr: '[1,]', list: [1, 2] });
  assert.equal(parsed.fieldComments.get('arr'), 'inline comment');

  // 2. Identifier collision (user-profile -> user_profile) produces distinct TS & Zod identifiers
  const collidingMap: Record<string, any> = {
    user_profile: { type: 'object', properties: { slug: { type: 'string', pattern: '^[a-z]+$' } } },
    'user-profile': {
      type: 'object',
      properties: { nested: { $ref: '#/components/schemas/user_profile' } },
    },
  };
  const colRootDoc = buildSchemaRootDoc(collidingMap);
  const tsOut = generateTypeScriptFromSchema(
    'user-profile',
    collidingMap['user-profile'],
    colRootDoc,
  );
  assert.ok(tsOut.includes('export interface UserProfile'));
  assert.ok(tsOut.includes('export interface UserProfile2'));

  const zodOut = generateZodFromSchema('user-profile', collidingMap['user-profile'], colRootDoc);
  assert.ok(zodOut.includes('export const UserProfileSchema'));
  assert.ok(zodOut.includes('export const UserProfile2Schema'));
  assert.ok(zodOut.includes('.regex(new RegExp("^[a-z]+$"))'));
});
