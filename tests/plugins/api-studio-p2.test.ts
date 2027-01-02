/**
 * @file 覆盖 API Studio Sprint 8 (P2) 三大能力（Java/Rust/PHP 代码生成与 TS SDK 导出、响应体行级 Diff 对比、轻量并发基准压测）的单元、安全与 UI 渲染测试。
 * @implementation 验证多语言代码生成凭据脱敏与引号转义、集合级 TypeScript SDK 类型与方法去重、有界 LCS Diff 性能与截断边界、并发压测参数钳位与分位数计算，以及 LoadTestModal SSR 渲染。
 * @updated 2026-12-20T00:28:00-08:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  buildCollectionDownloadFilename,
  buildEndpointCodeSample,
  exportCollectionAsTsSdk,
} from '../../examples/plugins/api-studio/src/shared/exporters.js';
import {
  MAX_LOAD_TEST_CONCURRENCY,
  MAX_LOAD_TEST_REQUESTS,
  clampLoadTestConfig,
  computeLatencyStats,
  computePercentile,
} from '../../examples/plugins/api-studio/src/shared/load-test.js';
import {
  MAX_DIFF_LINES,
  computeLineDiff,
  formatBodyForDiff,
} from '../../examples/plugins/api-studio/src/shared/response-diff.js';
import {
  createEmptyEndpoint,
  type ApiCollection,
} from '../../examples/plugins/api-studio/src/shared/types.js';
import { createTranslator } from '../../examples/plugins/api-studio/src/client/i18n.js';
import { LoadTestModal } from '../../examples/plugins/api-studio/src/client/components/LoadTestModal.js';
import { executeHttpRequest } from '../../examples/plugins/api-studio/src/worker/http-executor.js';

/* ── P8-01: Java / Rust / PHP Codegen & Collection TypeScript SDK ── */

test('P8-01: buildEndpointCodeSample generates secret-redacted Java, Rust & PHP snippets', () => {
  const ep = createEmptyEndpoint({
    id: 'ep-lang',
    name: 'Create Item',
    method: 'POST',
    url: 'https://api.example.com/v1/items?api_key=secret_q_999',
    auth: { type: 'bearer', token: 'super_secret_bearer_token' },
    headers: [{ id: 'h1', key: 'X-Custom', value: "o'reilly", enabled: true }],
    body: { mode: 'json', content: '{"title":"hello","password":"my_secret_password"}' },
  });

  const javaCode = buildEndpointCodeSample(ep, 'java');
  assert.ok(javaCode.includes('HttpClient.newHttpClient()'));
  assert.ok(javaCode.includes('.method("POST"'));
  assert.equal(javaCode.includes('super_secret_bearer_token'), false);
  assert.equal(javaCode.includes('secret_q_999'), false);
  assert.equal(javaCode.includes('my_secret_password'), false);

  const rustCode = buildEndpointCodeSample(ep, 'rust');
  assert.ok(rustCode.includes('use reqwest::Client;'));
  assert.ok(rustCode.includes('client.post('));
  assert.equal(rustCode.includes('super_secret_bearer_token'), false);

  const phpCode = buildEndpointCodeSample(ep, 'php');
  assert.ok(phpCode.includes('<?php'));
  assert.ok(phpCode.includes("o\\'reilly"));
  assert.equal(phpCode.includes('super_secret_bearer_token'), false);
});

