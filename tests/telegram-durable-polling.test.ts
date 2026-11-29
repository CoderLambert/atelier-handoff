/**
 * @file 验证 Telegram 轮询的持久准入与确认边界。
 * @implementation 用假 Bot API、持久回执替身和时钟注入覆盖重放、过期、退避及取消。
 * @updated 2026-11-30T02:04:20+08:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import type { Update } from 'grammy/types';
import { runTelegramPolling } from '../desktop/channels/telegram/durable-polling.mjs';

const hours = (count: number) => count * 60 * 60 * 1000;
const updates = (...ids: number[]): readonly Update[] => ids.map((update_id) => ({ update_id }));
const fatal = () => null;

function deferred() {
  let resolve = () => {};
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

/** A higher offset confirms all lower IDs as soon as the server receives it. */
function fakeTelegram(...ids: number[]) {
  const offsets: (number | undefined)[] = [];
  const outstanding = new Set(ids);
  return {
    offsets,
    outstanding,
    async fetch(offset: number | undefined): Promise<readonly Update[]> {
      offsets.push(offset);
      if (offset !== undefined) {
        for (const id of outstanding) {
          if (id < offset) outstanding.delete(id);
        }
      }
      return updates(...outstanding);
    },
  };
}

test('confirms only after the whole batch resolves, with max ID + 1, then omits the offset', async () => {
  const bot = fakeTelegram(12, 17, 14);
  const stop = new AbortController();
  const admissionStarted = deferred();
  const releaseAdmission = deferred();
  const polling = runTelegramPolling({
    signal: stop.signal,
    retryDelay: fatal,
    async fetchUpdates(offset, signal) {
      assert.equal(signal, stop.signal);
      const batch = await bot.fetch(offset);
      if (bot.offsets.length === 3) stop.abort();
      return batch;
    },
    async admitBatch(batch) {
      assert.deepEqual(batch, updates(12, 17, 14));
      admissionStarted.resolve();
      await releaseAdmission.promise;
    },
  });
  try {
    await Promise.race([
      admissionStarted.promise,
      polling.then(() => assert.fail('Polling ended before admission started')),
    ]);
    assert.deepEqual(bot.offsets, [undefined]);
    assert.deepEqual([...bot.outstanding], [12, 17, 14]);
  } finally {
    releaseAdmission.resolve();
    await polling;
  }
  assert.deepEqual(bot.offsets, [undefined, 18, undefined]);
  assert.equal(bot.outstanding.size, 0);
});

test('retries the same batch after both a failed commit and a lost commit receipt', async () => {
  const bot = fakeTelegram(4, 8);
  const stop = new AbortController();
  const failedCommit = new Error('commit rejected');
  const lostReceipt = new Error('commit reply lost');
  const durableIds = new Set<number>();
  const attempts: (readonly Update[])[] = [];
  const errors: unknown[] = [];
  const waits: number[] = [];
  await runTelegramPolling({
    signal: stop.signal,
    async fetchUpdates(offset) {
      if (offset !== undefined) assert.deepEqual([...durableIds], [4, 8]);
      const batch = await bot.fetch(offset);
      if (offset !== undefined) stop.abort();
      return batch;
    },
    async admitBatch(batch) {
      assert.deepEqual(bot.offsets, [undefined]);
      attempts.push(batch);
      if (attempts.length === 1) throw failedCommit;
      for (const item of batch) durableIds.add(item.update_id);
      if (attempts.length === 2) throw lostReceipt;
    },
    retryDelay(error) {
      assert.ok(error === failedCommit || error === lostReceipt);
      errors.push(error);
      return 25;
    },
    async waitForRetry(milliseconds, signal) {
      assert.equal(signal, stop.signal);
      waits.push(milliseconds);
    },
  });
  assert.deepEqual(bot.offsets, [undefined, 9]);
  assert.equal(bot.outstanding.size, 0);
  assert.deepEqual(errors, [failedCommit, lostReceipt]);
  assert.deepEqual(waits, [25, 25]);
  assert.equal(attempts.length, 3);
  assert.equal(attempts[1], attempts[0]);
  assert.equal(attempts[2], attempts[0]);
});

