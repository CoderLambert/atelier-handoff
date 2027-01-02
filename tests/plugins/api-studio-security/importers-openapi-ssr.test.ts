/**
 * @file API Studio cURL/OpenAPI/Swagger/Env/Apifox 导入与 DocView SSR 安全单测。
 * @implementation 从原 api-studio-ssrf-and-security.test.ts 按主题拆分，覆盖 cURL 解析、Apifox 同步、OpenAPI/Swagger 导入、整集导出回环及 DocView/TryItDrawer SSR 渲染。
 * @updated 2027-01-02T06:52:00+00:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { requireDefined } from './helpers.js';
import { resolveSchemaRef } from '../../../examples/plugins/api-studio/src/shared/schema-engine.js';
import { buildSchemaRootDoc } from '../../../examples/plugins/api-studio/src/shared/data-models.js';
import {
  buildCollectionDownloadFilename,
  exportCollectionAsOpenApiJson,
  exportCollectionAsPostmanJson,
} from '../../../examples/plugins/api-studio/src/shared/exporters.js';
import {
  autoImportSpec,
  importOpenApiDocument,
  mergeImportedCollection,
  parseCurlCommand,
  parseEnvironmentImport,
} from '../../../examples/plugins/api-studio/src/shared/importers.js';
import {
  REDACTED_VALUE,
  createEmptyEndpoint,
} from '../../../examples/plugins/api-studio/src/shared/types.js';
import { syncApifoxProject } from '../../../examples/plugins/api-studio/src/worker/apifox-sync.js';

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

  const patchEp = requireDefined(
    col.endpoints.find((e) => e.source?.operationId === 'updateRepo'),
    'patchEp',
  );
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
  const publicEp = requireDefined(
    col.endpoints.find((e) => e.source?.operationId === 'getPublicMeta'),
    'publicEp',
  );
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
  const mergedPatch = requireDefined(
    requireDefined(merged.collections[0]).endpoints.find((e) => e.id === patchEp.id),
    'mergedPatch',
  );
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
  const { createTranslator } =
    await import('../../../examples/plugins/api-studio/src/client/i18n.js');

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

  const ep = requireDefined(col.endpoints[0], 'ep');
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
    Switch: (props: Record<string, unknown>) =>
      React.createElement('input', {
        type: 'checkbox',
        checked: Boolean(props.checked),
        readOnly: true,
      }),
    Checkbox: (props: Record<string, unknown>) =>
      React.createElement('input', {
        type: 'checkbox',
        checked: Boolean(props.checked),
        readOnly: true,
      }),
    Textarea: (props: Record<string, unknown>) =>
      React.createElement('textarea', { value: String(props.value ?? ''), readOnly: true }),
    CodeViewer: stubEl('pre'),
    SchemaViewer: stubEl('div'),
  };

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
  };

  const actions = {
    setViewMode: () => {},
    toggleTryItDrawer: () => {},
    updateActiveEndpoint: () => {},
    sendActiveRequest: async () => {},
  };

  const sdk = {
    ui: { toast: () => {} },
    workbench: { chat: { insertToComposer: async () => ({ ok: true }) } },
  };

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
  const ep = requireDefined(col.endpoints[0], 'ep');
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

test('Step 3.5: OpenAPI version/servers extraction, multi-server URL swap, redacted multi-lang code samples, request cookies, and SSR UI', async () => {
  const {
    buildEndpointCodeSample,
    matchEndpointServerUrl,
    parseRequestCookieHeader,
    replaceEndpointServerUrl,
    serializeRequestCookieHeader,
  } = await import('../../../examples/plugins/api-studio/src/shared/exporters.js');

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
  const servers = requireDefined(col.servers, 'servers');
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
  const { createTranslator } =
    await import('../../../examples/plugins/api-studio/src/client/i18n.js');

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
    Checkbox: stubEl('input'),
    Textarea: stubEl('textarea'),
    CodeViewer: stubEl('pre'),
    SchemaViewer: stubEl('div'),
  };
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
        endpoint: requireDefined(col.endpoints[0], 'endpoint'),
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