test('P8-01: exportCollectionAsTsSdk emits typed client with deduplicated methods and secret scrubbing', () => {
  const ep1 = createEmptyEndpoint({
    id: 'ep-1',
    name: 'Get User */ injected',
    method: 'GET',
    url: 'https://api.example.com/users/{id}?api_key=leaked_sdk_secret',
    auth: { type: 'bearer', token: 'bearer_secret_xyz' },
    responseSchema: {
      type: 'object',
      properties: { id: { type: 'string' }, active: { type: 'boolean' } },
      required: ['id'],
    },
  });
  const ep2 = createEmptyEndpoint({
    id: 'ep-2',
    name: 'Get User',
    method: 'GET',
    url: 'https://api.example.com/users/{id}/profile',
  });
  const col: ApiCollection = {
    id: 'col-sdk',
    name: 'Acme Store',
    folders: [],
    endpoints: [ep1, ep2],
    schemas: [
      {
        id: 'schema-user',
        collectionId: 'col-sdk',
        name: 'User',
        schema: {
          type: 'object',
          properties: { id: { type: 'string' } },
          required: ['id'],
        },
        updatedAt: new Date().toISOString(),
      },
    ],
    updatedAt: new Date().toISOString(),
  };

  const sdk = exportCollectionAsTsSdk(col, ['extra_vault_secret']);
  assert.ok(sdk.includes('export type User ='));
  assert.ok(sdk.includes('export function createAcmeStoreClient(config: ApiClientConfig)'));
  assert.ok(sdk.includes('async getGetUserInjected('));
  assert.ok(sdk.includes('async getGetUser('));
  assert.equal(sdk.includes('leaked_sdk_secret'), false);
  assert.equal(sdk.includes('bearer_secret_xyz'), false);
  assert.equal(sdk.includes('*/ injected'), false);
  assert.equal(buildCollectionDownloadFilename('Acme Store', 'ts-sdk'), 'acme-store-sdk.ts');
});

/* ── P8-02: Response Diff Engine ── */

test('P8-02: formatBodyForDiff and computeLineDiff accurately detect JSON changes and enforce line caps', () => {
  const before = formatBodyForDiff('{"id":1,"status":"pending","tags":["a"]}');
  const after = formatBodyForDiff('{"id":1,"status":"paid","tags":["a","b"]}');
  const diff = computeLineDiff(before, after);
  assert.equal(diff.truncated, false);
  assert.ok(diff.addedCount > 0);
  assert.ok(diff.removedCount > 0);
  assert.ok(diff.unchangedCount > 0);
  assert.ok(diff.lines.some((l) => l.type === 'remove' && l.text.includes('"pending"')));
  assert.ok(diff.lines.some((l) => l.type === 'add' && l.text.includes('"paid"')));

  // Identical payloads have 0 adds/removes
  const same = computeLineDiff(after, after);
  assert.equal(same.addedCount, 0);
  assert.equal(same.removedCount, 0);

  // Oversized input truncates cleanly at MAX_DIFF_LINES
  const hugeLeft = Array.from({ length: MAX_DIFF_LINES + 50 }, (_, i) => `line-${i}`).join('\n');
  const hugeRight = Array.from({ length: MAX_DIFF_LINES + 50 }, (_, i) => `line-${i}`).join('\n');
  const hugeDiff = computeLineDiff(hugeLeft, hugeRight);
  assert.equal(hugeDiff.truncated, true);
  assert.equal(hugeDiff.lines.length, MAX_DIFF_LINES);
});

/* ── P8-03: Lightweight Load Benchmark ── */

test('P8-03: clampLoadTestConfig & computeLatencyStats enforce caps and compute accurate percentiles', () => {
  const clamped = clampLoadTestConfig({ totalRequests: 9999, concurrency: 500, timeoutMs: 100 });
  assert.equal(clamped.totalRequests, MAX_LOAD_TEST_REQUESTS);
  assert.equal(clamped.concurrency, MAX_LOAD_TEST_CONCURRENCY);
  assert.equal(clamped.timeoutMs, 500);

  // Concurrency cannot exceed totalRequests
  const small = clampLoadTestConfig({ totalRequests: 3, concurrency: 10 });
  assert.equal(small.concurrency, 3);

  const samples = [10, 20, 30, 40, 50, 60, 70, 80, 90, 100];
  assert.equal(computePercentile(samples, 50), 50);
  assert.equal(computePercentile(samples, 90), 90);
  assert.equal(computePercentile(samples, 99), 100);

  const stats = computeLatencyStats({
    url: 'https://api.example.com/health',
    method: 'GET',
    totalPlanned: 10,
    concurrency: 2,
    latenciesMs: samples,
    totalDurationMs: 500,
    successCount: 9,
    errorCount: 1,
    cancelled: false,
    statusCounts: { '200': 9, '503': 1 },
    sampleErrors: ['HTTP 503'],
  });
  assert.equal(stats.rps, 20);
  assert.equal(stats.minMs, 10);
  assert.equal(stats.avgMs, 55);
  assert.equal(stats.p50Ms, 50);
  assert.equal(stats.p95Ms, 100);
  assert.equal(stats.maxMs, 100);
});