for (const committed of [false, true]) {
  test(`a fresh poll replays a batch interrupted ${committed ? 'after' : 'before'} commit`, async () => {
    const bot = fakeTelegram(41);
    const durableIds = new Set<number>();
    let insertions = 0;
    const persist = (batch: readonly Update[]) => {
      for (const { update_id } of batch) {
        if (!durableIds.has(update_id)) insertions++;
        durableIds.add(update_id);
      }
    };
    const failure = new Error('runtime connection closed');
    await assert.rejects(
      runTelegramPolling({
        signal: new AbortController().signal,
        fetchUpdates: bot.fetch,
        retryDelay: fatal,
        async admitBatch(batch) {
          if (committed) persist(batch);
          throw failure;
        },
      }),
      (error: unknown) => error === failure,
    );
    assert.deepEqual(bot.offsets, [undefined]);
    assert.deepEqual([...bot.outstanding], [41]);
    assert.equal(insertions, committed ? 1 : 0);

    const stop = new AbortController();
    await runTelegramPolling({
      signal: stop.signal,
      retryDelay: fatal,
      async fetchUpdates(offset) {
        const batch = await bot.fetch(offset);
        if (bot.offsets.length === 3) stop.abort();
        return batch;
      },
      async admitBatch(batch) {
        assert.deepEqual(batch, updates(41));
        persist(batch);
      },
    });
    assert.deepEqual(bot.offsets, [undefined, undefined, 42]);
    assert.equal(bot.outstanding.size, 0);
    assert.equal(insertions, 1);
  });
}

test('a transient poll failure retries a fresh offset, but a week of lost responses clears it', async () => {
  const bot = fakeTelegram(9000);
  const stop = new AbortController();
  const disconnected = new Error('unreachable before request reached Telegram');
  const offsets: (number | undefined)[] = [];
  const admitted: number[] = [];
  let time = 0;
  await runTelegramPolling({
    signal: stop.signal,
    now: () => time,
    async fetchUpdates(offset) {
      offsets.push(offset);
      if (offsets.length === 2 || offsets.length === 3) throw disconnected;
      const batch = await bot.fetch(offset);
      if (offsets.length === 5) stop.abort();
      return batch;
    },
    async admitBatch(batch) {
      admitted.push(...batch.map(({ update_id }) => update_id));
    },
    retryDelay(error) {
      assert.equal(error, disconnected);
      return 1000;
    },
    async waitForRetry(milliseconds) {
      assert.equal(milliseconds, 1000);
      if (offsets.length === 2) time += 1000;
      else {
        time += hours(24 * 7);
        bot.outstanding.clear(); // Telegram's retention window passed.
        bot.outstanding.add(3); // Telegram can choose a lower ID after idle.
      }
    },
  });
  assert.deepEqual(offsets, [undefined, 9001, 9001, undefined, 4]);
  assert.deepEqual(admitted, [9000, 3]);
  assert.equal(bot.outstanding.size, 0);
});

test('a lost confirmation response can replay the offset without losing the next batch', async () => {
  const bot = fakeTelegram(10);
  const stop = new AbortController();
  const lostReply = new Error('Telegram accepted the offset but the response was lost');
  const admitted: number[] = [];
  await runTelegramPolling({
    signal: stop.signal,
    async fetchUpdates(offset) {
      if (bot.offsets.length === 1) bot.outstanding.add(11);
      const batch = await bot.fetch(offset);
      if (bot.offsets.length === 2) {
        assert.deepEqual([...bot.outstanding], [11]);
        throw lostReply;
      }
      if (bot.offsets.length === 4) stop.abort();
      return batch;
    },
    async admitBatch(batch) {
      admitted.push(...batch.map(({ update_id }) => update_id));
    },
    retryDelay(error) {
      assert.equal(error, lostReply);
      return 0;
    },
    async waitForRetry() {},
  });
  assert.deepEqual(bot.offsets, [undefined, 11, 11, 12]);
  assert.deepEqual(admitted, [10, 11]);
  assert.equal(bot.outstanding.size, 0);
});

for (const phase of ['fetch', 'admission'] as const) {
  test(`a day spent waiting for ${phase} does not refresh the old offset`, async () => {
    const stop = new AbortController();
    const offsets: (number | undefined)[] = [];
    let time = 0;
    await runTelegramPolling({
      signal: stop.signal,
      now: () => time,
      retryDelay: fatal,
      async fetchUpdates(offset) {
        offsets.push(offset);
        if (offsets.length === 2) {
          stop.abort();
          return [];
        }
        if (phase === 'fetch') time += hours(24);
        return updates(500);
      },
      async admitBatch() {
        if (phase === 'admission') time += hours(24);
      },
    });
    assert.deepEqual(offsets, [undefined, undefined]);
  });
}

