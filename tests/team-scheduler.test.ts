/**
 * @file 验证具名子任务的并行、写互斥、消息与恢复。
 * @implementation 使用受控执行器独立检查槽释放、线程身份、未确认消息与重启重放边界。
 * @updated 2027-01-02T00:00:00+08:00
 */
import assert from 'node:assert/strict';
import { setImmediate } from 'node:timers/promises';
import test from 'node:test';
import { TeamScheduler } from '#server/modules/runs/team/scheduler.js';
import type {
  TeamExecution,
  TeamExecutionResult,
  TeamSpawn,
  TeamTask,
} from '#server/modules/runs/team/scheduler-types.js';
import { maxTeamTasks } from '#server/modules/runs/team/scheduler-types.js';

const task = (id: string, extra?: Partial<TeamSpawn>): TeamSpawn => ({
  id,
  name: id,
  prompt: 'Perform ' + id,
  readOnly: true,
  ...extra,
});
const completed = { status: 'completed', result: 'verified' } as const;

function deferredOutcome() {
  let settle: (result: TeamExecutionResult) => void = () => undefined;
  const promise = new Promise<TeamExecutionResult>((resolve) => {
    settle = resolve;
  });
  return { promise, resolve: settle };
}

function fixture(options?: Partial<ConstructorParameters<typeof TeamScheduler>[0]>) {
  const executions: TeamExecution[] = [];
  const outcomes: ReturnType<typeof deferredOutcome>[] = [];
  const snapshots: TeamTask[] = [];
  const scheduler = new TeamScheduler({
    run(request) {
      executions.push(request);
      const outcome = deferredOutcome();
      outcomes.push(outcome);
      return outcome.promise;
    },
    onChange: (value) => snapshots.push(value),
    ...options,
  });
  return {
    scheduler,
    snapshots,
    executions,
    started: () => executions.map(({ task }) => task.id),
    finish(index: number, result: TeamExecutionResult = completed) {
      assert.ok(outcomes[index]);
      outcomes[index].resolve(result);
    },
  };
}

test('readers overlap and an independent stop keeps its slot until executor cleanup', async () => {
  const f = fixture({ concurrency: 2 });
  f.scheduler.spawn(task('a'));
  f.scheduler.spawn(task('b'));
  f.scheduler.spawn(task('c'));
  await setImmediate();
  assert.deepEqual(f.started(), ['a', 'b']);
  f.scheduler.stop('a');
  assert.equal(f.executions[0]?.signal.aborted, true);
  assert.equal(f.executions[1]?.signal.aborted, false);
  await setImmediate();
  assert.deepEqual(f.started(), ['a', 'b']);
  f.finish(0);
  await setImmediate();
  assert.deepEqual(f.started(), ['a', 'b', 'c']);
  f.finish(1);
  f.finish(2);
  const states = await f.scheduler.wait();
  assert.deepEqual(
    states.map((item) => item.status),
    ['stopped', 'completed', 'completed'],
  );
  assert.equal(states[0]?.result, undefined);
  await f.scheduler.close();
});

test('all writes serialize and dependent checks wait for successful prerequisites', async () => {
  const f = fixture();
  f.scheduler.spawn(task('a', { readOnly: false, writes: ['same.ts'] }));
  f.scheduler.spawn(task('b', { readOnly: false, writes: ['other.ts'] }));
  f.scheduler.spawn(task('test', { dependsOn: ['a', 'b'] }));
  f.scheduler.spawn(task('read'));
  await setImmediate();
  assert.deepEqual(f.started(), ['a', 'read']);
  f.finish(0);
  await setImmediate();
  assert.deepEqual(f.started(), ['a', 'read', 'b']);
  f.finish(1);
  f.finish(2, { status: 'failed' });
  const states = await f.scheduler.wait();
  assert.deepEqual(
    states.map((item) => item.status),
    ['completed', 'failed', 'blocked', 'completed'],
  );
  assert.equal(states[2]?.startedAt, undefined);
  await f.scheduler.close();
});

test('message dedupe, live steering and a subsequent turn preserve the exact original thread', async () => {
  const f = fixture();
  f.scheduler.spawn(task('a'));
  f.scheduler.spawn(task('b'));
  await setImmediate();
  const [a, b] = f.executions;
  assert.ok(a && b);
  a.onThread('original');
  const bMessage = b.receive();
  const correction = { id: 'correction', text: 'Check timeout too' };
  f.scheduler.send('a', correction);
  f.scheduler.send('a', correction);
  assert.throws(
    () => f.scheduler.send('a', { ...correction, text: 'different' }),
    /different input/,
  );
  assert.deepEqual(await a.receive(), correction);
  a.acknowledge(correction.id);
  f.finish(0);
  f.finish(1);
  assert.equal(await bMessage, undefined);
  const [first] = await f.scheduler.wait(['a']);
  assert.equal(first?.messages[0]?.status, 'acknowledged');

  f.scheduler.send('a', { id: 'follow-up', text: 'Explain the first result' });
  await setImmediate();
  const next = f.executions[2];
  assert.ok(next);
  assert.equal(next.task.nativeThreadId, 'original');
  assert.equal(next.task.turn, 2);
  assert.equal(next.prompt, 'Explain the first result');
  assert.equal(next.inputMessageId, 'follow-up');
  next.acknowledge('follow-up');
  f.finish(2, { ...completed, nativeThreadId: 'wrong-thread' });
  const [last] = await f.scheduler.wait(['a']);
  assert.equal(last?.status, 'failed');
  assert.equal(last?.nativeThreadId, 'original');
  assert.equal(last?.result, undefined);
  await f.scheduler.close();
});

