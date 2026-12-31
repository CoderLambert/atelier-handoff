/**
 * @file 检查个人偏好写入边界。
 * @implementation 拒绝目录外的任意文本、重复冲突、来源字段和缺少明确确认的请求。
 * @updated 2027-01-01T01:18:00+08:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { savePersonalMemorySchema } from '#shared/memory/personal.js';

test('personal preferences are explicitly confirmed exclusive choices only', () => {
  const input = {
    revision: 0,
    projectRevision: 0,
    enabled: true,
    choices: ['chinese', 'conclusion'],
    confirmed: true,
  };
  assert.deepEqual(savePersonalMemorySchema.parse(input), input);
  for (const patch of [
    { choices: ['chinese', 'english'] },
    { choices: ['concise', 'detailed'] },
    { choices: ['research', 'research'] },
    { choices: ['/a/client-project'] },
    { instructions: 'secret' },
    { confirmed: false },
    { confirmed: undefined },
    { revision: -1 },
    { projectRevision: 1.5 },
  ]) {
    assert.equal(savePersonalMemorySchema.safeParse({ ...input, ...patch }).success, false);
  }
});
