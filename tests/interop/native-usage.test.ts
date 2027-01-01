/**
 * @file 核对只读引擎重试与缓存计量。
 * @implementation 验证有效计数、缺失值、零占位和溢出。
 * @updated 2027-01-01T20:45:00+08:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { piMeter, promptUsage } from '#server/modules/runs/engines/router/native-usage.js';
test('Pi reports one settled total across assistant messages, never a partial retry', () => {
  const u = { input: 3, output: 2, cacheRead: 1, cacheWrite: 4 };
  const meter = piMeter();
  meter.add(u);
  meter.add(u);
  assert.deepEqual(meter.result(), {
    type: 'usage',
    inputTokens: 6,
    outputTokens: 4,
    cacheReadTokens: 2,
    cacheCreationTokens: 8,
    costUsd: null,
  });
  for (const invalid of [
    undefined,
    { ...u, input: -1 },
    { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
    { ...u, input: Number.MAX_SAFE_INTEGER },
  ]) {
    const m = piMeter();
    m.add(invalid);
    m.add(u);
    assert.equal(m.result(), undefined);
  }
});
test('OpenCode ignores ambiguous usage, metadata and context-window updates', () => {
  const u = { inputTokens: 5, outputTokens: 4, totalTokens: 9 };
  for (const response of [
    { _meta: { usage: u } },
    { usage: { used: 9, size: 100 } },
    { usage: { ...u, totalTokens: 10 } },
    { usage: { ...u, cachedReadTokens: 6 } },
  ])
    assert.equal(promptUsage(response), undefined);
});
