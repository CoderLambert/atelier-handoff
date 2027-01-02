/**
 * @file 验证固定 Gemini 工作流的会话顺序、并发隔离、取消及定时释放。
 * @implementation 使用会话替身和 Node 测试时钟覆盖启动降速与恢复、失败、分支、有限循环和定时触发。
 * @updated 2027-01-01T11:02:00-08:00
 */
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { test } from 'node:test';
import { setImmediate } from 'node:timers/promises';
import type { CloudTurn } from '#shared/desktop/cloud-sessions.js';
import { AppError } from '#shared/errors.js';
import { GeminiWorkflowScheduler } from '#server/modules/cloud-sessions/gemini-workflow.js';

function deferred<T>() {
  let resolve: (value: T) => void = () => undefined;
  let reject: (reason: unknown) => void = () => undefined;
  const promise = new Promise<T>((onResolve, onReject) => {
    resolve = onResolve;
    reject = onReject;
  });
  return { promise, resolve, reject };
}

test('a sequence uses one session and stops before the next prompt on cancellation', async () => {
  const history: string[][] = [];
  const scheduler = new GeminiWorkflowScheduler({
    createSession() {
      const prompts: string[] = [];
      history.push(prompts);
      return {
        async ask(prompt, signal) {
          prompts.push(prompt);
          if (signal && prompt === 'hold') await once(signal, 'abort');
          return prompt.toUpperCase();
        },
      };
    },
  });

  assert.deepEqual(await scheduler.runSequence(['one', 'two']), ['ONE', 'TWO']);
  const abort = new AbortController();
  const pending = scheduler.runSequence(['hold', 'skipped'], abort.signal);
  const stopped = new Error('stopped');
  abort.abort(stopped);
  await assert.rejects(pending, (error) => error === stopped);
  await assert.rejects(
    scheduler.runSequence(['skipped'], abort.signal),
    (error) => error === stopped,
  );
  assert.deepEqual(await scheduler.runSequence([]), []);
  assert.deepEqual(history, [['one', 'two'], ['hold']]);
});

test('a batch bounds concurrent sessions and settles results in input order', async () => {
  const failure = new Error('turn failed');
  const started: string[] = [];
  const first = deferred<string>();
  const second = deferred<string>();
  const scheduler = new GeminiWorkflowScheduler({
    createSession() {
      return {
        async ask(prompt) {
          started.push(prompt);
          if (prompt === 'first') return first.promise;
          if (prompt === 'second') return second.promise;
          return prompt;
        },
      };
    },
  });

  const pending = scheduler.runBatch([['first'], ['second', 'skipped'], ['third']], {
    concurrency: 2,
    adaptive: false,
  });
  assert.deepEqual(started, ['first', 'second']);
  second.reject(failure);
  await setImmediate();
  assert.deepEqual(started, ['first', 'second', 'third']);
  first.resolve('first result');
  assert.deepEqual(await pending, [
    { status: 'fulfilled', value: ['first result'] },
    { status: 'rejected', reason: failure },
    { status: 'fulfilled', value: ['third'] },
  ]);
});

test(
  'a recovered startup slows future dispatch before its first reply and healthy starts restore pacing',
  { timeout: 2_000 },
  async (t) => {
    t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: 0 });
    t.mock.method(performance, 'now', () => Date.now());
    const first = deferred<string>();
    const readiness: NonNullable<CloudTurn['startup']> = {
      recovered: false,
      readyMs: 20,
      samples: [],
    };
    let firstStartup: NonNullable<CloudTurn['startup']> | undefined;
    let sessions = 0;
    const dispatches: Array<{ concurrency: number; staggerMs: number; at: number }> = [];
    const scheduler = new GeminiWorkflowScheduler({
      createSession() {
        const id = sessions++;
        return {
          ask: async (prompt) => (id === 0 ? first.promise : prompt),
          getHistory: () => [{ startup: id === 0 ? firstStartup : readiness }],
        };
      },
    });

    const pending = scheduler.runBatch([['first'], ['second'], ['third'], ['fourth']], {
      concurrency: 4,
      staggerMs: 100,
      onDispatch: ({ concurrency, staggerMs }) => {
        dispatches.push({ concurrency, staggerMs, at: Date.now() });
      },
    });
    firstStartup = { recovered: true, readyMs: 200, samples: [] };
    t.mock.timers.tick(100);
    await setImmediate();
    assert.equal(dispatches.length, 1);
    first.resolve('first');
    await setImmediate();

    t.mock.timers.tick(999);
    await setImmediate();
    assert.equal(dispatches.length, 1);
    t.mock.timers.tick(1);
    await setImmediate();
    t.mock.timers.tick(1_100);
    await setImmediate();
    t.mock.timers.tick(100);
    const results = await pending;
    assert.deepEqual(dispatches, [
      { concurrency: 2, staggerMs: 100, at: 0 },
      { concurrency: 1, staggerMs: 1_100, at: 1_100 },
      { concurrency: 1, staggerMs: 1_100, at: 2_200 },
      { concurrency: 2, staggerMs: 100, at: 2_300 },
    ]);
    assert.deepEqual(
      results.map((result) => result.status),
      ['fulfilled', 'fulfilled', 'fulfilled', 'fulfilled'],
    );
  },
);