test('P8 UI smoke render: LoadTestModal renders cleanly with host UI kit', () => {
  const t = createTranslator('zh');
  const stubUi = {
    Button: ({ children, ...props }: any) => React.createElement('button', props, children),
    Badge: ({ children }: any) => React.createElement('span', null, children),
  } as any;
  const ep = createEmptyEndpoint({
    id: 'ep-load',
    name: 'Health Check',
    method: 'GET',
    url: 'https://api.example.com/health',
  });
  const html = renderToStaticMarkup(
    React.createElement(LoadTestModal, {
      endpoint: ep,
      actions: { runLoadTest: async () => ({}) as any } as any,
      ui: stubUi,
      t,
      onClose: () => {},
    }),
  );
  assert.ok(html.includes('https://api.example.com/health'));
  assert.ok(html.includes('as-load-controls'));
});

test('P8 Review Regressions: Rust OPTIONS & method injection guard, TS SDK boundary path params & LoadTestModal URL redaction', () => {
  const epOpt = createEmptyEndpoint({
    id: 'ep-opt',
    name: 'CORS Preflight',
    method: 'OPTIONS',
    url: 'https://api.example.com/v1/items',
  });
  const rustOpt = buildEndpointCodeSample(epOpt, 'rust');
  assert.ok(rustOpt.includes('client.request(reqwest::Method::OPTIONS,'));
  assert.equal(rustOpt.includes('client.options('), false);

  const epBad = createEmptyEndpoint({
    id: 'ep-bad',
    name: 'Bad Method',
    method: 'GET; std::process::exit(1);//' as any,
    url: 'https://api.example.com/v1/items',
  });
  const rustBad = buildEndpointCodeSample(epBad, 'rust');
  assert.equal(rustBad.includes('std::process::exit'), false);

  const col: ApiCollection = {
    id: 'col-path',
    name: 'Path Test',
    folders: [],
    endpoints: [
      createEmptyEndpoint({
        id: 'ep-path',
        name: 'Get Identity',
        method: 'GET',
        url: 'https://api.example.com/users/:id/:identity',
      }),
    ],
    updatedAt: new Date().toISOString(),
  };
  const sdk = exportCollectionAsTsSdk(col);
  assert.ok(sdk.includes('new RegExp(`:${escapedKey}(?=/|$)`'));

  const t = createTranslator('zh');
  const stubUi = {
    Button: ({ children, ...props }: any) => React.createElement('button', props, children),
    Badge: ({ children }: any) => React.createElement('span', null, children),
  } as any;
  const html = renderToStaticMarkup(
    React.createElement(LoadTestModal, {
      endpoint: createEmptyEndpoint({
        id: 'ep-sec',
        name: 'Sec',
        method: 'GET',
        url: 'https://api.example.com/health?api_key=leaked_load_secret',
      }),
      actions: { runLoadTest: async () => ({}) as any } as any,
      ui: stubUi,
      t,
      onClose: () => {},
    }),
  );
  assert.equal(html.includes('leaked_load_secret'), false);
});

