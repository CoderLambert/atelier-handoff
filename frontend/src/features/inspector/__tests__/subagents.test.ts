/**
 * @file 验证子任务的分组、审批来源解析与单分支停止逻辑。
 * @implementation 覆盖纯函数分组与 React Query 停止变更逻辑，浏览器交互用例已迁移至 browser/subagents.browser.test.ts。
 * @updated 2026-12-31T22:41:00+08:00
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Snapshot } from '@/api/types';
import type { Subagent } from '@shared/run/subagents';
import type { Permission, Run, ToolCall } from '@shared/types';
import { groupRunWork, permissionSubagentSource } from '../subagent-progress-model';
import { permissionSchema } from '@/use-query/permissions/use-permission';
import { MutationObserver, QueryClient } from '@tanstack/react-query';
import { stopSubagentOptions } from '@/use-query/runs/use-stop-subagent';
import { sessionKeys } from '@/use-query/sessions/keys';
import { runKeys } from '@/use-query/runs/keys';
const startedAt = '2026-11-20T10:00:00.000Z';
const endedAt = '2026-11-20T10:00:12.000Z';
function run(id = 'active', status: Run['status'] = 'running', sessionId = 'session-a'): Run {
  return {
    id,
    sessionId,
    projectId: 'project',
    prompt: id,
    status,
    mode: 'edit',
    createdAt: startedAt,
    startedAt,
    endedAt: status === 'running' ? null : endedAt,
    reason: null,
    error: null,
    retryOf: null,
    contextPaths: [],
    attachmentIds: [],
    plan: [],
    usage: null,
    config: { gateway: 'http://fixture.test', model: 'fixture', maxTurns: 1, timeoutMs: 1000 },
  };
}
function subagent(id: string, runId = 'active', status: Subagent['status'] = 'running'): Subagent {
  return {
    id,
    runId,
    sessionId: 'session-a',
    kind: 'worker',
    title: `任务 ${id}`,
    status,
    summary: status === 'running' ? null : `结果 ${id}`,
    startedAt,
    endedAt: status === 'running' ? null : endedAt,
  };
}
function tool(id: string, subagentId?: string): ToolCall {
  return {
    id,
    subagentId,
    runId: 'active',
    sessionId: 'session-a',
    name: `tool_${id}`,
    inputSummary: `参数 ${id}`,
    status: 'succeeded',
    output: `输出 ${id}`,
    startedAt,
    endedAt,
  };
}
function approval(id = 'approval', subagentId: string | undefined = 'worker'): Permission {
  return {
    id,
    runId: 'active',
    sessionId: 'session-a',
    toolCallId: 'child-tool',
    subagentId,
    kind: 'command',
    path: null,
    command: 'printf fixture',
    before: null,
    after: null,
    diff: '',
    baseFingerprint: null,
    version: 'version-1',
    status: 'pending',
    createdAt: startedAt,
    expiresAt: new Date(Date.now() + 120000).toISOString(),
    reason: '合成测试操作',
  };
}
function snapshot(): Snapshot {
  const runs = [run('old', 'completed'), run()];
  return {
    session: {
      id: 'session-a',
      projectId: 'project',
      title: '合成会话 A',
      status: 'active',
      sdkSessionId: null,
      createdAt: startedAt,
      updatedAt: startedAt,
      draft: { text: '', mode: 'edit', contextPaths: [], attachmentIds: [] },
    },
    project: {
      id: 'project',
      name: 'Fixture',
      path: '/fixture',
      branch: '',
      available: true,
      createdAt: startedAt,
    },
    runs,
    messages: runs.flatMap((item) => [
      {
        id: `user-${item.id}`,
        runId: item.id,
        sessionId: item.sessionId,
        role: 'user' as const,
        text: item.prompt,
        createdAt: startedAt,
      },
      {
        id: `reply-${item.id}`,
        runId: item.id,
        sessionId: item.sessionId,
        role: 'assistant' as const,
        text: `回复 ${item.id}`,
        createdAt: startedAt,
      },
    ]),
    tools: [tool('main-tool'), tool('child-tool', 'worker')],
    subagents: [subagent('old-worker', 'old', 'completed'), subagent('worker'), subagent('peer')],
    permissions: [approval()],
    artifacts: [],
    attachments: [],
    events: [
      {
        id: 1,
        runId: 'active',
        sessionId: 'session-a',
        seq: 1,
        type: 'harness.progress',
        at: startedAt,
        payload: { kind: 'stalled', summary: '连续搜索没有新增证据，正在调整任务。' },
      },
    ],
    cursor: 0,
  };
}

test('subtask grouping preserves legacy snapshots, infers tool approval ownership, and isolates session and run', () => {
  const value = snapshot();
  const active = value.runs[1];
  assert.ok(active);
  const inferred = approval('inferred');
  delete inferred.subagentId;
  value.permissions = [inferred];
  value.subagents?.push({ ...subagent('foreign'), sessionId: 'session-b' });
  value.tools.push({ ...tool('foreign-tool', 'foreign'), sessionId: 'session-b' });
  value.permissions.push({ ...approval('foreign-approval', 'foreign'), sessionId: 'session-b' });
  const grouped = groupRunWork(value, active);
  assert.deepEqual(
    grouped.tools.map((item) => item.id),
    ['main-tool'],
  );
  assert.deepEqual(
    grouped.subagents.map((item) => item.id),
    ['worker', 'peer'],
  );
  assert.deepEqual(
    grouped.subagents[0]?.tools.map((item) => item.id),
    ['child-tool'],
  );
  assert.deepEqual(
    grouped.subagents[0]?.permissions.map((item) => item.id),
    ['inferred'],
  );
  assert.deepEqual(permissionSubagentSource(value, inferred), {
    id: 'worker',
    title: '任务 worker',
  });
  assert.equal(
    permissionSubagentSource(value, { ...approval(), sessionId: 'session-b' }),
    undefined,
  );
  const legacy = { ...value, subagents: undefined, tools: [tool('legacy')], permissions: [] };
  assert.deepEqual(groupRunWork(legacy, active).subagents, []);
  assert.deepEqual(groupRunWork(value, { ...active, sessionId: 'session-b' }).subagents, []);
  const orphan = { ...value, subagents: undefined };
  assert.equal(groupRunWork(orphan, active).subagents[0]?.id, 'worker');
  assert.deepEqual(permissionSubagentSource(orphan, inferred), { id: 'worker', title: 'worker' });
});

test('permission parser retains subagent provenance and accepts old approvals', () => {
  assert.equal(permissionSchema.parse(approval()).subagentId, 'worker');
  const legacy = approval();
  delete legacy.subagentId;
  assert.equal(permissionSchema.parse(legacy).subagentId, undefined);
  assert.throws(() => permissionSchema.parse({ ...legacy, subagentId: 12 }));
});

test('subtask stop scopes encoded identifiers and refreshes its snapshot and trace only after a valid acknowledgment', async (t) => {
  const client = new QueryClient({
    defaultOptions: { queries: { gcTime: 0 }, mutations: { gcTime: 0 } },
  });
  const value = { id: 'run/active', sessionId: 'session/a' };
  const snapshotKey = sessionKeys.snapshot(value.sessionId);
  const traceKey = runKeys.trace(value.id);
  const other = sessionKeys.snapshot('session/b');
  client.setQueryData(snapshotKey, {});
  client.setQueryData(traceKey, {});
  client.setQueryData(other, {});
  let attempts = 0;
  t.mock.method(globalThis, 'fetch', async (input: unknown, init?: RequestInit) => {
    if (String(input) === '/api/bootstrap') return Response.json({ csrfToken: 'fixture' });
    attempts++;
    assert.equal(String(input), '/api/runs/run%2Factive/subagents/child%2Fone/stop');
    assert.equal(init?.method, 'POST');
    assert.equal(init?.body, '{}');
    return Response.json(attempts === 1 ? { ok: false } : { ok: true });
  });
  try {
    const stop = new MutationObserver(client, stopSubagentOptions(value, client));
    await assert.rejects(stop.mutate('child/one'));
    assert.equal(attempts, 1);
    assert.equal(client.getQueryState(snapshotKey)?.isInvalidated, false);
    await stop.mutate('child/one');
    assert.equal(client.getQueryState(snapshotKey)?.isInvalidated, true);
    assert.equal(client.getQueryState(traceKey)?.isInvalidated, true);
    assert.equal(client.getQueryState(other)?.isInvalidated, false);
  } finally {
    client.clear();
  }
});

test('approval keeps the dispatch identity and never resolves another run with the same id', () => {
  const child = { ...subagent('worker'), agentType: 'api-review', displayName: 'API Review' };
  const current = {
    ...snapshot(),
    subagents: [{ ...child, runId: 'old', displayName: 'OLD' }, child],
  };
  assert.deepEqual(permissionSubagentSource(current, approval()), {
    id: 'worker',
    title: 'API Review (api-review) · 任务 worker',
  });
  const typeOnly = { ...subagent('worker'), agentType: 'api-review' };
  assert.deepEqual(permissionSubagentSource({ ...current, subagents: [typeOnly] }, approval()), {
    id: 'worker',
    title: 'api-review · 任务 worker',
  });
});
