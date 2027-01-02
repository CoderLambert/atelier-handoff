/**
 * @file 校验单轮动态子任务身份、候选范围及回执。
 * @implementation 模拟跨会话、重复与迟到 SDK 帧，确保每个实例只持本轮快照，内置与动态工具不串权。
 * @updated 2027-01-02T02:12:00+08:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { SubagentRun } from '#server/infra/agent/subagent-run.js';
import {
  buildRunSdkToolOptions,
  canResolveDelegation,
} from '#server/modules/runs/sdk/tool-options.js';
import { now, type Run } from '#shared/types.js';
import type { Subagent } from '#shared/run/subagents.js';

const spawn = (subagent_type: string) => ({
  description: 'Review',
  prompt: 'Inspect',
  subagent_type,
});
const frame = (tool_use_id: string) => ({
  session_id: 'sdk',
  task_id: `task-${tool_use_id}`,
  task_type: 'local_agent',
  tool_use_id,
});
const report = { status: 'completed', content: [{ type: 'text', text: 'Evidence' }] };
function setup() {
  const started: Subagent[] = [];
  const ended: string[] = [];
  const tasks = new SubagentRun(
    { id: 'run', sessionId: 'session' },
    'sdk',
    false,
    {
      startSubagent: (entry) => started.push(entry),
      finishSubagent() {},
    },
    (_id, status) => ended.push(status),
  );
  const reader = { description: 'Reads', prompt: 'ROLE', tools: ['Read'] };
  const agents = { reader, finder: { ...reader, tools: ['Grep'] } };
  const delegation = tasks.bindDelegation({
    agents,
    requested: ['reader', 'finder'],
    unavailable: [],
  });
  return { tasks, started, ended, delegation, reader };
}

test('strict dispatch names, immutable instance tools and no authorization after terminal frames', () => {
  const { tasks, started, reader } = setup();
  for (const name of ['Reader', 'reader ', 'constructor', '__proto__', 'other', 'general-purpose'])
    assert.throws(() => tasks.reserve('run:a', 'a', spawn(name)));
  assert.throws(() => tasks.reserve('run:a', 'a', { ...spawn('reader'), model: 'opus' }));
  assert.throws(() => tasks.reserve('run:a', 'a', { ...spawn('reader'), run_in_background: true }));
  tasks.reserve('run:a', 'a', spawn('reader'));
  tasks.reserve('run:b', 'b', spawn('finder'));
  reader.tools.push('Grep');
  tasks.started({ ...frame('a'), session_id: 'other' });
  tasks.started({ ...frame('a'), subagent_type: 'finder' });
  assert.throws(() => tasks.actor('task-a'));
  tasks.started(frame('a'));
  tasks.started({ ...frame('b'), task_id: 'task-a' });
  tasks.started(frame('b'));
  assert.deepEqual(
    started.map((s) => [s.agentType, s.displayName]),
    [
      ['reader', 'reader'],
      ['finder', 'finder'],
    ],
  );
  assert.deepEqual(tasks.actor('task-a').tools, ['Read']);
  assert.deepEqual(tasks.actor('task-b').tools, ['Grep']);
  assert.throws(() => tasks.actor('task-b', 'reader'));
  tasks.report('run:a', report);
  assert.throws(() => tasks.actor('task-a'));
  assert.throws(() => tasks.reserve('run:a', 'a', spawn('reader')));
  tasks.reserve('run:c', 'c', spawn('reader'));
  tasks.started({ ...frame('c'), task_id: 'task-a' });
  assert.throws(() => tasks.actor('task-a'));
  assert.match(tasks.delegationFailure() ?? '', /未完成.*finder/);
  tasks.report('run:b', report);
  assert.equal(tasks.delegationFailure(), null);
});

test('an unstarted or mismatched report never satisfies a requested identity', () => {
  const { tasks, started, ended } = setup();
  tasks.reserve('run:a', 'a', spawn('reader'));
  tasks.report('run:a', report);
  assert.equal(started.length, 0);
  tasks.reserve('run:b', 'b', spawn('finder'));
  tasks.started(frame('b'));
  tasks.report('run:b', { ...report, agentId: 'task-a' });
  assert.deepEqual(ended, ['failed', 'failed']);
  assert.match(tasks.delegationFailure() ?? '', /未派发.*reader/);
  assert.match(tasks.delegationFailure() ?? '', /未完成.*finder/);
});

test('late completed report cannot turn a stopped branch into completed evidence', async () => {
  const { tasks, ended } = setup();
  tasks.reserve('run:a', 'a', spawn('reader'));
  tasks.started(frame('a'));
  await tasks.stop({ stopTask: async () => {} }, 'run:a');
  tasks.report('run:a', report);
  assert.deepEqual(ended, ['stopped']);
  assert.match(tasks.delegationFailure() ?? '', /reader/);
});

test('insertion closes manual dispatch without changing the running branch or the two builtins', () => {
  const { tasks } = setup();
  tasks.reserve('run:a', 'a', spawn('reader'));
  tasks.started(frame('a'));
  tasks.endDelegationTurn();
  assert.throws(() => tasks.reserve('run:b', 'b', spawn('reader')));
  assert.deepEqual(tasks.actor('task-a').tools, ['Read']);
  tasks.reserve('run:c', 'c', spawn('atelier-explore'));
  tasks.reserve('run:d', 'd', spawn('atelier-worker'));
});

test('only a regular workspace chat can resolve additional roles', () => {
  const run: Run = {
    id: 'run',
    projectId: 'project',
    sessionId: 'session',
    prompt: '@agent-reader',
    mode: 'readonly',
    status: 'queued',
    createdAt: now(),
    startedAt: null,
    endedAt: null,
    reason: null,
    error: null,
    retryOf: null,
    contextPaths: [],
    attachmentIds: [],
    plan: [],
    usage: null,
    config: {
      gateway: 'http://127.0.0.1',
      model: 'fixture',
      limitExecution: true,
      maxTurns: 10,
      timeoutMs: 25_000,
    },
  };
  assert.ok(canResolveDelegation(run, {}, 'project'));
  assert.ok(!canResolveDelegation(run, { origin: 'schedule' }, 'project'));
  assert.ok(!canResolveDelegation(run, { agentRevisionId: 'rev' }, 'project'));
  assert.ok(canResolveDelegation({ ...run, mode: 'edit', executor: 'native-v1' }, {}, 'project'));
  assert.ok(canResolveDelegation({ ...run, mode: 'edit', executor: 'project-v1' }, {}, 'project'));
  const excluded: Partial<Run>[] = [
    { projectId: null },
    { projectId: 'other' },
    { purpose: 'plan-proposal' },
    { purpose: 'compact' },
    { agent: { id: 'profile', name: 'reader', version: 1, revisionId: 'rev', capabilities: [] } },
    {
      scheduleMeta: {
        taskId: 'job',
        taskName: 'job',
        triggerKind: 'scheduled',
        scheduledFor: now(),
      },
    },
    { sideChat: { mode: 'project', routeKey: 'side' } },
    { retryOf: 'run-1' },
    { literalInitialPrompt: true },
    { channelRouteRevision: 'external' },
  ];
  for (const patch of excluded)
    assert.ok(!canResolveDelegation({ ...run, ...patch }, {}, 'project'));
});

test('SDK merges only in delegation mode, protects builtins and preserves model omission', () => {
  const { delegation, reader } = setup();
  const options = {
    native: false,
    read: true,
    delegate: true,
    exploreTools: ['Read', 'Grep'],
    workerTools: ['Read', 'Grep', 'Write'],
    skills: [],
    plugins: [],
    mcpServers: {},
    planning: { enabledNativeTools: [], disabledNativeTools: [] },
    dynamicAgents: { ...delegation.dynamicAgents, 'atelier-worker': reader },
  };
  for (const native of [true, false]) {
    const { agents } = buildRunSdkToolOptions({ ...options, native });
    assert.deepEqual(Object.keys(agents ?? {}).sort(), [
      'atelier-explore',
      'atelier-worker',
      'finder',
      'reader',
    ]);
    assert.deepEqual(agents?.['atelier-worker']?.tools, options.workerTools);
    assert.deepEqual(agents?.reader, reader);
  }
  assert.equal(buildRunSdkToolOptions({ ...options, delegate: false }).agents, undefined);
  assert.equal(buildRunSdkToolOptions({ ...options, workspaceFree: true }).agents, undefined);
  assert.equal(
    buildRunSdkToolOptions({
      ...options,
      proposalPermission: async () => ({ behavior: 'deny', message: 'proposal' }),
    }).agents,
    undefined,
  );
});