test(
  'slow readiness and input control failures raise batch backoff without retrying a prompt',
  { timeout: 2_000 },
  async (t) => {
    t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: 0 });
    t.mock.method(performance, 'now', () => Date.now());
    const failure = new AppError('GEMINI_TURN_INCOMPLETE', 'Gemini turn failed', 409, false, {
      reason: 'input_control_unavailable',
    });
    const prompts: string[] = [];
    const delays: number[] = [];
    const scheduler = new GeminiWorkflowScheduler({
      createSession() {
        let startup: CloudTurn['startup'];
        return {
          async ask(prompt) {
            prompts.push(prompt);
            if (prompt === 'slow') startup = { recovered: false, readyMs: 8_000, samples: [] };
            if (prompt === 'failed') throw failure;
            return prompt;
          },
          getHistory: () => [{ startup }],
        };
      },
    });

    const pending = scheduler.runBatch([['slow'], ['failed', 'skipped'], ['next']], {
      onDispatch: ({ staggerMs }) => delays.push(staggerMs),
    });
    await setImmediate();
    t.mock.timers.tick(1_000);
    await setImmediate();
    t.mock.timers.tick(2_000);
    assert.deepEqual(await pending, [
      { status: 'fulfilled', value: ['slow'] },
      { status: 'rejected', reason: failure },
      { status: 'fulfilled', value: ['next'] },
    ]);
    assert.deepEqual(prompts, ['slow', 'failed', 'next']);
    assert.deepEqual(delays, [0, 1_000, 2_000]);
  },
);

test('disabled adaptation dispatches at the configured limit and never reads startup diagnostics', async () => {
  const gate = deferred<string>();
  const active: number[] = [];
  const scheduler = new GeminiWorkflowScheduler({
    createSession() {
      return {
        ask: async () => gate.promise,
        getHistory() {
          assert.fail('startup history should be ignored');
        },
      };
    },
  });
  const pending = scheduler.runBatch([['one'], ['two'], ['three']], {
    concurrency: 3,
    adaptive: false,
    onDispatch: (event) => {
      assert.equal(event.concurrency, 3);
      assert.equal(event.staggerMs, 0);
      active.push(event.active);
    },
  });
  assert.deepEqual(active, [1, 2, 3]);
  gate.resolve('done');
  assert.deepEqual(
    (await pending).map((result) => result.status),
    ['fulfilled', 'fulfilled', 'fulfilled'],
  );
});

test('an aborted staggered batch settles unstarted sequences without creating sessions', async () => {
  const abort = new AbortController();
  const started: number[] = [];
  const cleanup = deferred<void>();
  let closing = false;
  let settled = false;
  const scheduler = new GeminiWorkflowScheduler({
    createSession() {
      started.push(started.length);
      return {
        async ask(prompt, signal) {
          assert.strictEqual(signal, abort.signal);
          await once(abort.signal, 'abort');
          signal?.throwIfAborted();
          return prompt;
        },
        async close() {
          closing = true;
          await cleanup.promise;
        },
      };
    },
  });

  const pending = scheduler.runBatch([['first'], ['second'], ['third']], {
    concurrency: 3,
    staggerMs: 10_000,
    signal: abort.signal,
  });
  void pending.then(() => {
    settled = true;
  });
  assert.deepEqual(started, [0]);
  abort.abort();
  await setImmediate();
  assert.equal(closing, true);
  assert.equal(settled, false);
  cleanup.resolve();
  assert.deepEqual(await pending, [
    { status: 'rejected', reason: abort.signal.reason },
    { status: 'rejected', reason: abort.signal.reason },
    { status: 'rejected', reason: abort.signal.reason },
  ]);
  assert.deepEqual(started, [0]);
});