test('a collected turn frees its slot before an immediate original-thread follow-up', async () => {
  const f = fixture({ concurrency: 1, queueLimit: 0 });
  f.scheduler.spawn(task('reader'));
  await setImmediate();
  f.executions[0]?.onThread('stable');
  f.finish(0);
  await f.scheduler.wait();
  f.scheduler.send('reader', { id: 'more', text: 'More evidence' });
  await setImmediate();
  assert.equal(f.executions[1]?.task.nativeThreadId, 'stable');
  f.executions[1]?.acknowledge('more');
  f.finish(1);
  assert.equal((await f.scheduler.wait())[0]?.status, 'completed');
  await f.scheduler.close();
});

test('unacknowledged delivery remains uncertain even after an SDK success', async () => {
  const f = fixture();
  f.scheduler.spawn(task('a'));
  await setImmediate();
  const [a] = f.executions;
  assert.ok(a);
  f.scheduler.send('a', { id: 'steer', text: 'Check a second route' });
  f.scheduler.send('a', { id: 'queued', text: 'Then check a third route' });
  assert.equal((await a.receive())?.id, 'steer');
  f.finish(0);
  const [result] = await f.scheduler.wait();
  assert.equal(result?.status, 'interrupted');
  assert.deepEqual(
    result?.messages.map(({ status }) => status),
    ['unconfirmed', 'undelivered'],
  );
  assert.throws(() => f.scheduler.resume('a'), /safely restarted/);
  await f.scheduler.close();
});

test('only confirmed safe read-only attempts retry and recovered jobs stay paused', async () => {
  const f = fixture({ concurrency: 1 });
  f.scheduler.spawn(task('writer', { readOnly: false }));
  const queued = f.scheduler.spawn(task('queued'));
  await setImmediate();
  const running = f.scheduler.list()[0];
  assert.ok(running);
  const recovered = fixture({ restored: [running, queued] });
  await setImmediate();
  assert.deepEqual(recovered.started(), []);
  assert.deepEqual(
    recovered.scheduler.list().map(({ status }) => status),
    ['interrupted', 'interrupted'],
  );
  assert.throws(() => recovered.scheduler.resume('writer'), /safely restarted/);
  recovered.scheduler.resume('queued');
  await setImmediate();
  recovered.finish(0, { status: 'interrupted', retryable: true });
  await setImmediate();
  assert.deepEqual(recovered.started(), ['queued', 'queued']);
  recovered.finish(1);
  assert.equal((await recovered.scheduler.wait(['queued']))[0]?.attempt, 2);
  await recovered.scheduler.close();
  f.finish(0, { status: 'interrupted', retryable: true });
  await setImmediate();
  assert.deepEqual(f.started(), ['writer', 'queued']);
  f.finish(1);
  await f.scheduler.close();
});

test('bounded admission, cancellable wait, independent close and shutdown of unstarted jobs', async () => {
  const f = fixture({ concurrency: 1, queueLimit: 1 });
  f.scheduler.spawn(task('a'));
  f.scheduler.spawn(task('b'));
  assert.equal(f.scheduler.spawn(task('b')).id, 'b');
  assert.throws(() => f.scheduler.spawn(task('b', { prompt: 'different' })), /different input/);
  assert.throws(() => f.scheduler.spawn(task('c')), /queue is full/);
  await setImmediate();
  const cancel = new AbortController();
  const wait = f.scheduler.wait(['a'], cancel.signal);
  cancel.abort();
  await assert.rejects(wait, { name: 'AbortError' });
  f.scheduler.closeAgent('a');
  assert.throws(() => f.scheduler.send('a', { id: 'a', text: 'Follow-up' }), /closed/);
  const close = f.scheduler.close();
  f.finish(0);
  const result = await close;
  assert.deepEqual(
    result.map(({ status }) => status),
    ['stopped', 'stopped'],
  );
  assert.equal(result[0]?.closed, true);
  assert.equal(result[1]?.startedAt, undefined);
  assert.deepEqual(f.started(), ['a']);
});

test('closed tasks free retained capacity while their original IDs remain idempotent', async () => {
  const archived = new Map<string, TeamTask>();
  const f = fixture({
    archiveClosed: (task) => archived.set(task.id, task),
    readArchived: (id) => archived.get(id),
  });
  for (let index = 0; index < maxTeamTasks; index += 1) {
    const id = String(index);
    f.scheduler.spawn(task(id));
    f.scheduler.closeAgent(id);
  }
  f.scheduler.spawn(task('replacement'));
  assert.equal(f.scheduler.list().length, maxTeamTasks);
  assert.equal(archived.get('0')?.closed, true);
  assert.equal(f.scheduler.spawn(task('0')).status, 'stopped');
  assert.throws(() => f.scheduler.spawn(task('0', { prompt: 'different' })), /different input/);
  await f.scheduler.close();
});

test('an explicit null attempt deadline leaves manual stopping available', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const unlimited = fixture({ attemptTimeoutMs: null });
  const timed = fixture({ attemptTimeoutMs: 10 });
  unlimited.scheduler.spawn(task('unlimited'));
  timed.scheduler.spawn(task('timed'));
  await setImmediate();
  t.mock.timers.tick(60 * 60_000);
  assert.equal(unlimited.scheduler.list()[0]?.status, 'running');
  assert.equal(unlimited.executions[0]?.signal.aborted, false);
  assert.equal(timed.scheduler.list()[0]?.error, 'TEAM_TIMEOUT');
  assert.equal(timed.executions[0]?.signal.aborted, true);
  unlimited.scheduler.stop('unlimited');
  assert.equal(unlimited.executions[0]?.signal.aborted, true);
  unlimited.finish(0);
  timed.finish(0);
  await unlimited.scheduler.close();
  await timed.scheduler.close();
});
