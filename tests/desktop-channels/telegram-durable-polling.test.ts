/**
 * @file 验证 Telegram 轮询的持久准入与确认边界。
 * @implementation 用 Bot API 和运行时替身验证重放、退避、正文分类与控制边界。
 * @updated 2027-01-01T11:02:00-08:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import type { Update } from 'grammy/types';
import { ChannelServerClient } from '../../desktop/channels/server-client.mjs';
import { runTelegramPolling } from '../../desktop/channels/telegram/durable-polling.mjs';
import { TelegramAdapter } from '../../desktop/channels/telegram/adapter.mjs';
import {
  telegramControlFinishSchema,
  telegramControlSchema,
  telegramEnvelopeSchema,
  type TelegramEnvelope,
} from '../../shared/channels/telegram-lifecycle.js';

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

const human = { id: 2, is_bot: false, first_name: 'Tester' };
const privateMessage = {
  message_id: 42,
  date: 1_700_000_000,
  chat: { id: 2, type: 'private' },
  from: human,
} as const;

function callback(update_id: number, data: string) {
  return {
    update_id,
    callback_query: {
      id: String(update_id),
      from: human,
      message: privateMessage,
      chat_instance: 'fixture',
      data,
    },
  };
}

function adapterFixture(
  batch: readonly unknown[],
  overrides: Partial<
    NonNullable<ConstructorParameters<typeof TelegramAdapter>[0]['lifecycle']>
  > = {},
) {
  const polled = deferred();
  const offsets: (number | undefined)[] = [];
  const fixture = new TelegramAdapter({
    async fetch(input, init) {
      const method = String(input).split('/').at(-1);
      if (method === 'getMe') {
        return Response.json({
          ok: true,
          result: { id: 1, is_bot: true, first_name: 'Bot', username: 'fixture_bot' },
        });
      }
      if (method === 'getUpdates') {
        const { offset } = JSON.parse(String(init?.body));
        offsets.push(offset);
        if (offsets.length === 1) return Response.json({ ok: true, result: batch });
        polled.resolve();
        await delay(60_000, undefined, { signal: init?.signal ?? undefined });
      }
      return Response.json({ ok: true, result: true });
    },
    translate: (key) => key,
    lifecycle: {
      async connectTelegram() {},
      async admitTelegram() {
        return { paired: true };
      },
      async reserveTelegramControl() {
        return true;
      },
      async finishTelegramControl() {},
      async nextTelegramDelivery() {
        return [];
      },
      async claimTelegramDelivery() {
        return false;
      },
      async finishTelegramDelivery() {},
      async stopTelegram() {
        return false;
      },
      ...overrides,
    },
  });
  return {
    fixture,
    offsets,
    async pollThroughBatch() {
      const timer = new AbortController();
      try {
        await fixture.start('0:fixture');
        await Promise.race([
          polled.promise,
          delay(4000, undefined, { signal: timer.signal }).then(() => {
            assert.fail('Adapter did not confirm the batch');
          }),
        ]);
      } finally {
        timer.abort();
        await fixture.stop();
      }
    },
  };
}

test('control HTTP protocol preserves optional fields and validates the required release chat', async () => {
  const identity = { botId: '1', generation: '00112233-4455-4677-8899-aabbccddeeff' };
  const client = new ChannelServerClient(() => undefined);
  const calls: unknown[] = [];
  client.requestJson = async <T>(method: string, path: string, payload?: unknown): Promise<T> => {
    calls.push([method, path, JSON.parse(JSON.stringify(payload))]);
    throw new Error('fixture intercepted HTTP');
  };
  await assert.rejects(client.reserveTelegramControl(identity, 8), /fixture intercepted HTTP/u);
  await assert.rejects(
    client.reserveTelegramControl(identity, 9, '2', false),
    /fixture intercepted HTTP/u,
  );
  await assert.rejects(client.finishTelegramControl(identity, 9, '2'), /fixture intercepted HTTP/u);
  assert.deepEqual(calls, [
    ['POST', '/api/channels/telegram/control', { ...identity, updateId: 8 }],
    [
      'POST',
      '/api/channels/telegram/control',
      { ...identity, updateId: 9, chatId: '2', hold: false },
    ],
    ['POST', '/api/channels/telegram/finish-control', { ...identity, updateId: 9, chatId: '2' }],
  ]);
  assert.equal(
    telegramControlSchema.safeParse({ ...identity, updateId: 8, hold: 'true' }).success,
    false,
  );
  assert.equal(telegramControlFinishSchema.safeParse({ ...identity, updateId: 8 }).success, false);
  const legacyEnvelope = {
    updateId: 8,
    chatId: '2',
    senderId: '2',
    sourceMessageId: '42',
    privateChat: true,
    text: 'hello',
  };
  assert.deepEqual(telegramEnvelopeSchema.parse(legacyEnvelope), legacyEnvelope);
});

test('only ordinary private text is batchable; other admitted text keeps standalone admission', async () => {
  const text = 'hello';
  const textMessage = { ...privateMessage, text };
  const messages = [
    textMessage,
    { ...textMessage, entities: [{ type: 'bold', offset: 0, length: 5 }] },
    { ...textMessage, reply_to_message: privateMessage },
    { ...textMessage, external_reply: {} },
    { ...textMessage, quote: { text, position: 0 } },
    { ...textMessage, forward_origin: { type: 'user', sender_user: human } },
    { ...textMessage, is_automatic_forward: true },
    { ...textMessage, message_thread_id: 10 },
    { ...textMessage, is_topic_message: true },
    { ...textMessage, text: ' /unrecognized' },
    {
      ...textMessage,
      text: 'try /unrecognized',
      entities: [{ type: 'bot_command', offset: 4, length: 13 }],
    },
    { ...textMessage, photo: [] },
    { ...textMessage, rich_message: {} },
    { ...textMessage, chat: { id: -2, type: 'group' } },
    { ...textMessage, from: { ...human, id: 9 } },
    { ...textMessage, from: { ...human, is_bot: true } },
    { ...textMessage, text: '/new@other_bot' },
  ];
  const admitted: TelegramEnvelope[] = [];
  const { pollThroughBatch, offsets } = adapterFixture(
    messages.map((message, index) => ({ update_id: index + 1, message })),
    {
      async admitTelegram(_identity, envelope) {
        admitted.push(envelope);
        return { paired: true };
      },
    },
  );
  await pollThroughBatch();
  assert.deepEqual(
    admitted.map(({ updateId, batchable }) => [updateId, batchable]),
    messages.slice(0, 15).map((_, index) => [index + 1, index < 2]),
  );
  assert.equal(admitted[9]?.text, '/unrecognized');
  assert.deepEqual(
    admitted.slice(13).map(({ privateChat }) => privateChat),
    [false, false],
  );
  assert.deepEqual(offsets, [undefined, 18]);
});

test('commands, approval and ignored media close the chat boundary; only mutations hold it', async () => {
  const token = `${'a'.repeat(32)}.${'b'.repeat(22)}`;
  const events: unknown[][] = [];
  const { fixture, pollThroughBatch } = adapterFixture(
    [
      { update_id: 1, message: { ...privateMessage, text: '/new' } },
      {
        update_id: 2,
        message: {
          ...privateMessage,
          text: '/stop',
          entities: [{ type: 'bot_command', offset: 0, length: 5 }],
        },
      },
      { update_id: 3, message: { ...privateMessage, text: '/status' } },
      { update_id: 4, message: { ...privateMessage, text: '/projects' } },
      callback(5, 'at:l:8'),
      callback(6, 'at:p:demo'),
      callback(7, 'at:a'),
      callback(8, `ap:a:${token}`),
      { update_id: 9, message: { ...privateMessage, caption: '/new', photo: [] } },
      {
        update_id: 10,
        message: { ...privateMessage, photo: [], from: { ...human, is_bot: true } },
      },
      { update_id: 11, message: { ...privateMessage, photo: [], from: { ...human, id: 9 } } },
      {
        update_id: 12,
        message: { ...privateMessage, photo: [], chat: { id: 0, type: 'group' } },
      },
      {
        update_id: 13,
        message: { ...privateMessage, photo: [], chat: { id: -2, type: 'group' } },
      },
    ],
    {
      async reserveTelegramControl(_identity, updateId, chatId, hold) {
        events.push(['reserve', updateId, chatId, hold === true]);
        return true;
      },
      async finishTelegramControl(_identity, updateId, chatId) {
        events.push(['finish', updateId, chatId]);
      },
    },
  );
  fixture.onMessage(async ({ text, projectAction, approvalAction }) => {
    events.push(['handle', projectAction?.kind ?? approvalAction?.decision ?? text]);
  });
  await pollThroughBatch();
  assert.deepEqual(events, [
    ['reserve', 1, '2', true],
    ['handle', '/new'],
    ['finish', 1, '2'],
    ['reserve', 2, '2', true],
    ['handle', '/stop'],
    ['finish', 2, '2'],
    ['reserve', 3, '2', false],
    ['handle', '/status'],
    ['reserve', 4, '2', false],
    ['handle', '/projects'],
    ['reserve', 5, '2', false],
    ['handle', 'page'],
    ['reserve', 6, '2', true],
    ['handle', 'project'],
    ['finish', 6, '2'],
    ['reserve', 7, '2', true],
    ['handle', 'assistant'],
    ['finish', 7, '2'],
    ['reserve', 8, '2', false],
    ['handle', 'allow'],
    ['reserve', 9, '2', false],
    ['reserve', 13, '-2', false],
  ]);
});

for (const failure of ['reserve', 'finish'] as const) {
  test(`a failed ${failure} receipt prevents confirmation and replay releases without redoing the action`, async () => {
    let reserved = false;
    let finishAttempts = 0;
    let actions = 0;
    const { fixture, offsets, pollThroughBatch } = adapterFixture(
      [{ update_id: 10, message: { ...privateMessage, text: '/new' } }],
      {
        async reserveTelegramControl() {
          assert.deepEqual(offsets, [undefined]);
          if (reserved) return false;
          reserved = true;
          if (failure === 'reserve') throw new Error('lost reserve receipt');
          return true;
        },
        async finishTelegramControl() {
          assert.deepEqual(offsets, [undefined]);
          if (++finishAttempts === 1 && failure === 'finish')
            throw new Error('lost finish receipt');
        },
      },
    );
    fixture.onMessage(() => {
      actions++;
    });
    await pollThroughBatch();
    assert.deepEqual(offsets, [undefined, 11]);
    assert.equal(finishAttempts, failure === 'reserve' ? 1 : 2);
    assert.equal(actions, failure === 'reserve' ? 0 : 1);
  });
}