test('a failed turn preserves the original error if session cleanup also fails', async () => {
  const failure = new Error('turn failed');
  let closed = false;
  const scheduler = new GeminiWorkflowScheduler({
    createSession() {
      return {
        ask: async () => {
          throw failure;
        },
        close: async () => {
          closed = true;
          throw new Error('close failed');
        },
      };
    },
  });

  await assert.rejects(scheduler.runSequence(['try']), (error) => error === failure);
  assert.equal(closed, true);
});

test('a workflow follows caller-defined branches and visits each step at most once', async () => {
  const prompts: string[] = [];
  const scheduler = new GeminiWorkflowScheduler({
    createSession() {
      return {
        async ask(prompt) {
          prompts.push(prompt);
          return prompt === 'choose' ? 'approved' : 'done';
        },
      };
    },
  });

  assert.deepEqual(
    await scheduler.runWorkflow([
      { id: 'choice', prompt: 'choose', next: (reply) => (reply === 'approved' ? 'yes' : 'no') },
      { id: 'no', prompt: 'reject' },
      { id: 'yes', prompt: 'confirm' },
    ]),
    ['approved', 'done'],
  );
  assert.deepEqual(prompts, ['choose', 'confirm']);
  await assert.rejects(
    scheduler.runWorkflow([{ id: 'repeat', prompt: 'once', next: () => 'repeat' }]),
    /Unknown or repeated/,
  );
  assert.deepEqual(prompts, ['choose', 'confirm', 'once']);
});

test('a bounded loop returns on a match and reports exhaustion', async () => {
  const scheduler = new GeminiWorkflowScheduler({
    createSession() {
      const replies = ['pending', 'done'];
      return { ask: async () => replies.shift() ?? 'done' };
    },
  });

  const isDone = (reply: string) => reply === 'done';
  assert.deepEqual(await scheduler.runUntil('check', isDone, 3), {
    matched: true,
    replies: ['pending', 'done'],
  });
  assert.deepEqual(await scheduler.runUntil('check', isDone, 1), {
    matched: false,
    replies: ['pending'],
  });
  await assert.rejects(scheduler.runUntil('check', isDone, Infinity), RangeError);
});

test('scheduled workflows report failures, skip overlapping ticks, and stop idempotently', async (t) => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: new Date('2027-01-01T00:00:00Z') });
  const scheduler = new GeminiWorkflowScheduler({
    createSession() {
      throw new Error('session creation is unexpected');
    },
  });
  const failure = new Error('scheduled turn failed');
  const errors: unknown[] = [];
  const signals: AbortSignal[] = [];
  const job = scheduler.schedule(
    '* * * * * *',
    async (signal) => {
      signals.push(signal);
      if (signals.length === 1) throw failure;
      await once(signal, 'abort');
    },
    { timezone: 'UTC', onError: (error) => errors.push(error) },
  );
  t.after(job.stop);

  t.mock.timers.tick(1_000);
  await setImmediate();
  assert.deepEqual(errors, [failure]);
  t.mock.timers.tick(1_000);
  await setImmediate();
  assert.equal(signals.length, 2);
  t.mock.timers.tick(1_000);
  assert.equal(signals.length, 2);

  job.stop();
  job.stop();
  t.mock.timers.tick(1_000);
  await setImmediate();
  assert.equal(signals[1]?.aborted, true);
  assert.equal(signals.length, 2);
  assert.deepEqual(errors, [failure]);
});

test(
  'repeated unknown modes keep the batch serial until the delay returns to baseline',
  { timeout: 2000 },
  async (t) => {
    t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: 0 });
    t.mock.method(performance, 'now', () => Date.now());
    const events: number[][] = [];
    const scheduler = new GeminiWorkflowScheduler({
      createSession: () => ({
        async ask(prompt) {
          if (prompt === 'unknown')
            throw new AppError('GEMINI_TURN_INCOMPLETE', 'Unknown mode', 409, false, {
              reason: 'mode_unknown',
            });
          return prompt;
        },
      }),
    });
    const pending = scheduler.runBatch(
      ['unknown', 'unknown', 'a', 'b', 'c', 'd', 'e'].map((prompt) => [prompt]),
      {
        concurrency: 2,
        staggerMs: 10,
        onDispatch: ({ concurrency, staggerMs }) => events.push([concurrency, staggerMs]),
      },
    );
    for (const ms of [1010, 2010, 2010, 1010, 1010, 10]) {
      await setImmediate();
      t.mock.timers.tick(ms);
    }
    assert.equal((await pending).length, 7);
    assert.deepEqual(events, [
      [2, 10],
      [1, 1010],
      [1, 2010],
      [1, 2010],
      [1, 1010],
      [1, 1010],
      [2, 10],
    ]);
  },
);
