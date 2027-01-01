/**
 * @file 回归 Codex 原生子轮归属、终态、跟进和单项中断确认。
 * @implementation 复现 0.180.0 两种父项以及子轮通知，用严格的 RPC 替身核对中断前后状态。
 * @updated 2027-01-01T20:35:00+08:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import type { z } from 'zod';
import { createChildren } from '#server/modules/runs/engines/codex/children.js';
import type { subagentStateSchema } from '#shared/sessions/interop/events.js';

const activity = {
  type: 'subAgentActivity',
  agentThreadId: 'child',
  agentPath: '/root/helper',
  id: 'spawn',
  kind: 'started',
};
const active = { id: 'childTurn', rootTurnId: 'rootTurn', status: 'inProgress' };
const parent = {
  id: 'child',
  parentThreadId: 'root',
  cwd: '/project',
  threadSource: 'subagent',
  source: { subAgent: { thread_spawn: { parent_thread_id: 'root', depth: 1 } } },
  status: { type: 'active' },
};
const collab = {
  type: 'collabAgentToolCall',
  id: 'create',
  tool: 'spawnAgent',
  senderThreadId: 'root',
  receiverThreadIds: ['child'],
  status: 'completed',
  agentsStates: { child: { status: 'running' }, other: { status: 'running' } },
};
function setup(responses: unknown[] = []) {
  const calls: { method: string; params: object }[] = [];
  const events: z.infer<typeof subagentStateSchema>[] = [];
  const driver = createChildren(
    {
      async request<T>(method: string, params: object, schema: z.ZodType<T>) {
        calls.push({ method, params });
        return schema.parse(responses.shift());
      },
    },
    'root',
    'rootTurn',
    '/project',
    (event) => events.push(event),
    () => true,
  );
  function pair(item: object) {
    driver.parentEvent('item/started', {
      ...item,
      ...('tool' in item && { status: 'inProgress' }),
    });
    driver.parentEvent('item/completed', item);
  }
  function spawn() {
    pair(activity);
    driver.childEvent('child', 'turn/started', { turn: active });
  }
  return { ...driver, calls, events, pair, spawn };
}
test('canonical parent activity plus matching root turn isolates child replies and followup cycles', async () => {
  const { pair, childEvent, events, spawn, stopChild } = setup();
  pair({ ...activity, agentPath: '/root/helper/nested' });
  pair({ ...activity, agentThreadId: 'root' });
  childEvent('child', 'turn/started', { turn: active });
  assert.deepEqual(
    events.map((e) => e.status),
    [],
  );
  spawn();
  childEvent('child', 'turn/started', { turn: active });
  const done = {
    ...active,
    status: 'completed',
    items: [{ type: 'agentMessage', text: 'ok sk-abcdef1234' }],
  };
  for (const [id, turn] of [
    ['foreign', done],
    ['child', { ...done, rootTurnId: 'foreign' }],
    ['child', { ...done, id: 'wrong' }],
  ] as const)
    childEvent(id, 'turn/completed', { turn });
  assert.deepEqual(
    events.map((e) => e.status),
    ['pendingInit', 'running'],
  );
  childEvent('child', 'turn/completed', { turn: done });
  childEvent('child', 'turn/completed', { turn: done });
  assert.doesNotMatch(events.at(-1)?.message ?? '', /abcdef/);
  pair({ ...activity, kind: 'interacted', id: 'next' });
  childEvent('child', 'turn/started', { turn: active });
  childEvent('child', 'turn/started', { turn: { ...active, id: 'fresh' } });
  childEvent('child', 'turn/completed', { turn: done });
  childEvent('child', 'turn/completed', { turn: { ...done, id: 'fresh', status: 'failed' } });
  assert.deepEqual(
    events.map((e) => [e.itemId, e.status]),
    [
      ['spawn', 'pendingInit'],
      ['spawn', 'running'],
      ['spawn', 'completed'],
      ['next', 'running'],
      ['next', 'errored'],
    ],
  );
  await assert.rejects(stopChild('child', 'spawn'));
});
test('collab states require the exact sender, receiver and cycle, including wait responses', () => {
  const { pair, parentEvent, events } = setup();
  pair({ ...collab, senderThreadId: 'foreign' });
  pair({ ...collab, receiverThreadIds: ['root'] });
  parentEvent('item/started', { ...collab, status: 'inProgress', receiverThreadIds: ['foreign'] });
  parentEvent('item/completed', collab);
  assert.equal(events.length, 0);
  pair(collab);
  const wait = {
    ...collab,
    tool: 'wait',
    id: 'wait',
    agentsStates: { child: { status: 'completed', message: 'x'.repeat(2100) } },
  };
  parentEvent('item/started', { ...wait, id: 'late', status: 'inProgress' });
  parentEvent('item/started', {
    ...wait,
    id: 'empty',
    status: 'inProgress',
    receiverThreadIds: [],
  });
  parentEvent('item/completed', { ...wait, id: 'empty' });
  assert.equal(events.length, 1);
  pair(wait);
  pair({ ...collab, id: 'resume', tool: 'resumeAgent' });
  parentEvent('item/completed', { ...wait, id: 'late' });
  assert.deepEqual(
    events.map((e) => e.status),
    ['running', 'completed', 'running'],
  );
  assert.equal(events[1]?.message?.length, 2000);
});
test('interrupt confirms the same child turn; acknowledgements alone are insufficient', async () => {
  for (const post of ['completed', 'interrupted', 'inProgress']) {
    const { spawn, stopChild, calls, events } = setup([
      { thread: parent },
      { data: [active] },
      {},
      { data: [{ ...active, status: post }] },
    ]);
    spawn();
    await assert.rejects(stopChild('root', 'spawn'));
    await assert.rejects(stopChild('foreign', 'spawn'));
    await assert.rejects(stopChild('child', 'stale'));
    if (post === 'interrupted') await stopChild('child', 'spawn');
    else await assert.rejects(stopChild('child', 'spawn'));
    assert.deepEqual(
      calls.map((c) => c.method),
      ['thread/read', 'thread/turns/list', 'turn/interrupt', 'thread/turns/list'],
    );
    assert.deepEqual(calls[2]?.params, { threadId: 'child', turnId: 'childTurn' });
    assert.equal(events.at(-1)?.status, post === 'interrupted' ? 'interrupted' : 'running');
  }
});
test('a mismatched parent, source, cwd or in-progress turn never dispatches an interrupt', async () => {
  for (const [thread, turn] of [
    [{ ...parent, parentThreadId: 'wrong' }, active],
    [{ ...parent, cwd: '/foreign' }, active],
    [{ ...parent, source: 'cli' }, active],
    [parent, { ...active, id: 'other' }],
    [parent, { ...active, rootTurnId: 'old' }],
    [parent, { ...active, status: 'completed' }],
  ]) {
    const { spawn, stopChild, calls } = setup([{ thread }, { data: [turn] }]);
    spawn();
    await assert.rejects(stopChild('child', 'spawn'));
    assert.ok(!calls.some((c) => c.method === 'turn/interrupt'));
  }
});
