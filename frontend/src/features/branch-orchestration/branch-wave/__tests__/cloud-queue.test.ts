/**
 * @file 波次并发与补位回归。
 * @implementation 模拟八张任务卡，验证上限、验收、依赖与排队后变更。覆盖丢失的预填标签。
 * @updated 2027-01-02T14:10:50+08:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { missingPrefills, planCloudQueue } from '../cloud-queue';

test('queued tasks take free slots in order after verification', () => {
  const tasks = Array.from({ length: 8 }, (_, i) => ({
    id: String(i),
    updatedAt: 'v1',
    executor: 'cloud-web' as const,
    status: 'draft' as const,
    dependsOnTaskIds: [],
  }));
  const plan = (cards: Parameters<typeof planCloudQueue>[0], offset: number) =>
    planCloudQueue(cards, tasks.slice(offset), new Map(), { tabs: [], activeTabId: '' }, 6);
  assert.deepEqual(plan(tasks, 0).batch, tasks.slice(0, 6));
  const running = tasks.map((task, i) => ({
    ...task,
    status: i < 6 ? ('running' as const) : task.status,
  }));
  assert.equal(plan(running, 6).batch.length, 0);
  assert.deepEqual(
    plan(
      running.map((t, i) => (i === 0 ? { ...t, status: 'verified' } : t)),
      6,
    ).batch,
    tasks.slice(6, 7),
  );
  assert.deepEqual(
    plan(
      tasks.map((t, i) =>
        i === 6 ? { ...t, dependsOnTaskIds: ['0'] } : { ...t, updatedAt: 'v2' },
      ),
      6,
    ).batch,
    [],
  );
});

test('restore only missing, unsent Gemini drafts and count each once against the queue', () => {
  const tabId = 'aa75038b-9f6f-4043-b8fd-7c7c988fd290';
  const binding = {
    tabId,
    providerId: 'gemini-web',
    entryUrl: 'https://gemini.google.com/app',
    launchMode: 'prefill' as const,
    sessionKind: 'task' as const,
    repoConnected: false,
    turnCount: 0,
    maxTurns: 3,
  };
  const task = {
    id: 'T09',
    updatedAt: 'v1',
    status: 'prefilled' as const,
    executor: 'cloud-web' as const,
    cloudBinding: binding,
    dependsOnTaskIds: [],
  };
  const queue = missingPrefills([task], [], 'prefill');
  assert.deepEqual(queue, [{ id: 'T09', updatedAt: 'v1', restoreTabId: tabId }]);
  assert.deepEqual(missingPrefills([task], [], 'auto-send'), []);
  assert.deepEqual(missingPrefills([task], [{ id: tabId }], 'prefill'), []);
  for (const patch of [
    { turnCount: 1 },
    { sessionUrl: 'https://gemini.google.com/app/abcd' },
    { submissionUnconfirmed: true as const },
    { launchMode: 'auto-send' as const },
    { providerId: 'other' },
  ]) {
    assert.deepEqual(
      missingPrefills([{ ...task, cloudBinding: { ...binding, ...patch } }], [], 'prefill'),
      [],
    );
  }
  const plan = planCloudQueue([task], queue, new Map(), { tabs: [], activeTabId: null }, 1);
  assert.equal(plan.occupied, 0);
  assert.deepEqual(plan.batch, queue);
});
