/**
 * @file 断言编辑器跨引擎验收中的单次语言服务结果。
 * @implementation 匹配实际项目和文件内容版本，分别要求首轮 TS2322 与修复后的无截断零诊断。
 * @updated 2027-01-01T10:00:51+08:00
 */
import assert from 'node:assert/strict';
import { z } from 'zod';
import { receiptSchema } from '#server/modules/runs/capabilities/dispatch/types.js';
import { lspDiagnosticsListResponseSchema } from '#shared/lsp/types.js';

const report = lspDiagnosticsListResponseSchema.extend({
  freshness: z.enum(['fresh', 'stale']),
  servers: z
    .array(
      z.object({
        serverId: z.string(),
        freshness: z.string(),
        diagnosticVersion: z.number().nullable(),
        dirty: z.boolean(),
      }),
    )
    .optional(),
  contentVersion: z.string().regex(/^[a-f0-9]{64}$/u),
});
const call = z.object({ name: z.string(), status: z.string(), output: z.string().nullish() });
export function checkDiagnostics(
  tools: unknown,
  expected: Pick<z.infer<typeof report>, 'projectId' | 'contentVersion' | 'freshness'>,
  stage: 'broken' | 'fixed',
) {
  const calls = z
    .array(call)
    .parse(tools)
    .filter((item) => item.name === 'mcp__atelier__lsp_diagnostics');
  assert.equal(calls.length, 1);
  const [result] = calls;
  assert.ok(result?.status === 'succeeded' && result.output);
  const value = report.parse(JSON.parse(result.output));
  assert.equal(value.freshness, expected.freshness);
  if (value.freshness === 'stale') {
    const ts = value.servers?.find((server) => server.serverId === 'typescript');
    assert.ok(ts && ts.freshness === 'stale' && ts.diagnosticVersion === null && !ts.dirty);
  }
  assert.equal(value.projectId, expected.projectId);
  assert.equal(value.path, 'file.ts');
  assert.equal(value.contentVersion, expected.contentVersion);
  assert.equal(value.truncated, false);
  assert.equal(value.total, stage === 'broken' ? 1 : 0);
  assert.equal(value.diagnostics.length, value.total);
  if (stage === 'broken') {
    const [issue] = value.diagnostics;
    assert.equal(issue?.path, value.path);
    assert.equal(issue?.severity, 'error');
    assert.equal(String(issue?.code), '2322');
  }
  return { freshness: value.freshness, total: value.total, contentVersion: value.contentVersion };
}

// Codex 0.180.0 prepends execution time to the MCP receipt. A resumed thread also
// includes old outputs, so neither a substring nor the first result is evidence.
export function readDelivery(request: string, callId: string) {
  const input = z
    .object({ input: z.array(z.looseObject({ type: z.string(), call_id: z.string().optional() })) })
    .parse(JSON.parse(request)).input;
  const [invocation, reply] = z
    .tuple([
      z.object({
        type: z.literal('function_call'),
        namespace: z.literal('mcp__atelier'),
        name: z.literal('lsp_diagnostics'),
        arguments: z.string(),
      }),
      z.object({ type: z.literal('function_call_output'), output: z.string() }),
    ])
    .parse(input.filter((item) => item.call_id === callId));
  assert.deepEqual(JSON.parse(invocation.arguments), { path: 'file.ts', waitMs: 10000 });
  const payload = reply.output.match(/^Wall time: [0-9.]+ seconds\nOutput:\n(.+)$/u)?.[1];
  assert.ok(payload);
  const receipt = receiptSchema.parse(JSON.parse(payload));
  assert.equal(receipt.status, 'succeeded');
  assert.ok(!receipt.truncated && !receipt.sourceTruncated);
  report.parse(JSON.parse(receipt.summary));
  return receipt;
}

export function checkDelivery(request: string, callId: string, tools: unknown) {
  const received = readDelivery(request, callId);
  const [local] = z
    .array(call.extend({ id: z.string() }))
    .parse(tools)
    .filter((item) => item.name === 'mcp__atelier__lsp_diagnostics');
  assert.ok(local?.output);
  assert.equal(local.id, received.toolCallId);
  assert.equal(local.status, received.status);
  assert.deepEqual(JSON.parse(received.summary), JSON.parse(local.output));
}
