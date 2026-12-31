/**
 * @file 验证旧项目记忆包与结构化协议的宿主兼容策略。
 * @implementation 对比旧版整段选择、损坏协议、重复版本和暂停时的最少披露。
 * @updated 2027-01-01T01:12:00+08:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { fitProjectMemory } from '#server/modules/plugins/external/memory-context.js';

test('legacy memory is delivered in full or explicitly skipped', () => {
  const context = 'Do not deploy without review';
  const accepted = fitProjectMemory({ context }, context, context.length, '');
  assert.equal(accepted.body, context);
  assert.equal(accepted.trace?.status, 'legacy');
  const skipped = fitProjectMemory(context, context, context.length - 1, '');
  assert.equal(skipped.body, '');
  assert.equal(skipped.trace?.status, 'legacyBudget');
  assert.equal(fitProjectMemory({}, '', 10, '').trace, undefined);
});

test('broken or paused reports cannot silently fall back to supplied text', () => {
  const entry = { reason: 'always', revision: 'b'.repeat(64), line: 'secret', content: 'secret' };
  const report = { version: 1, paused: false, omitted: 0, entries: [entry] };
  for (const memory of [null, { ...report, version: 2 }, { ...report, entries: [entry, entry] }]) {
    const result = fitProjectMemory({ memory }, 'fallback', 1800, '');
    assert.equal(result.body, '');
    assert.equal(result.trace?.status, 'unavailable');
    assert.deepEqual(result.trace?.entries, []);
  }
  const paused = fitProjectMemory({ memory: { ...report, paused: true } }, 'fallback', 1800, '');
  assert.equal(paused.trace?.entries[0]?.reason, 'paused');
  assert.doesNotMatch(JSON.stringify(paused), /fallback|secret/);
});
