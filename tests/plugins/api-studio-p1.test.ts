/**
 * @file 覆盖 API Studio Sprint 7 (P1) 三大核心能力（CSV/JSON 数据驱动批量测试、Mock 高级期望规则与 Faker、接口规范漂移高亮与离线 HTML 文档导出）的单元、集成与安全护栏测试。
 * @implementation 包含 RFC-4180 CSV 与 JSON 数据集解析/100 行上限/原型污染防护/敏感列脱敏、真实本地 127.0.0.1 Mock Server 条件匹配与 Faker 展开、规范漂移检测与双向同步、离线 HTML 文档 XSS 转义与敏感凭据脱敏测试。
 * @updated 2026-12-20T00:10:00-08:00
 */
import assert from 'node:assert/strict';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  buildCollectionDownloadFilename,
  exportCollectionAsHtmlDoc,
  exportCollectionRunAsMarkdown,
} from '../../examples/plugins/api-studio/src/shared/exporters.js';
import {
  clampMockDelayMs,
  expandMockFakerTokens,
  matchMockExpectationRule,
  sanitizeMockHeaderPair,
} from '../../examples/plugins/api-studio/src/shared/mock-rules.js';
import {
  detectEndpointSpecDrift,
  revertEndpointToSpec,
  syncEndpointToSpec,
} from '../../examples/plugins/api-studio/src/shared/spec-drift.js';
import {
  MAX_TEST_DATASET_BYTES,
  MAX_TEST_DATASET_ROWS,
  buildDatasetRowLabel,
  extractDatasetRowSecretKeys,
  extractDatasetRowSecretValues,
  mergeEnvWithDatasetRow,
  parseCsvRecords,
  parseTestDataset,
  redactDatasetRow,
} from '../../examples/plugins/api-studio/src/shared/test-data.js';
import {
  REDACTED_VALUE,
  createEmptyEndpoint,
  type ApiCollection,
  type ApiEnvironment,
  type CollectionRunSummary,
  type MockExpectationRule,
} from '../../examples/plugins/api-studio/src/shared/types.js';
import { createLocalMockServer } from '../../examples/plugins/api-studio/src/worker/mock-server.js';
import { executeHttpRequest } from '../../examples/plugins/api-studio/src/worker/http-executor.js';
import { createTranslator } from '../../examples/plugins/api-studio/src/client/i18n.js';
import { MockExpectationsPanel } from '../../examples/plugins/api-studio/src/client/components/MockExpectationsPanel.js';
import { DatasetRunModal } from '../../examples/plugins/api-studio/src/client/components/DatasetRunModal.js';

/* ── P7-01: CSV / JSON Data-Driven Test Datasets ── */

test('P7-01: parseCsvRecords & parseTestDataset handle RFC-4180 quotes, BOM, CRLF, and prototype guards', () => {
  const csv =
    '\uFEFFname,userId,note,__proto__,api_key\r\n"Alice, Jr.",1001,"Says ""hello""",polluted,sk_live_secret_111\r\nBob,1002,plain,ignored,sk_live_secret_222\r\n';
  const records = parseCsvRecords(csv);
  assert.equal(records.length, 3);
  assert.equal(records[1]![0], 'Alice, Jr.');
  assert.equal(records[1]![2], 'Says "hello"');

  const parsed = parseTestDataset(csv);
  assert.equal(parsed.format, 'csv');
  assert.equal(parsed.truncated, false);
  assert.deepEqual(parsed.columns, ['name', 'userId', 'note', 'api_key']);
  assert.equal(parsed.rows.length, 2);
  assert.equal(parsed.rows[0]!['name'], 'Alice, Jr.');
  assert.equal(Object.getPrototypeOf(parsed.rows[0]!), null);
  assert.equal('__proto__' in parsed.rows[0]!, false);

  // Sensitive column redaction & secret extraction
  const redacted = redactDatasetRow(parsed.rows[0]!);
  assert.equal(redacted['api_key'], REDACTED_VALUE);
  assert.equal(redacted['userId'], '1001');
  assert.deepEqual(extractDatasetRowSecretValues(parsed.rows[0]!), ['sk_live_secret_111']);
  assert.equal(buildDatasetRowLabel(parsed.rows[0]!, 0), '#1 Alice, Jr.');
});

