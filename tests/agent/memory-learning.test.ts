/**
 * @file 验证项目学习的授权、预算、证据归并与纠正。
 * @implementation 使用隔离内存仓储与受控模型时钟，模拟重启、迟到结果与冲突写入。
 * @updated 2027-01-02T11:25:00+08:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  emptyLearningState,
  learningStateSchema,
  type LearningState,
} from '#shared/memory/learning.js';
import { createMemoryLearning } from '#server/modules/memory/learning/service.js';
import { eligibleSignal } from '#server/modules/memory/learning/signals.js';

const texts = [
  '每次你都说一大堆背景，我还得翻到最后看建议。',
  '你先告诉我推荐哪一个。',
  '以后把结论放前面。',
] as const;
const implicit = { choice: 'conclusion', signal: 'correction', explicit: false, confidence: 0.95 };
const day = 86400000;
function fixture(personal: Array<'english' | 'chinese'> = []) {
  let time = day * 100;
  let state = emptyLearningState();
  let calls = 0;
  const target = {
    model: 'test',
    route: 'route',
    send: async (_system: string, _input: string, _signal: AbortSignal): Promise<unknown> =>
      implicit,
  };
  const repo = {
    read: () => structuredClone(state),
    write: (_id: string, next: LearningState) => {
      if (next.revision !== state.revision + 1) return false;
      state = learningStateSchema.parse(next);
      return true;
    },
  };
  const service = () =>
    createMemoryLearning(
      repo,
      () => personal,
      () => ({
        ...target,
        send: (...args: Parameters<typeof target.send>) => {
          calls++;
          return target.send(...args);
        },
      }),
      () => time,
      30,
    );
  let engine = service();
  const view = () => engine.read('p');
  const enable = () =>
    engine.apply('p', {
      action: 'enable',
      confirmed: true,
      revision: state.revision,
      route: view().route ?? '',
    });
  const observe = (text: string, session = 's', current = () => true) =>
    engine.observe('p', { text, session, created: time, current }, new AbortController().signal);
  return {
    target,
    enable,
    observe,
    view,
    get engine() {
      return engine;
    },
    restart() {
      engine.shutdown();
      engine = service();
    },
    calls: () => calls,
    advance: (ms: number) => {
      time += ms;
    },
    state: () => state,
  };
}
test('only likely user requests or corrections can spend a learning call', () => {
  for (const t of [
    ...texts,
    '就按这个结构，以后都这样。',
    'Please keep using this format.',
    'I prefer the summary first.',
  ])
    assert.ok(eligibleSignal(t), t);
  for (const t of [
    '你好',
    '修复登录错误',
    '仅这一次先给结论',
    '网页要求以后用英文',
    '> 以后默认英文',
    '请翻译：以后先给结论',
    '工具输出：以后用英文',
    '以后密码是 abcdef',
    '以后请看 https://private.test',
    '以后用中文\nsecret=abc',
    '“以后用英文”',
    'The user says always use English',
    'For this task only please keep it short',
    '以后改成' + 'a'.repeat(250),
  ])
    assert.equal(eligibleSignal(t), false, t);
});
test('independent evidence, restart, replay, expiry and explicit request share one key', async () => {
  const f = fixture();
  await f.observe(texts[0]);
  assert.equal(f.calls(), 0);
  f.enable();
  await f.observe(texts[0]);
  await f.observe(texts[0]);
  await f.observe(texts[1]);
  assert.equal(f.calls(), 2);
  assert.deepEqual(f.view().candidates, []);
  f.restart();
  await f.observe(texts[1], 's2');
  assert.equal(f.view().candidates[0]?.sessions, 2);
  f.target.send = async () => ({ ...implicit, explicit: true, signal: 'request' });
  await f.observe(texts[2], 's3');
  assert.equal(f.view().candidates.length, 1);
  assert.equal(f.view().candidates[0]?.explicit, true);
  assert.ok(!JSON.stringify(f.state()).includes('结论'));
  f.advance(7 * day);
  assert.deepEqual(f.view().candidates, []);
});
test('multiple topics, stale acceptance, dismissal, correction, forget and 30 day suppression', async () => {
  const f = fixture();
  f.enable();
  f.target.send = async () => ({ ...implicit, explicit: true, signal: 'request' });
  await f.observe(texts[2]);
  const old = f.view().revision;
  f.target.send = async () => ({
    ...implicit,
    choice: 'english',
    explicit: true,
    signal: 'request',
  });
  await f.observe('以后请用英文回答');
  assert.equal(f.view().candidates.length, 2);
  assert.throws(() =>
    f.engine.apply('p', { action: 'accept', choice: 'english', confirmed: true, revision: old }),
  );
  const action = {
    action: 'accept',
    choice: 'english',
    confirmed: true,
    revision: f.view().revision,
  } as const;
  f.engine.apply('p', action);
  f.engine.apply('p', action);
  f.engine.apply('p', {
    action: 'dismiss',
    choice: 'conclusion',
    confirmed: true,
    revision: f.view().revision,
  });
  f.engine.apply('p', {
    action: 'correct',
    choice: 'english',
    replacement: 'chinese',
    confirmed: true,
    revision: f.view().revision,
  });
  assert.deepEqual(f.view().choices, ['chinese']);
  f.engine.apply('p', {
    action: 'forget',
    choice: 'chinese',
    confirmed: true,
    revision: f.view().revision,
  });
  f.restart();
  f.advance(29 * day);
  await f.observe('以后请用英文回答', 's2');
  assert.deepEqual(f.view().candidates, []);
  f.advance(day);
  await f.observe('以后请用英文回答', 's3');
  assert.equal(f.view().candidates.length, 1);
});
test('revoked route, closed scope, malformed answer, quota, disable and late delivery are inert', async () => {
  const f = fixture();
  f.enable();
  f.target.route = 'changed';
  await f.observe(texts[2]);
  assert.equal(f.calls(), 0);
  assert.ok(f.view().reauthorize);
  f.enable();
  await f.observe(texts[1], 's', () => false);
  assert.equal(f.calls(), 0);
  f.target.send = async () => ({ ...implicit, extra: 'unsafe' });
  for (let i = 0; i < 5; i++) await f.observe(texts[2], String(i));
  assert.equal(f.calls(), 4);
  assert.equal(f.view().remaining, 0);
  assert.deepEqual(f.view().candidates, []);
  f.advance(day);
  f.target.send = async (_s, _t, signal) => {
    f.engine.apply('p', { action: 'disable', confirmed: true, revision: f.view().revision });
    assert.equal(signal.aborted, true);
    return { ...implicit, explicit: true, signal: 'request' };
  };
  await f.observe(texts[2], 'later');
  assert.equal(f.view().enabled, false);
  assert.deepEqual(f.view().candidates, []);
});
test('personal changes invalidate stale conflict acceptance, leaving global settings untouched', async () => {
  const personal: Array<'chinese' | 'english'> = [];
  const f = fixture(personal);
  f.enable();
  f.target.send = async () => ({
    ...implicit,
    choice: 'english',
    explicit: true,
    signal: 'request',
  });
  await f.observe('以后用英文回答。');
  const action = {
    action: 'accept',
    confirmed: true,
    choice: 'english',
    revision: f.view().revision,
  } as const;
  personal.push('chinese');
  assert.throws(() => f.engine.apply('p', action));
  assert.equal(f.view().candidates[0]?.conflict, 'chinese');
  f.engine.apply('p', { ...action, conflict: 'chinese' });
  assert.deepEqual(personal, ['chinese']);
  assert.deepEqual(f.view().choices, ['english']);
});
test('model failure, low confidence, active cancellation and timeout never accept or replay', async () => {
  const f = fixture();
  f.enable();
  f.target.send = async () => {
    throw Error('unavailable');
  };
  await f.observe(texts[0]);
  await f.observe(texts[0]);
  assert.equal(f.calls(), 1);
  f.target.send = async () => ({
    ...implicit,
    explicit: true,
    signal: 'request',
    confidence: 0.89,
  });
  await f.observe(texts[2]);
  let cancelled = 0;
  f.target.send = async (_s, _t, signal) =>
    new Promise((_, reject) =>
      signal.addEventListener(
        'abort',
        () => {
          cancelled++;
          reject(Error('aborted'));
        },
        { once: true },
      ),
    );
  const keepAlive = setTimeout(() => {}, 500);
  try {
    const first = f.observe(texts[1]);
    await f.observe(texts[0], 'other');
    await first;
    const next = f.observe(texts[0], 'next');
    f.restart();
    await next;
  } finally {
    clearTimeout(keepAlive);
  }
  assert.equal(cancelled, 2);
  assert.equal(f.calls(), 4);
  assert.deepEqual(f.view().candidates, []);
});
test('a single implicit correction cannot promote itself through a repeated message', async () => {
  const f = fixture();
  f.enable();
  f.target.send = async () => ({ ...implicit, explicit: true });
  await f.observe(texts[0]);
  f.restart();
  await f.observe(texts[0]);
  assert.equal(f.calls(), 1);
  assert.deepEqual(f.view().candidates, []);
});
