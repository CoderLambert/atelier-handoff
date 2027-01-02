/**
 * @file API Studio 凭据脱敏、Vault 密钥擦除与多格式导出安全单测。
 * @implementation 从原 api-studio-ssrf-and-security.test.ts 按主题拆分，覆盖请求头/URL/Body/Vault 脱敏、actualRequest 擦除以及 Markdown/OpenAPI/TS/cURL/Env/RunReport 导出安全。
 * @updated 2027-01-02T06:52:00+00:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildEndpointAiPrompt,
  buildEnvironmentDownloadFilename,
  buildRunReportDownloadFilename,
  exportCollectionRunAsJson,
  exportCollectionRunAsMarkdown,
  exportEnvironmentAsDotEnv,
  exportEnvironmentAsPostmanJson,
  buildEndpointCurl,
  exportEndpointAsMarkdown,
  exportEndpointAsOpenApiSnippet,
  exportEndpointAsTypeScript,
  parseSetCookieHeaders,
} from '../../../examples/plugins/api-studio/src/shared/exporters.js';
import { importOpenApiDocument } from '../../../examples/plugins/api-studio/src/shared/importers.js';
import {
  buildAskAiDiagnosticPrompt,
  buildRedactedActualRequest,
  buildRedactedCurl,
  redactHeadersRecord,
  redactUrl,
  redactExecutionResponse,
} from '../../../examples/plugins/api-studio/src/shared/redaction.js';
import {
  REDACTED_VALUE,
  createEmptyEndpoint,
} from '../../../examples/plugins/api-studio/src/shared/types.js';
import {
  buildHistoryEntry,
  executeHttpRequest,
} from '../../../examples/plugins/api-studio/src/worker/http-executor.js';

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
  const { createTranslator } =
    await import('../../../examples/plugins/api-studio/src/client/i18n.js');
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
    Checkbox: stubEl('input'),
    Textarea: stubEl('textarea'),
    CodeViewer: stubEl('pre'),
    SchemaViewer: stubEl('div'),
  };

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

test('Step 3.5 security & parity edge cases: fragment redaction, malformed JSON body, curl params/apikey, formRows, and relative "/" server', async () => {
  const { buildEndpointCodeSample, matchEndpointServerUrl, replaceEndpointServerUrl } =
    await import('../../../examples/plugins/api-studio/src/shared/exporters.js');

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