test('P7-01: parseTestDataset enforces 100-row cap, 512 KB byte cap, and supports JSON arrays', () => {
  const manyRows = Array.from({ length: 120 }, (_, i) => ({ id: i + 1, name: `case-${i + 1}` }));
  const parsed = parseTestDataset(JSON.stringify(manyRows), 'json');
  assert.equal(parsed.format, 'json');
  assert.equal(parsed.rows.length, MAX_TEST_DATASET_ROWS);
  assert.equal(parsed.truncated, true);
  assert.equal(parsed.rows[0]!['id'], '1');

  const oversized = 'a,b\n' + 'x,y\n'.repeat(Math.ceil(MAX_TEST_DATASET_BYTES / 3));
  assert.throws(() => parseTestDataset(oversized), /512 KB/u);
});

test('P7-01: mergeEnvWithDatasetRow overrides base env without mutating it and scrubs sensitive columns in HTTP execution', async () => {
  const baseEnv: ApiEnvironment = {
    id: 'env-1',
    name: 'Dev',
    baseUrl: 'http://127.0.0.1',
    variables: [
      { id: 'v1', key: 'userId', value: 'default-user', enabled: true, secret: false },
      { id: 'v2', key: 'shared', value: 'keep-me', enabled: true, secret: false },
    ],
    updatedAt: new Date().toISOString(),
  };

  const row = { userId: 'row-99', api_key: 'super_secret_dataset_token_999' };
  const merged = mergeEnvWithDatasetRow(baseEnv, row);
  assert.equal(baseEnv.variables[0]!.value, 'default-user');
  assert.equal(merged.variables.find((v) => v.key === 'userId')?.value, 'row-99');
  assert.equal(merged.variables.find((v) => v.key === 'shared')?.value, 'keep-me');

  // Verify live executeHttpRequest uses dataset vars and scrubs extraSecretValues
  const srv = http.createServer((req, res) => {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ url: req.url, echoedKey: req.headers['x-api-key'] }));
  });
  await new Promise<void>((resolve) => srv.listen(0, '127.0.0.1', resolve));
  const port = (srv.address() as AddressInfo).port;
  try {
    const ep = createEmptyEndpoint({
      id: 'ep-ds',
      name: 'Dataset Test',
      method: 'GET',
      url: `http://127.0.0.1:${port}/users/{{userId}}`,
      headers: [{ id: 'h1', key: 'X-Api-Key', value: '{{api_key}}', enabled: true }],
    });
    const res = await executeHttpRequest({
      endpoint: ep,
      environment: merged,
      secrets: { getEnvSecret: async () => null, setEnvSecret: async () => {} },
      extraSecretValues: extractDatasetRowSecretValues(row),
    });
    assert.equal(res.response.status, 200);
    assert.ok(res.response.resolvedUrl.includes('/users/row-99'));
    // Secret value from dataset column must be scrubbed from history & redactedCurl
    assert.equal(
      (res.response.redactedCurl ?? '').includes('super_secret_dataset_token_999'),
      false,
    );
    assert.equal(
      JSON.stringify(res.historyEntry).includes('super_secret_dataset_token_999'),
      false,
    );
  } finally {
    await new Promise<void>((resolve) => srv.close(() => resolve()));
  }

  // Markdown export includes dataset metadata and rowLabel
  const summary: CollectionRunSummary = {
    runId: 'run-ds-1',
    collectionId: 'col-1',
    collectionName: 'Users',
    datasetName: 'Edge Cases',
    iterationCount: 2,
    startedAt: '2026-12-20T00:00:00Z',
    finishedAt: '2026-12-20T00:00:01Z',
    durationMs: 120,
    total: 1,
    passed: 1,
    failed: 0,
    items: [
      {
        index: 1,
        total: 1,
        endpointId: 'ep-1',
        endpointName: 'Get User',
        iterationIndex: 1,
        rowLabel: '#1 Alice',
        method: 'GET',
        url: 'https://api.example.com/users/1',
        status: 200,
        ok: true,
        passed: true,
        durationMs: 45,
        sizeBytes: 128,
        assertionsPassed: 1,
        assertionsTotal: 1,
        failedAssertions: [],
      },
    ],
  };
  const md = exportCollectionRunAsMarkdown(summary);
  assert.ok(md.includes('Edge Cases (2 rows)'));
  assert.ok(md.includes('[#1 Alice] Get User'));
});

