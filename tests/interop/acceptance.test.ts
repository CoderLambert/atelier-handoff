/**
 * @file 校验安装版编辑器复查证据的判定条件。
 * @implementation 用陈旧、错投、重复和假阴性回执验证断言，独立于需显式运行的 Linux GUI 场景。
 * @updated 2027-01-01T10:00:51+08:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { checkDiagnostics, checkDelivery } from '#e2e/interop/diagnostics.js';

const current = 'a'.repeat(64);
const diagnostic = {
  path: 'file.ts',
  line: 1,
  column: 14,
  endLine: 1,
  endColumn: 19,
  severity: 'error',
  code: 2322,
  message: 'Type mismatch',
};
const result = {
  projectId: 'p',
  path: 'file.ts',
  freshness: 'fresh',
  contentVersion: current,
  total: 0,
  truncated: false,
  diagnostics: [],
};
const tool = (data: unknown) => ({
  name: 'mcp__atelier__lsp_diagnostics',
  status: 'succeeded',
  output: JSON.stringify(data),
});
const target = { projectId: 'p', contentVersion: current, freshness: 'fresh' as const };
test('a fresh TS2322 and a clean recheck require distinct diagnostic counts', () => {
  const issue = tool({ ...result, total: 1, diagnostics: [diagnostic] });
  checkDiagnostics([issue], target, 'broken');
  checkDiagnostics([tool(result)], target, 'fixed');
  assert.throws(() => checkDiagnostics([issue], target, 'fixed'));
  assert.throws(() => checkDiagnostics([tool(result)], target, 'broken'));
  assert.throws(() =>
    checkDiagnostics(
      [tool({ ...result, total: 1, diagnostics: [{ ...diagnostic, code: 2304 }] })],
      target,
      'broken',
    ),
  );
});
test('cached results, wrong scope, failed or duplicate tools do not prove a repair', () => {
  for (const override of [
    { freshness: 'stale' },
    { freshness: 'cached' },
    { freshness: 'timeout' },
    { projectId: 'other' },
    { path: 'other.ts' },
    { contentVersion: 'b'.repeat(64) },
    { truncated: true },
    { diagnostics: [diagnostic] },
  ]) {
    assert.throws(() => checkDiagnostics([tool({ ...result, ...override })], target, 'fixed'));
  }
  assert.throws(() => checkDiagnostics([{ ...tool(result), status: 'denied' }], target, 'fixed'));
  assert.throws(() => checkDiagnostics([tool(result), tool(result)], target, 'fixed'));
  assert.throws(() => checkDiagnostics([], target, 'fixed'));
});

test('an unversioned TypeScript push is reported only as stale', () => {
  const servers = [
    { serverId: 'typescript', freshness: 'stale', diagnosticVersion: null, dirty: false },
  ];
  const stale = { ...result, freshness: 'stale', servers };
  const expected = { ...target, freshness: 'stale' as const };
  assert.equal(checkDiagnostics([tool(stale)], expected, 'fixed').freshness, 'stale');
  assert.throws(() => checkDiagnostics([tool(stale)], target, 'fixed'));
  assert.throws(() => checkDiagnostics([tool({ ...stale, servers: [] })], expected, 'fixed'));
  assert.throws(() =>
    checkDiagnostics(
      [tool({ ...stale, servers: [{ ...servers[0], dirty: true }] })],
      expected,
      'fixed',
    ),
  );
});

test('the Responses receipt must match the current call and the host tool record', () => {
  const local = { ...tool(result), id: 'host-3' };
  const invoke = {
    type: 'function_call',
    namespace: 'mcp__atelier',
    name: 'lsp_diagnostics',
    call_id: 'call_3',
    arguments: JSON.stringify({ path: 'file.ts', waitMs: 10000 }),
  };
  const data = {
    toolCallId: local.id,
    status: 'succeeded',
    summary: local.output,
    truncated: false,
    sourceTruncated: false,
  };
  const output = (fields: object) => ({
    type: 'function_call_output',
    call_id: 'call_3',
    output: 'Wall time: 0.1 seconds\nOutput:\n' + JSON.stringify({ ...data, ...fields }),
  });
  const check = (...input: unknown[]) =>
    checkDelivery(JSON.stringify({ input }), 'call_3', [local]);
  const previous = { ...output({}), call_id: 'call_1' };
  check(previous, invoke, output({}));
  for (const item of [
    previous,
    output({ status: 'failed' }),
    output({ toolCallId: 'host-1' }),
    output({ truncated: true }),
    output({ summary: '' }),
    { ...output({}), output: '' },
    ...[
      { projectId: 'other' },
      { path: 'other.ts' },
      { contentVersion: 'b'.repeat(64) },
      { diagnostics: [diagnostic], total: 1 },
    ].map((change) => output({ summary: JSON.stringify({ ...result, ...change }) })),
  ]) {
    assert.throws(() => check(invoke, item));
  }
  assert.throws(() => check(invoke, output({}), output({})));
  assert.throws(() => check({ ...invoke, name: 'other' }, output({})));
});
