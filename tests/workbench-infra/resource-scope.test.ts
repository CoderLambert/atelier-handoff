/**
 * @file 验证 ResourceScope 定时器和清理器管理，以及 voiceTranscribeResultSchema 前向兼容性。
 * @implementation 覆盖 ResourceScope 的默认 unref、幂等 dispose、LIFO 清理顺序与异常隔离，以及语音转写 DTO 宽松字段解析。
 * @updated 2026-12-25T23:28:00-08:00
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ResourceScope } from '../../server/infra/lifecycle/resource-scope.js';
import { voiceTranscribeResultSchema } from '../../shared/voice.js';

test('ResourceScope unrefs timers by default, disposes idempotently in LIFO order, and isolates errors', () => {
  const scope = new ResourceScope();
  const order: string[] = [];
  let fired = 0;

  const interval = scope.setInterval(() => {
    fired += 1;
  }, 50);
  const timeout = scope.setTimeout(() => {
    fired += 1;
  }, 50);
  assert.ok(interval);
  assert.ok(timeout);
  assert.equal(interval.hasRef(), false);
  assert.equal(timeout.hasRef(), false);

  scope.add(() => {
    order.push('first');
  });
  scope.add(() => {
    order.push('throws');
    throw new Error('cleanup boom');
  });
  scope.add(() => {
    order.push('third');
  });

  scope.dispose();
  scope.dispose(); // idempotent

  assert.equal(scope.isDisposed, true);
  assert.deepEqual(order, ['third', 'throws', 'first']);
  assert.equal(fired, 0);

  // Adding a disposer after dispose executes it immediately without retaining it
  let lateCalled = 0;
  scope.add(() => {
    lateCalled += 1;
  });
  assert.equal(lateCalled, 1);
});

test('voiceTranscribeResultSchema preserves unknown forward-compatible fields via looseObject', () => {
  const parsed = voiceTranscribeResultSchema.parse({
    text: 'hello',
    model: 'whisper-1',
    protocol: 'openai-whisper',
    futureField: 'v2-metadata',
  });
  assert.equal(parsed.text, 'hello');
  assert.equal((parsed as Record<string, unknown>).futureField, 'v2-metadata');
});