test('the caller decides that 429 waits and 409 propagates unchanged', async () => {
  const rateLimit = { code: 429, retryAfter: 5 };
  const conflict = { code: 409 };
  const offsets: (number | undefined)[] = [];
  const waits: number[] = [];
  await assert.rejects(
    runTelegramPolling({
      signal: new AbortController().signal,
      async fetchUpdates(offset) {
        offsets.push(offset);
        if (offsets.length === 1) throw rateLimit;
        throw conflict;
      },
      async admitBatch() {
        assert.fail('No batch arrived');
      },
      retryDelay: (error) => (error === rateLimit ? rateLimit.retryAfter * 1000 : null),
      async waitForRetry(milliseconds) {
        waits.push(milliseconds);
      },
    }),
    (error: unknown) => error === conflict,
  );
  assert.deepEqual(offsets, [undefined, undefined]);
  assert.deepEqual(waits, [5000]);
});

test('an invalid ID anywhere in a batch prevents admission and offset calculation', async () => {
  for (const id of [0, -1, 1.25, NaN, Infinity, Number.MAX_SAFE_INTEGER]) {
    const offsets: (number | undefined)[] = [];
    await assert.rejects(
      runTelegramPolling({
        signal: new AbortController().signal,
        async fetchUpdates(offset) {
          offsets.push(offset);
          return updates(21, id, 22);
        },
        async admitBatch() {
          assert.fail('Invalid batch was admitted');
        },
        retryDelay() {
          assert.fail('Unsafe IDs are not retried');
        },
      }),
      { name: 'RangeError', message: 'Invalid Telegram update ID for polling offset' },
    );
    assert.deepEqual(offsets, [undefined]);
  }
});

test('an already aborted signal never fetches', async () => {
  const stop = new AbortController();
  stop.abort();
  await runTelegramPolling({
    signal: stop.signal,
    retryDelay: fatal,
    async fetchUpdates() {
      assert.fail('Aborted poller fetched updates');
    },
    async admitBatch() {
      assert.fail('Aborted poller admitted updates');
    },
  });
});

for (const fetchRejects of [false, true]) {
  test(`aborting an active poll ignores its late ${fetchRejects ? 'error' : 'batch'}`, async () => {
    const stop = new AbortController();
    const reply = deferred();
    const offsets: (number | undefined)[] = [];
    const polling = runTelegramPolling({
      signal: stop.signal,
      async fetchUpdates(offset, signal) {
        offsets.push(offset);
        assert.equal(signal, stop.signal);
        await reply.promise;
        if (fetchRejects) throw signal.reason;
        return updates(1);
      },
      async admitBatch() {
        assert.fail('Late batch was admitted');
      },
      retryDelay() {
        assert.fail('Late failure was retried');
      },
    });
    stop.abort();
    reply.resolve();
    await polling;
    assert.deepEqual(offsets, [undefined]);
  });
}

test('aborting during admission allows the commit to finish without a final confirmation', async () => {
  const bot = fakeTelegram(99);
  const stop = new AbortController();
  const admissionStarted = deferred();
  const commit = deferred();
  const polling = runTelegramPolling({
    signal: stop.signal,
    fetchUpdates: bot.fetch,
    retryDelay: fatal,
    async admitBatch() {
      admissionStarted.resolve();
      await commit.promise;
    },
  });
  await Promise.race([
    admissionStarted.promise,
    polling.then(() => assert.fail('Polling ended before admission started')),
  ]);
  stop.abort();
  commit.resolve();
  await polling;
  assert.deepEqual(bot.offsets, [undefined]);
  assert.deepEqual([...bot.outstanding], [99]);
});

test('abort interrupts the default backoff without admitting again or confirming', async () => {
  const bot = fakeTelegram(7);
  const stop = new AbortController();
  const backoff = deferred();
  let attempts = 0;
  const polling = runTelegramPolling({
    signal: stop.signal,
    fetchUpdates: bot.fetch,
    async admitBatch() {
      attempts++;
      throw new Error('runtime unavailable');
    },
    retryDelay() {
      backoff.resolve();
      return hours(1);
    },
  });
  await Promise.race([
    backoff.promise,
    polling.then(() => assert.fail('Polling ended before retry backoff')),
  ]);
  stop.abort();
  await polling;
  assert.equal(attempts, 1);
  assert.deepEqual(bot.offsets, [undefined]);
  assert.deepEqual([...bot.outstanding], [7]);
});