/* ── P7-02: Mock Server Expectations & Faker Dynamic Data ── */

test('P7-02: Faker tokens, condition matching, delay clamping, and CRLF header sanitization', () => {
  assert.equal(clampMockDelayMs(-50), 0);
  assert.equal(clampMockDelayMs(999_999), 5000);
  assert.equal(clampMockDelayMs(250.9), 250);

  const expanded = expandMockFakerTokens(
    '{"id":"{{$uuid}}","ts":{{$timestamp}},"email":"{{$randomEmail}}","city":"{{$randomCity}}"}',
  );
  const parsed = JSON.parse(expanded) as Record<string, unknown>;
  assert.match(String(parsed.id), /^[0-9a-f-]{36}$/iu);
  assert.equal(typeof parsed.ts, 'number');
  assert.ok(String(parsed.email).includes('@'));
  assert.ok(String(parsed.city).length > 0);

  // CRLF injection blocked
  assert.deepEqual(sanitizeMockHeaderPair('X-Custom', 'ok\r\nInjected: evil'), [
    'X-Custom',
    'ok  Injected: evil',
  ]);
  assert.equal(sanitizeMockHeaderPair('Bad Header!', 'val'), null);

  const rules: MockExpectationRule[] = [
    {
      id: 'r1',
      name: 'Disabled Rule',
      enabled: false,
      conditions: [],
      statusCode: 500,
      body: '{}',
    },
    {
      id: 'r2',
      name: 'Admin Body Rule',
      enabled: true,
      conditions: [
        { id: 'c1', location: 'header', key: 'X-Role', operator: 'equals', value: 'admin' },
        { id: 'c2', location: 'body', key: 'user.tier', operator: 'contains', value: 'pro' },
      ],
      statusCode: 202,
      body: '{"ok":true}',
    },
  ];
  const matched = matchMockExpectationRule(rules, {
    query: new URLSearchParams(),
    headers: { 'x-role': 'admin' },
    parsedBody: { user: { tier: 'enterprise-pro' } },
  });
  assert.equal(matched?.id, 'r2');
});

test('P7-02: Live createLocalMockServer serves conditional Mock Expectations with status, delay, headers & Faker, then falls back to Schema', async () => {
  const ep = createEmptyEndpoint({
    id: 'ep-mock-1',
    name: 'Create Order',
    method: 'POST',
    url: '/api/orders',
    responseSchema: {
      type: 'object',
      properties: { fallback: { type: 'boolean', example: true } },
    },
    mockRules: [
      {
        id: 'rule-unauth',
        name: 'Unauth Error',
        enabled: true,
        conditions: [
          { id: 'c1', location: 'query', key: 'force', operator: 'equals', value: '401' },
        ],
        statusCode: 401,
        delayMs: 30,
        headers: [{ id: 'h1', key: 'X-Mock-Trace', value: '{{$uuid}}', enabled: true }],
        body: JSON.stringify({ error: 'unauthorized', email: '{{$randomEmail}}' }),
      },
    ],
  });
  const col: ApiCollection = {
    id: 'col-mock',
    name: 'Mock Col',
    folders: [],
    endpoints: [ep],
    updatedAt: new Date().toISOString(),
  };

  const mock = createLocalMockServer();
  const state = await mock.start([col], 0);
  assert.equal(state.running, true);
  assert.ok(state.baseUrl);
  try {
    // 1. Hit conditional rule
    const t0 = Date.now();
    const res1 = await fetch(`${state.baseUrl}/api/orders?force=401`, { method: 'POST' });
    const elapsed = Date.now() - t0;
    assert.equal(res1.status, 401);
    assert.ok(elapsed >= 20);
    assert.equal(res1.headers.get('x-api-studio-mock-rule'), 'Unauth Error');
    assert.match(res1.headers.get('x-mock-trace') ?? '', /^[0-9a-f-]{36}$/iu);
    const json1 = (await res1.json()) as { error: string; email: string };
    assert.equal(json1.error, 'unauthorized');
    assert.ok(json1.email.includes('@'));

    // 2. Fallback to Schema mock when condition does not match
    const res2 = await fetch(`${state.baseUrl}/api/orders`, { method: 'POST', body: '{}' });
    assert.equal(res2.status, 201);
    const json2 = (await res2.json()) as { fallback?: boolean };
    assert.equal(json2.fallback, true);
  } finally {
    await mock.stop();
  }
});

