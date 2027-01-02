/**
 * @file 验证空闲超时助手的活动重置、硬兜底、父信号传播与定时器清理。
 * @implementation 用毫秒级真实定时器覆盖空闲触发、持续活动不中止、总时长兜底和 close 释放。
 * @updated 2027-01-02T11:25:00+08:00
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { createIdleAbort } from '../../server/modules/providers/idle-abort.js';

test('createIdleAbort fires the idle timer when no activity arrives', async () => {
  const parent = new AbortController();
  const idle = createIdleAbort({
    idleTimeoutMs: 25,
    totalTimeoutMs: 5_000,
    parentSignal: parent.signal,
  });
  await new Promise<void>((resolve) =>
    idle.signal.addEventListener('abort', () => resolve(), { once: true }),
  );
  assert.equal(idle.firedReason, 'idle');
  assert.equal(idle.signal.reason, 'idle');
  idle.close();
});

test('createIdleAbort resets the idle deadline on every activity and survives long wall time', async () => {
  const parent = new AbortController();
  const idle = createIdleAbort({
    idleTimeoutMs: 60,
    totalTimeoutMs: 5_000,
    parentSignal: parent.signal,
  });
  for (let index = 0; index < 6; index += 1) {
    await delay(25);
    idle.noteActivity();
  }
  assert.equal(idle.signal.aborted, false);
  assert.equal(idle.firedReason, null);
  await new Promise<void>((resolve) =>
    idle.signal.addEventListener('abort', () => resolve(), { once: true }),
  );
  assert.equal(idle.firedReason, 'idle');
  idle.close();
});

test('createIdleAbort applies the total backstop even while activity keeps arriving', async () => {
  const parent = new AbortController();
  const idle = createIdleAbort({
    idleTimeoutMs: 60_000,
    totalTimeoutMs: 40,
    parentSignal: parent.signal,
  });
  const heartbeat = setInterval(() => idle.noteActivity(), 10);
  await new Promise<void>((resolve) =>
    idle.signal.addEventListener('abort', () => resolve(), { once: true }),
  );
  clearInterval(heartbeat);
  assert.equal(idle.firedReason, 'total');
  assert.equal(idle.signal.reason, 'total');
  idle.close();
});

test('createIdleAbort propagates parent cancellation without claiming a timeout reason', async () => {
  const parent = new AbortController();
  const idle = createIdleAbort({
    idleTimeoutMs: 60_000,
    totalTimeoutMs: 60_000,
    parentSignal: parent.signal,
  });
  parent.abort(new Error('client disconnected'));
  assert.equal(idle.signal.aborted, true);
  assert.equal(idle.firedReason, null);
  assert.match(String(idle.signal.reason), /client disconnected/u);
  await delay(40);
  assert.equal(idle.firedReason, null);
  idle.close();
});

test('createIdleAbort starts already aborted when the parent is aborted and close() arms nothing', async () => {
  const parent = new AbortController();
  parent.abort('pre-aborted');
  const idle = createIdleAbort({
    idleTimeoutMs: 15,
    totalTimeoutMs: 15,
    parentSignal: parent.signal,
  });
  assert.equal(idle.signal.aborted, true);
  idle.noteActivity();
  idle.close();
  await delay(40);
  assert.equal(idle.firedReason, null);
});
