/**
 * @file 验证 Telegram 回复分片的领取、投递回执和代次隔离。
 * @implementation 用运行时与 Bot API 替身、受控 Promise 和取消信号注入断点。
 * @updated 2026-11-30T02:11:00+08:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { GrammyError, HttpError } from 'grammy/web';
import { ChannelRuntimeError } from '../desktop/channels/runtime-error.mjs';
import {
  runTelegramDelivery,
  type TelegramDeliveryClient,
} from '../desktop/channels/telegram/delivery.mjs';
import {
  telegramDeliveryResultSchema,
  type TelegramDeliveryOffer,
  type TelegramDeliveryRequest,
  type TelegramDeliveryResult,
  type TelegramTransport,
} from '../shared/telegram-lifecycle.js';

const identity: TelegramTransport = {
  botId: '42',
  generation: '9dc9c486-7315-4af0-bf59-04ffb74cf363',
};
const first: TelegramDeliveryOffer = {
  id: 'a86229e6-5e07-4c65-9d95-ae2626964722',
  chatId: '10',
  sourceMessageId: '13',
  part: -1,
  text: 'Queued',
};
const second: TelegramDeliveryOffer = { ...first, part: 0, text: 'Answer' };
const third: TelegramDeliveryOffer = { ...first, part: 1, text: 'Answer continued' };
const request = ({ id, part }: TelegramDeliveryOffer) => ({ ...identity, id, part });
const bounded = { timeout: 2000 };

function deferred<T>() {
  let resolve: (value: T) => void = () => {};
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

function botError(errorCode: number, retryAfter?: number) {
  return new GrammyError(
    'sendMessage failed',
    {
      ok: false,
      error_code: errorCode,
      description: 'Fixture error',
      parameters: retryAfter === undefined ? undefined : { retry_after: retryAfter },
    },
    'sendMessage',
    {},
  );
}

test(
  'offers are claimed and finished one at a time; denied claims are not sent',
  bounded,
  async () => {
    const stop = new AbortController();
    const finishStarted = deferred<void>();
    const finishGate = deferred<void>();
    const events: unknown[] = [];
    const worker = runTelegramDelivery({
      identity,
      signal: stop.signal,
      client: {
        async nextTelegramDelivery(input) {
          events.push(['poll', input]);
          return [first, second, third];
        },
        async claimTelegramDelivery(input) {
          events.push(['claim', input]);
          return input.part !== second.part;
        },
        async finishTelegramDelivery(input) {
          events.push(['finish', input]);
          if (input.part === first.part) {
            finishStarted.resolve();
            await finishGate.promise;
          }
        },
      },
      async send(offer) {
        events.push(['send', offer]);
        return '501';
      },
      async wait(_milliseconds, signal) {
        events.push(['wait', signal]);
        stop.abort();
      },
    });
    const prefix = [
      ['poll', identity],
      ['claim', request(first)],
      ['send', first],
      ['finish', { ...request(first), outcome: 'sent', messageId: '501' }],
    ];
    try {
      await Promise.race([
        finishStarted.promise,
        worker.then(() => assert.fail('Worker stopped before finish')),
      ]);
      assert.deepEqual(events, prefix);
    } finally {
      finishGate.resolve();
      await worker;
    }
    assert.deepEqual(events, [
      ...prefix,
      ['claim', request(second)],
      ['claim', request(third)],
      ['send', third],
      ['finish', { ...request(third), outcome: 'sent', messageId: '501' }],
      ['wait', stop.signal],
    ]);
  },
);

test('reports only definitive Bot API rejections as suppressed or retryable', bounded, async () => {
  const cases = [
    { error: botError(429, 7), result: { outcome: 'retry', retryAfterMs: 7000 } },
    { error: botError(429), result: { outcome: 'retry', retryAfterMs: 1000 } },
    { error: botError(429, 7200), result: { outcome: 'retry', retryAfterMs: 3600000 } },
    { error: botError(400), result: { outcome: 'suppressed' } },
    { error: botError(403), result: { outcome: 'suppressed' } },
    { error: botError(503), result: { outcome: 'unknown' } },
    { error: new HttpError('Network failure', { status: 429 }), result: { outcome: 'unknown' } },
    { error: { error_code: 429, parameters: { retry_after: 7 } }, result: { outcome: 'unknown' } },
    { error: new Error('Telegram send receipt lost'), result: { outcome: 'unknown' } },
    { error: null, result: { outcome: 'unknown' } }, // The apparent success lacked a usable ID.
  ];
  const stop = new AbortController();
  const offers = cases.map((_, part) => ({ ...first, part }));
  const attempts: number[] = [];
  const finished: TelegramDeliveryResult[] = [];
  const waits: number[] = [];
  let polls = 0;
  await runTelegramDelivery({
    identity,
    signal: stop.signal,
    client: {
      async nextTelegramDelivery() {
        polls++;
        return offers.slice(finished.length);
      },
      async claimTelegramDelivery() {
        return true;
      },
      async finishTelegramDelivery(input) {
        finished.push(input);
      },
    },
    async send({ part }) {
      attempts.push(part);
      const entry = cases[part];
      if (entry?.error) throw entry.error;
      return '';
    },
    async wait(milliseconds) {
      waits.push(milliseconds);
      assert.ok(waits.length <= cases.length, 'Worker failed to advance after waiting');
      if (finished.length === offers.length) stop.abort();
    },
  });
  assert.equal(polls, 4);
  assert.deepEqual(waits, [7000, 1000, 3600000, 250]);
  assert.deepEqual(
    attempts,
    offers.map(({ part }) => part),
  );
  assert.deepEqual(
    finished.map((input) => telegramDeliveryResultSchema.parse(input)),
    cases.map(({ result }, part) => ({ ...request({ ...first, part }), ...result })),
  );
});

test(
  'a lost finish receipt still honors the Bot cooldown before polling again',
  bounded,
  async () => {
    const stop = new AbortController();
    const finished: TelegramDeliveryResult[] = [];
    const attempts: TelegramDeliveryOffer[] = [];
    const waits: number[] = [];
    await runTelegramDelivery({
      identity,
      signal: stop.signal,
      client: {
        async nextTelegramDelivery() {
          return [first, second];
        },
        async claimTelegramDelivery() {
          return true;
        },
        async finishTelegramDelivery(result) {
          finished.push(result);
          throw new Error('Finish receipt lost');
        },
      },
      async send(offer) {
        attempts.push(offer);
        throw botError(429, 7);
      },
      async wait(milliseconds, signal) {
        assert.equal(signal, stop.signal);
        waits.push(milliseconds);
        stop.abort();
      },
    });
    assert.deepEqual(finished, [{ ...request(first), outcome: 'retry', retryAfterMs: 7000 }]);
    assert.deepEqual(attempts, [first]);
    assert.deepEqual(waits, [7000]);
  },
);

for (const failedAt of ['claim', 'finish'] as const) {
  test(
    `a lost runtime ${failedAt} receipt discards the batch and re-polls without replaying the send`,
    bounded,
    async () => {
      const stop = new AbortController();
      const events: string[] = [];
      let polls = 0;
      await runTelegramDelivery({
        identity,
        signal: stop.signal,
        client: {
          async nextTelegramDelivery() {
            events.push('poll');
            polls++;
            if (polls === 1) throw new Error('Runtime offline');
            if (polls === 2) return [first, second];
            return [third];
          },
          async claimTelegramDelivery({ part }) {
            events.push(`claim:${part}`);
            if (part === first.part && failedAt === 'claim') throw new Error('Claim receipt lost');
            return true;
          },
          async finishTelegramDelivery({ part, outcome }) {
            events.push(`finish:${part}:${outcome}`);
            if (part === first.part) throw new Error('Finish receipt lost');
          },
        },
        async send({ part }) {
          events.push(`send:${part}`);
          return '502';
        },
        async wait(milliseconds) {
          events.push(`wait:${milliseconds}`);
          if (polls >= 3) stop.abort();
        },
      });
      assert.deepEqual(events, [
        'poll',
        'wait:1000',
        'poll',
        'claim:-1',
        ...(failedAt === 'claim' ? [] : ['send:-1', 'finish:-1:sent']),
        'wait:1000',
        'poll',
        'claim:1',
        'send:1',
        'finish:1:sent',
        'wait:250',
      ]);
    },
  );
}

test('an old generation stops at the runtime fence instead of reconnecting', bounded, async () => {
  let polls = 0;
  const claims: TelegramDeliveryRequest[] = [];
  await runTelegramDelivery({
    identity,
    signal: new AbortController().signal,
    client: {
      async nextTelegramDelivery() {
        polls++;
        return [first, second];
      },
      async claimTelegramDelivery(input) {
        claims.push(input);
        throw new ChannelRuntimeError('Transport retired', 'TELEGRAM_TRANSPORT_CHANGED');
      },
      async finishTelegramDelivery() {
        assert.fail('Stale claim was completed');
      },
    },
    async send() {
      assert.fail('Stale claim was sent');
    },
    async wait() {
      assert.fail('Stale worker tried to reconnect');
    },
  });
  assert.equal(polls, 1);
  assert.deepEqual(claims, [request(first)]);
});

for (const phase of ['poll', 'claim', 'send'] as const) {
  test(`an abort during ${phase} prevents further work after the response`, bounded, async () => {
    const stop = new AbortController();
    const entered = deferred<void>();
    const release = deferred<void>();
    const events: string[] = [];
    async function step(name: string): Promise<void> {
      events.push(name);
      if (name === phase) {
        entered.resolve();
        await release.promise;
      }
    }
    const worker = runTelegramDelivery({
      identity,
      signal: stop.signal,
      client: {
        async nextTelegramDelivery() {
          await step('poll');
          return [first, second];
        },
        async claimTelegramDelivery() {
          await step('claim');
          return true;
        },
        async finishTelegramDelivery() {
          await step('finish');
        },
      },
      async send() {
        await step('send');
        return '503';
      },
      async wait() {
        await step('wait');
      },
    });
    try {
      await Promise.race([entered.promise, worker.then(() => assert.fail('Worker stopped early'))]);
    } finally {
      stop.abort();
      release.resolve();
      await worker;
    }
    assert.deepEqual(
      events,
      ['poll', 'claim', 'send'].slice(0, ['poll', 'claim', 'send'].indexOf(phase) + 1),
    );
  });
}

test('aborting an idle worker interrupts the default poll delay', bounded, async () => {
  const polled = deferred<void>();
  const stop = new AbortController();
  let polls = 0;
  const worker = runTelegramDelivery({
    identity,
    signal: stop.signal,
    client: {
      async nextTelegramDelivery() {
        polls++;
        polled.resolve();
        return [];
      },
      async claimTelegramDelivery() {
        return false;
      },
      async finishTelegramDelivery() {},
    },
    async send() {
      assert.fail('No offers were returned');
    },
  });
  await polled.promise;
  await new Promise<void>((resolve) => setImmediate(resolve));
  stop.abort();
  await worker;
  assert.equal(polls, 1);
});