/* ── P7-03: Spec Drift Highlighting & Offline HTML Single-Page Docs ── */

test('P7-03: detectEndpointSpecDrift, revertEndpointToSpec & syncEndpointToSpec', () => {
  const ep = createEmptyEndpoint({
    id: 'ep-drift',
    name: 'Search Users',
    method: 'GET',
    url: 'https://api.example.com/users',
    params: [{ id: 'p1', key: 'debugExtra', value: '1', enabled: true }],
    headers: [{ id: 'h1', key: 'x-tenant', value: 'acme', enabled: true }],
    docMeta: {
      parameters: [
        { name: 'q', in: 'query', required: true, type: 'string', example: 'alice' },
        { name: 'X-Tenant', in: 'header', required: true, type: 'string' },
      ],
    },
  });

  const drift = detectEndpointSpecDrift(ep);
  assert.equal(drift.hasDrift, true);
  assert.equal(
    drift.items.some(
      (i) => i.location === 'query' && i.name === 'debugExtra' && i.kind === 'added_in_debug',
    ),
    true,
  );
  assert.equal(
    drift.items.some(
      (i) => i.location === 'query' && i.name === 'q' && i.kind === 'missing_from_debug',
    ),
    true,
  );
  // Header matching is case-insensitive so x-tenant matches X-Tenant
  assert.equal(
    drift.items.some((i) => i.location === 'header'),
    false,
  );

  // Revert to spec clears drift and restores required example
  const reverted = revertEndpointToSpec(ep);
  assert.equal(detectEndpointSpecDrift(reverted).hasDrift, false);
  assert.equal(reverted.params.find((p) => p.key === 'q')?.value, 'alice');
  assert.equal(reverted.headers.find((h) => h.key === 'X-Tenant')?.value, 'acme');

  // Sync to spec updates docMeta.parameters and clears drift
  const synced = syncEndpointToSpec(ep);
  assert.equal(detectEndpointSpecDrift(synced).hasDrift, false);
  assert.equal(
    synced.docMeta?.parameters?.some((p) => p.name === 'debugExtra'),
    true,
  );
});

test('P7-03: exportCollectionAsHtmlDoc escapes XSS payloads and redacts secrets', () => {
  const ep = createEmptyEndpoint({
    id: 'ep-html',
    name: '<script>alert("xss")</script> Pay',
    method: 'POST',
    url: 'https://api.example.com/pay?api_key=live_secret_xyz',
    description: 'Uses <img src=x onerror=alert(1)> safely',
    auth: { type: 'bearer', token: 'eyJhbGciOiJIUzI1NiJ9.supersecret' },
    docMeta: {
      parameters: [
        { name: 'amount', in: 'query', required: true, type: 'number', description: '<b>USD</b>' },
      ],
    },
  });
  const col: ApiCollection = {
    id: 'col-html',
    name: 'Payments <Suite>',
    description: 'Offline docs <script>bad()</script>',
    folders: [],
    endpoints: [ep],
    updatedAt: new Date().toISOString(),
  };

  const html = exportCollectionAsHtmlDoc(col, ['extra_vault_secret_123']);
  assert.ok(html.startsWith('<!DOCTYPE html>'));
  assert.equal(html.includes('<script>'), false);
  assert.equal(html.includes('<img src=x'), false);
  assert.ok(html.includes('&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt;'));
  assert.equal(html.includes('live_secret_xyz'), false);
  assert.equal(html.includes('supersecret'), false);
  assert.equal(buildCollectionDownloadFilename('My API', 'html'), 'my-api-api-docs.html');
});