test('P8 Round 2 Regressions: TS SDK ApiDataModel[] & {id} unescaping, Rust control chars & large-matrix diff fallback', () => {
  // 1. TS SDK with real ApiDataModel[] array & absolute URL containing {id}
  const ep = createEmptyEndpoint({
    id: 'ep-r2-1',
    name: 'Get Order',
    method: 'GET',
    url: 'https://api.example.com/v1/orders/{orderId}/items/{itemId}',
  });
  const col: ApiCollection = {
    id: 'col-r2',
    name: 'Orders API',
    folders: [],
    endpoints: [ep],
    schemas: [
      {
        id: 'm-order',
        collectionId: 'col-r2',
        name: 'OrderRecord',
        schema: {
          type: 'object',
          properties: { orderId: { type: 'string' }, total: { type: 'number' } },
          required: ['orderId'],
        },
        updatedAt: new Date().toISOString(),
      },
    ],
    updatedAt: new Date().toISOString(),
  };
  const sdk = exportCollectionAsTsSdk(col);
  assert.ok(
    sdk.includes('export type OrderRecord ='),
    'Should emit real model name from ApiDataModel[]',
  );
  assert.equal(
    sdk.includes('export type Model0'),
    false,
    'Must not treat ApiDataModel[] array index as type name',
  );
  assert.ok(
    sdk.includes('"/v1/orders/{orderId}/items/{itemId}"'),
    'Must restore %7B/%7D to {param} in absolute URLs',
  );
  assert.equal(sdk.includes('%7BorderId%7D'), false);

  // 2. Rust control character escaping (\b, \f, \u000b -> \u{0008}, \u{000c}, \u{000b})
  const ctrlEp = createEmptyEndpoint({
    id: 'ep-r2-rust',
    name: 'Ctrl Test',
    method: 'POST',
    url: 'https://api.example.com/echo',
    body: { mode: 'raw', content: 'a\bb\fc\u000bd' },
  });
  const rust = buildEndpointCodeSample(ctrlEp, 'rust');
  assert.ok(rust.includes('\\u{0008}'), 'Rust must escape \\b as \\u{0008}');
  assert.ok(rust.includes('\\u{000c}'), 'Rust must escape \\f as \\u{000c}');
  assert.ok(rust.includes('\\u{000b}'), 'Rust must escape \\u000b as \\u{000b}');
  assert.equal(rust.includes('\\b'), false, 'Rust string literals do not support \\b');
  assert.equal(rust.includes('\\f'), false, 'Rust string literals do not support \\f');

  // 3. computeLineDiff large-matrix fallback branch (n * m > 400_000)
  const left700 = Array.from({ length: 700 }, (_, i) => `left-line-${i}`).join('\n');
  const right700 = Array.from({ length: 700 }, (_, i) => `right-line-${i}`).join('\n');
  const largeDiff = computeLineDiff(left700, right700);
  assert.equal(largeDiff.removedCount, 700);
  assert.equal(largeDiff.addedCount, 700);
  assert.equal(largeDiff.unchangedCount, 0);
});

test('P8-03 Cancellation: executeHttpRequest aborts promptly when external load-test signal fires', async () => {
  const controller = new AbortController();
  const ep = createEmptyEndpoint({
    id: 'ep-abort',
    name: 'Slow Endpoint',
    method: 'GET',
    url: 'https://api.example.com/slow',
  });
  const slowFetch: typeof fetch = (_input, init) =>
    new Promise((_resolve, reject) => {
      const sig = init?.signal;
      if (sig?.aborted) {
        reject(new Error('Aborted'));
        return;
      }
      sig?.addEventListener('abort', () => reject(new Error('Aborted by user')), { once: true });
    });

  const started = Date.now();
  setTimeout(() => controller.abort(new Error('Cancelled')), 25);
  const res = await executeHttpRequest({
    endpoint: ep,
    environment: null,
    secrets: {
      getEnvSecret: async () => null,
      setEnvSecret: async () => {},
      getOAuth2Token: async () => null,
      setOAuth2Tokens: async () => {},
    },
    timeoutMs: 10_000,
    fetchImpl: slowFetch,
    signal: controller.signal,
  });
  const elapsed = Date.now() - started;
  assert.ok(elapsed < 1000, `Expected prompt abort under 1s, took ${elapsed}ms`);
  assert.equal(res.response.ok, false);
  assert.ok(res.response.error, 'Expected abort error to be reported');
});
