/**
 * @file 在独立进程中留下未正常关闭的委派数据库。
 * @implementation 分别停在排队、认领、执行和已完成四个持久化边界，在事务提交后用 SIGKILL 终止写者。
 * @updated 2027-01-01T09:58:22+08:00
 */
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { PermissionService } from '#server/infra/agent/permissions.js';
import { Store } from '#server/store.js';
import { emptyDraft, now } from '#shared/types.js';

const root = process.argv[2];
assert.ok(root && process.env.ATELIER_DATA_DIR === root);
assert.deepEqual(readdirSync(root), []);
const store = await Store.openRuntime(root);
const projectId = 'project';
const scope = { kind: 'workspace', projectId };
store.put('projects', {
  id: projectId,
  path: root,
  name: projectId,
  branch: '',
  available: true,
  createdAt: now(),
});
for (const id of ['parent', 'queued', 'accepted', 'running', 'completed']) {
  store.put('sessions', {
    id,
    projectId,
    title: id,
    status: 'active',
    sdkSessionId: null,
    draft: emptyDraft(),
    createdAt: now(),
    updatedAt: now(),
  });
  assert.ok(
    store.interop.createBinding({
      sessionId: id,
      engine: id === 'parent' ? 'claude' : 'codex',
      scope,
      nativeSessionId: null,
      generation: 0,
    }),
  );
}
const source = store.put('runs', {
  id: 'source',
  sessionId: 'parent',
  projectId,
  prompt: 'Review',
  mode: 'edit',
  status: 'running',
  createdAt: now(),
  startedAt: now(),
  endedAt: null,
  reason: null,
  error: null,
  retryOf: null,
  contextPaths: [],
  attachmentIds: [],
  plan: [],
  usage: null,
  config: store.config(),
});
for (const taskId of ['queued', 'accepted', 'running', 'completed']) {
  const owner = {
    taskId,
    projectId,
    parentRunId: 'source',
    sourceSessionId: 'parent',
    targetSessionId: taskId,
    sourceGeneration: 0,
    targetGeneration: 0,
  };
  const request = {
    taskId,
    projectId,
    messageId: taskId,
    from: { sessionId: 'parent', engine: 'claude' },
    to: { sessionId: taskId, engine: 'codex' },
    summary: 'Review',
    requestedTools: [],
    artifactIds: [],
    deadline: '2099-01-01T00:00:00Z',
  };
  const db = store.interop;
  assert.equal(db.createDelegation(owner, request), 'created');
  if (taskId !== 'queued') assert.deepEqual(db.claimDelegation(owner), request);
  if (taskId === 'running' || taskId === 'completed') assert.ok(db.startDelegation(owner));
  if (taskId === 'completed')
    assert.ok(db.finishDelegation(owner, { status: 'completed', resultRef: 'saved' }));
  assert.equal(db.delegation(owner)?.status, taskId);
}
const tool = store.put('tools', {
  id: 'pending',
  runId: source.id,
  sessionId: source.sessionId,
  name: 'fixture',
  inputSummary: '',
  status: 'running',
  output: '',
  startedAt: now(),
  endedAt: null,
});
void new PermissionService(store).request(
  source,
  root,
  {
    kind: 'mcp',
    command: 'fixture',
    reason: 'review',
    toolCallId: tool.id,
  },
  new AbortController().signal,
);
assert.equal(store.repos.permissions.listPendingByRun(source.id).length, 1);
process.kill(process.pid, 'SIGKILL');