test('P7 UI smoke render: MockExpectationsPanel & DatasetRunModal render cleanly with host UI kit', () => {
  const t = createTranslator('zh');
  const stubUi = {
    Button: ({ children, ...props }: any) => React.createElement('button', props, children),
    Input: (props: any) => React.createElement('input', props),
    Badge: ({ children }: any) => React.createElement('span', null, children),
    Switch: ({ checked }: Record<string, unknown>) =>
      React.createElement('input', { type: 'checkbox', checked: Boolean(checked), readOnly: true }),
    Checkbox: ({ checked }: Record<string, unknown>) =>
      React.createElement('input', { type: 'checkbox', checked: Boolean(checked), readOnly: true }),
    Textarea: (props: Record<string, unknown>) => React.createElement('textarea', props),
    CodeViewer: ({ code }: Record<string, unknown>) =>
      React.createElement('pre', null, String(code ?? '')),
    SchemaViewer: () => React.createElement('div', null, 'schema'),
  } as any;

  const ep = createEmptyEndpoint({
    id: 'ep-ui',
    name: 'Demo',
    mockRules: [
      {
        id: 'r1',
        name: 'Rate Limit 429',
        enabled: true,
        conditions: [{ id: 'c1', location: 'query', key: 'limit', operator: 'exists', value: '' }],
        statusCode: 429,
        delayMs: 100,
        headers: [],
        body: '{"error":"rate_limited"}',
      },
    ],
  });

  const mockHtml = renderToStaticMarkup(
    React.createElement(MockExpectationsPanel, {
      activeTab: {
        tabId: 't1',
        collectionId: 'c1',
        endpoint: ep,
        subView: 'mock',
        dirty: true,
        sending: false,
        response: null,
      },
      actions: { updateActiveEndpoint: () => {}, saveActiveEndpoint: async () => {} } as any,
      ui: stubUi,
      t,
    }),
  );
  assert.ok(mockHtml.includes('Rate Limit 429'));
  assert.ok(mockHtml.includes('as-mock-rule-card'));

  const dsHtml = renderToStaticMarkup(
    React.createElement(DatasetRunModal, {
      target: { collectionId: 'c1', collectionName: 'Orders' },
      actions: { runCollectionStream: async () => {} } as any,
      ui: stubUi,
      t,
      onClose: () => {},
    }),
  );
  assert.ok(dsHtml.includes('Orders'));
  assert.ok(dsHtml.includes('CSV / JSON'));
});

