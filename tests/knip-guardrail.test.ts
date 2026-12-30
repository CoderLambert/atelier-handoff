/**
 * @file 验证 Knip 死代码棘轮解析/比对逻辑与 run-check 默认门禁注册（含 lint:type-aware 与 check:knip）。
 * @implementation 覆盖 Knip JSON 报告解析、坏输入拒绝、零噪声棘轮拦截新增死代码/孤儿文件、债务下降收紧提示，以及 run-check.mts 默认任务列表包含 lint:type-aware 与 check:knip。
 * @updated 2026-12-30T00:05:00-08:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  evaluateKnipRatchet,
  parseKnipJsonReport,
  type KnipRatchet,
} from '../scripts/checks/knip.mjs';
import { DEFAULT_RUN_CHECK_TASK_IDS } from '../scripts/run-check.mjs';

test('parseKnipJsonReport normalizes unused files, exports, types, and duplicates deterministically', () => {
  const raw = JSON.stringify({
    issues: [
      {
        file: 'server/b.ts',
        files: [{ name: 'server/b.ts' }],
        exports: [],
        types: [],
        duplicates: [],
      },
      {
        file: 'server/a.ts',
        files: [],
        exports: [
          { name: 'foo', line: 1, col: 1 },
          { name: 'bar', line: 2, col: 1 },
        ],
        types: [{ name: 'Baz', line: 3, col: 1 }],
        duplicates: [[{ name: 'dupA' }, { name: 'dupB' }]],
      },
    ],
    suppressed: [],
  });

  const parsed = parseKnipJsonReport(raw);
  assert.deepEqual(parsed, {
    unusedFiles: ['server/b.ts'],
    unusedExports: { 'server/a.ts': 2 },
    unusedTypes: { 'server/a.ts': 1 },
    duplicates: { 'server/a.ts': 1 },
  });
});

test('parseKnipJsonReport throws on malformed JSON or unexpected payload shape', () => {
  assert.throws(() => parseKnipJsonReport('not-json'), /Invalid knip JSON/i);
  assert.throws(() => parseKnipJsonReport(JSON.stringify({ ok: true })), /Invalid knip JSON/i);
});

test('evaluateKnipRatchet passes when actual issues match the ratchet exactly', () => {
  const ratchet: KnipRatchet = {
    unusedFiles: ['server/orphan.ts'],
    unusedExports: { 'server/a.ts': 2 },
    unusedTypes: { 'shared/b.ts': 1 },
    duplicates: {},
  };

  const result = evaluateKnipRatchet(
    {
      unusedFiles: ['server/orphan.ts'],
      unusedExports: { 'server/a.ts': 2 },
      unusedTypes: { 'shared/b.ts': 1 },
      duplicates: {},
    },
    ratchet,
  );

  assert.deepEqual(result.errors, []);
});

test('evaluateKnipRatchet rejects new unused files and increased dead exports/types/duplicates', () => {
  const ratchet: KnipRatchet = {
    unusedFiles: ['server/orphan.ts'],
    unusedExports: { 'server/a.ts': 1 },
    unusedTypes: {},
    duplicates: {},
  };

  const result = evaluateKnipRatchet(
    {
      unusedFiles: ['server/new-orphan.ts', 'server/orphan.ts'],
      unusedExports: { 'server/a.ts': 2, 'server/c.ts': 1 },
      unusedTypes: { 'shared/t.ts': 1 },
      duplicates: { 'shared/d.ts': 1 },
    },
    ratchet,
  );

  assert.equal(result.errors.length, 5);
  assert.ok(result.errors.some((e) => e.includes('server/new-orphan.ts')));
  assert.ok(result.errors.some((e) => e.includes('server/a.ts') && e.includes('2 > 1')));
  assert.ok(result.errors.some((e) => e.includes('server/c.ts') && e.includes('1 > 0')));
  assert.ok(result.errors.some((e) => e.includes('shared/t.ts')));
  assert.ok(result.errors.some((e) => e.includes('shared/d.ts')));
});

test('evaluateKnipRatchet enforces monotonic tightening when legacy debt decreases', () => {
  const ratchet: KnipRatchet = {
    unusedFiles: ['server/old-orphan.ts'],
    unusedExports: { 'server/a.ts': 3 },
    unusedTypes: {},
    duplicates: {},
  };

  const result = evaluateKnipRatchet(
    {
      unusedFiles: [],
      unusedExports: { 'server/a.ts': 1 },
      unusedTypes: {},
      duplicates: {},
    },
    ratchet,
  );

  assert.equal(result.errors.length, 2);
  assert.ok(result.errors.every((e) => e.includes('check:knip:update')));
});

test('run-check default task list includes both lint:type-aware and check:knip', () => {
  assert.ok(
    DEFAULT_RUN_CHECK_TASK_IDS.includes('lint:type-aware'),
    'DEFAULT_RUN_CHECK_TASK_IDS must include lint:type-aware',
  );
  assert.ok(
    DEFAULT_RUN_CHECK_TASK_IDS.includes('check:knip'),
    'DEFAULT_RUN_CHECK_TASK_IDS must include check:knip',
  );
});
