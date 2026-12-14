/**
 * @file 验证类型逃逸检查器能识别非空断言、双重断言和未校验请求。
 * @implementation 以内存源码样例运行 AST 统计，并验证遗留预算只允许既有数量。
 * @updated 2026-12-14T00:00:00+08:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { checkBudget, inspectSource } from '../scripts/checks/type-safety.mjs';

test('inspectSource counts non-null, double assertions and apiLegacy calls', () => {
  const source = `
    const value = maybe!;
    const one = input as never;
    const two = input as unknown as string;
    const three = apiLegacy('/api/items');
  `;
  const escapes = inspectSource(source, 'sample.ts');
  assert.equal(escapes.nonNullAssertions, 1);
  assert.equal(escapes.asNever, 1);
  assert.equal(escapes.doubleAssertions, 1);
  assert.equal(escapes.apiLegacy, 1);
});

test('checkBudget rejects growth beyond the recorded count', () => {
  const budget = {
    nonNullAssertions: {},
    doubleAssertions: {},
    apiLegacy: { 'frontend/src/use-query/sample.ts': 1 },
  };
  const escapes = {
    'frontend/src/use-query/sample.ts': {
      nonNullAssertions: 0,
      doubleAssertions: 0,
      apiLegacy: 2,
      asNever: 0,
    },
  };
  const errors = checkBudget(escapes, budget);
  assert.equal(errors.length, 1);
  assert.match(errors[0] ?? '', /apiLegacy grew from 1 to 2/u);
});

test('checkBudget allows a recorded count and rejects as never', () => {
  const budget = {
    nonNullAssertions: { 'shared/sample.ts': 1 },
    doubleAssertions: {},
    apiLegacy: {},
  };
  const escapes = {
    'shared/sample.ts': {
      nonNullAssertions: 1,
      doubleAssertions: 0,
      apiLegacy: 0,
      asNever: 1,
    },
  };
  const errors = checkBudget(escapes, budget);
  assert.equal(errors.length, 1);
  assert.match(errors[0] ?? '', /as never/u);
});
