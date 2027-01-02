/**
 * @file 核对动态子代理的目标绑定和交付证据边界。
 * @implementation 约束引用、任务、未派发回执和已核验结果；不请求模型。
 * @updated 2027-01-02T11:25:00+08:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { subagentTaskSchema, subagentReceiptSchema } from '#shared/subagents/task.js';
import { subagentCatalogResponseSchema } from '#shared/subagents/schema.js';
import { listSubagents } from '#server/modules/subagents/index.js';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const binding = {
  projectId: 'p',
  invocationId: 'invocation',
  role: { source: 'project_file', id: 'role', version: 'v1' },
};

test('task reference pins the role version and caller, never accepts caller-granted tools', () => {
  const task = {
    ...binding,
    origin: { kind: 'plan', sessionId: 's', stepId: 'step' },
    goal: '检查兼容性',
    acceptance: ['给出调用方位置'],
  };
  assert.deepEqual(subagentTaskSchema.parse(task), task);
  for (const change of [
    { goal: ' ' },
    { origin: { kind: 'plan', sessionId: 's' } },
    { role: { ...binding.role, version: '' } },
    { allowedTools: ['Bash'] },
    { systemPrompt: 'override' },
    { acceptance: [] },
  ])
    assert.equal(subagentTaskSchema.safeParse({ ...task, ...change }).success, false);
});

test('an unstarted task cannot claim a task ID and verified receipts must carry evidence', () => {
  const missed = { ...binding, state: 'not_dispatched', reason: 'model skipped role' };
  assert.deepEqual(subagentReceiptSchema.parse(missed), missed);
  assert.equal(
    subagentReceiptSchema.safeParse({ ...missed, taskId: 'false-start' }).success,
    false,
  );
  const result = {
    ...binding,
    taskId: 't',
    state: 'verified',
    summary: '检查完毕',
    evidence: ['tool:run-1'],
  };
  assert.deepEqual(subagentReceiptSchema.parse(result), result);
  assert.equal(subagentReceiptSchema.safeParse({ ...result, evidence: [] }).success, false);
  assert.equal(subagentReceiptSchema.safeParse({ ...result, state: 'completed' }).success, false);
});

test('catalog provides a stable SDK reference and never declares a conflicting role executable', async (t) => {
  const projectRoot = await mkdtemp(join(tmpdir(), 'agent-contracts-'));
  t.after(() => rm(projectRoot, { recursive: true, force: true }));
  const response = subagentCatalogResponseSchema.parse(
    await listSubagents({
      projectRoot,
      projectId: 'p',
      userAgentsDir: join(projectRoot, 'empty'),
      mode: 'readonly',
      profiles: [],
    }),
  );
  assert.equal(
    response.items.find((item) => item.name === 'atelier-explore')?.sdkName,
    'atelier-explore',
  );
  assert.equal(response.previewOnly, true);
});