test('P7 Review Regressions: non-ASCII mock rule names, strict header key rejection, HTML doc desc redaction & syncEndpointToSpec secret omission', async () => {
  // 1. Strict header key rejection & non-ASCII value stripping
  assert.equal(sanitizeMockHeaderPair('X-Foo\r\nBar', 'ok'), null);
  assert.deepEqual(sanitizeMockHeaderPair('X-Ascii', 'ok\x00\x1f中文'), ['X-Ascii', 'ok']);

  // 2. Non-ASCII Chinese mock rule name must NOT crash res.writeHead with ERR_INVALID_CHAR
  const ep = createEmptyEndpoint({
    id: 'ep-zh-rule',
    name: '中文规则测试',
    method: 'GET',
    url: '/api/zh-mock',
    mockRules: [
      {
        id: 'rule-zh',
        name: '401 未授权场景',
        enabled: true,
        conditions: [{ id: 'c1', location: 'query', key: 'err', operator: 'equals', value: '1' }],
        statusCode: 401,
        headers: [
          {
            id: 'h1',
            key: 'Access-Control-Allow-Origin',
            value: 'https://evil.example',
            enabled: true,
          },
          { id: 'h2', key: 'X-Safe', value: 'ok', enabled: true },
        ],
        body: '{"ok":false}',
      },
    ],
  });
  const col: ApiCollection = {
    id: 'col-zh',
    name: 'ZH Col',
    folders: [],
    endpoints: [ep],
    updatedAt: new Date().toISOString(),
  };
  const mock = createLocalMockServer();
  const state = await mock.start([col], 0);
  try {
    const res = await fetch(`${state.baseUrl}/api/zh-mock?err=1`);
    assert.equal(res.status, 401);
    assert.equal(res.headers.get('access-control-allow-origin'), '*');
    assert.equal(res.headers.get('x-safe'), 'ok');
    assert.equal(
      decodeURIComponent(res.headers.get('x-api-studio-mock-rule') ?? ''),
      '401 未授权场景',
    );
  } finally {
    await mock.stop();
  }

  // 3. extractDatasetRowSecretKeys/Values preserve custom-named secret:true baseEnv variables
  const customSecretEnv: ApiEnvironment = {
    id: 'env-custom-sec',
    name: 'Prod',
    baseUrl: 'https://api.example.com',
    variables: [{ id: 'v1', key: 'customHeaderVal', value: '', enabled: true, secret: true }],
    updatedAt: new Date().toISOString(),
  };
  assert.deepEqual(
    extractDatasetRowSecretKeys(
      { userId: '1', api_token: 'tok_123456', customHeaderVal: 'secret_custom_99' },
      customSecretEnv,
    ),
    ['api_token', 'customHeaderVal'],
  );
  assert.deepEqual(
    extractDatasetRowSecretValues(
      { userId: '1', customHeaderVal: 'secret_custom_99' },
      customSecretEnv,
    ),
    ['secret_custom_99'],
  );

  // 4. exportCollectionAsHtmlDoc scrubs secrets inside endpoint name, description, and param description
  const epSec = createEmptyEndpoint({
    id: 'ep-sec-html',
    name: 'Endpoint with leaked_secret_token_888',
    description: 'Desc with leaked_secret_token_888',
    method: 'GET',
    url: 'https://api.example.com/v1/items',
    auth: { type: 'bearer', token: 'leaked_secret_token_888' },
    docMeta: {
      parameters: [
        {
          name: 'q',
          in: 'query',
          required: false,
          type: 'string',
          description: 'Pass leaked_secret_token_888 here',
        },
      ],
    },
  });
  const html = exportCollectionAsHtmlDoc(
    {
      id: 'col-sec',
      name: 'Col with extra_secret_999',
      folders: [],
      endpoints: [epSec],
      updatedAt: new Date().toISOString(),
    },
    ['extra_secret_999'],
  );
  assert.equal(html.includes('leaked_secret_token_888'), false);
  assert.equal(html.includes('extra_secret_999'), false);

  // 5. syncEndpointToSpec omits literal sensitive header/query values while preserving {{var}} templates
  const epSync = createEmptyEndpoint({
    id: 'ep-sync-sec',
    name: 'Sync Sec',
    method: 'GET',
    url: 'https://api.example.com/v1/me',
    headers: [
      { id: 'h1', key: 'X-Api-Key', value: 'sk_live_do_not_persist', enabled: true },
      { id: 'h2', key: 'Authorization', value: '{{authToken}}', enabled: true },
    ],
    params: [{ id: 'p1', key: 'api_key', value: 'secret_query_val', enabled: true }],
  });
  const synced = syncEndpointToSpec(epSync);
  const hdrApiKey = synced.docMeta?.parameters?.find(
    (p) => p.in === 'header' && p.name === 'X-Api-Key',
  );
  const hdrAuth = synced.docMeta?.parameters?.find(
    (p) => p.in === 'header' && p.name === 'Authorization',
  );
  const qryApiKey = synced.docMeta?.parameters?.find(
    (p) => p.in === 'query' && p.name === 'api_key',
  );
  assert.equal(hdrApiKey?.example, undefined);
  assert.equal(hdrAuth?.example, '{{authToken}}');
  assert.equal(qryApiKey?.example, undefined);
});
