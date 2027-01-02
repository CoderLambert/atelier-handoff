/**
 * @file 波次并发与补位回归。
 * @implementation 模拟八张任务卡，验证上限、验收、依赖与排队后变更。
 * @updated 2027-01-02T13:20:29+08:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { planCloudQueue } from '../cloud-queue';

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
