/**
 * @file 验证 Knip 死代码棘轮解析、错误路径、信号/退出码处理与 run-check 默认门禁注册。
 * @implementation 覆盖 Knip JSON 报告解析（含 Windows 反斜杠归一化与同文件聚合）、坏输入拒绝、棘轮文件校验、非 1 退出码与信号终止拦截、零噪声双向棘轮、updateRatchet 落盘以及 run-check.mts 默认任务列表包含 lint:type-aware 与 check:knip。
 * @updated 2026-12-30T00:23:00-08:00
 */
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import {
  evaluateKnipRatchet,
  extractKnipExecStdout,
  parseKnipJsonReport,
  parseKnipRatchet,
  runKnipCheck,
  type KnipRatchet,
} from '../scripts/checks/knip.mjs';
import { DEFAULT_RUN_CHECK_TASK_IDS } from '../scripts/run-check.mjs';

test('parseKnipJsonReport normalizes paths and aggregates duplicate file entries deterministically', () => {
  const raw = JSON.stringify({
    issues: [
      {
        file: 'server\\b.ts',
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
      {
        file: 'server\\a.ts',
        files: [],
        exports: [{ name: 'qux', line: 4, col: 1 }],
        types: [],
        duplicates: [],
      },
    ],
    suppressed: [],
  });

  const parsed = parseKnipJsonReport(raw);
  assert.deepEqual(parsed, {
    unusedFiles: ['server/b.ts'],
    unusedExports: { 'server/a.ts': 3 },
    unusedTypes: { 'server/a.ts': 1 },
    duplicates: { 'server/a.ts': 1 },
  });
});

test('parseKnipJsonReport throws on malformed JSON or unexpected payload shape', () => {
  assert.throws(() => parseKnipJsonReport('not-json'), /Invalid knip JSON/i);
  assert.throws(() => parseKnipJsonReport(JSON.stringify({ ok: true })), /Invalid knip JSON/i);
});

test('parseKnipRatchet normalizes Windows paths and rejects malformed or non-positive counts', () => {
  const parsed = parseKnipRatchet(
    JSON.stringify({
      unusedFiles: ['server\\b.ts', 'server/a.ts'],
      unusedExports: { 'server\\x.ts': 2 },
      unusedTypes: {},
      duplicates: {},
    }),
  );
  assert.deepEqual(parsed, {
    unusedFiles: ['server/a.ts', 'server/b.ts'],
    unusedExports: { 'server/x.ts': 2 },
    unusedTypes: {},
    duplicates: {},
  });

  assert.throws(() => parseKnipRatchet('{bad'), /Invalid scripts\/checks\/knip-ratchet\.json/i);
  assert.throws(
    () =>
      parseKnipRatchet(
        JSON.stringify({
          unusedFiles: [],
          unusedExports: { 'server/a.ts': 0 },
          unusedTypes: {},
          duplicates: {},
        }),
      ),
    /Invalid scripts\/checks\/knip-ratchet\.json/i,
  );
});

test('extractKnipExecStdout accepts exit code 1 JSON and rejects non-1 exits, signal kills, and non-JSON', () => {
  assert.equal(
    extractKnipExecStdout({ code: 1, killed: false, signal: null, stdout: '{"issues":[]}' }),
    '{"issues":[]}',
  );

  assert.throws(
    () => extractKnipExecStdout({ code: 2, stdout: '{"issues":[]}', stderr: 'bad config' }),
    /Failed to execute knip \(code=2\): bad config/,
  );
  assert.throws(
    () =>
      extractKnipExecStdout({
        code: 1,
        killed: true,
        signal: 'SIGTERM',
        stdout: '{"issues":[]}',
        message: 'terminated',
      }),
    /Failed to execute knip \(code=1, signal=SIGTERM, killed=true\): terminated/,
  );
  assert.throws(
    () => extractKnipExecStdout({ code: 1, stdout: 'not-json', stderr: 'crash' }),
    /Failed to execute knip \(code=1\): crash/,
  );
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

test('runKnipCheck handles missing/corrupt ratchet files and deterministic updateRatchet writes', async () => {
  const tempRoot = await mkdtemp(join(tmpdir(), 'atelier-knip-test-'));
  try {
    await mkdir(join(tempRoot, 'scripts', 'checks'), { recursive: true });
    const fakeKnipJson = JSON.stringify({
      issues: [
        {
          file: 'server/z.ts',
          files: [{ name: 'server/z.ts' }],
          exports: [],
          types: [],
          duplicates: [],
        },
        {
          file: 'server/a.ts',
          files: [],
          exports: [{ name: 'deadFn' }],
          types: [],
          duplicates: [],
        },
      ],
    });
    const executeKnip = async () => fakeKnipJson;

    // Missing ratchet file fails with contextual error.
    await assert.rejects(
      () => runKnipCheck(tempRoot, { executeKnip }),
      /Failed to read scripts\/checks\/knip-ratchet\.json/i,
    );

    // updateRatchet writes sorted deterministic JSON and subsequent check passes.
    const updated = await runKnipCheck(tempRoot, { updateRatchet: true, executeKnip });
    assert.deepEqual(updated.errors, []);

    const written = await readFile(join(tempRoot, 'scripts/checks/knip-ratchet.json'), 'utf8');
    assert.deepEqual(JSON.parse(written), {
      unusedFiles: ['server/z.ts'],
      unusedExports: { 'server/a.ts': 1 },
      unusedTypes: {},
      duplicates: {},
    });

    const verified = await runKnipCheck(tempRoot, { executeKnip });
    assert.deepEqual(verified.errors, []);

    // Corrupt ratchet file fails with contextual error.
    await writeFile(join(tempRoot, 'scripts/checks/knip-ratchet.json'), '{corrupt', 'utf8');
    await assert.rejects(
      () => runKnipCheck(tempRoot, { executeKnip }),
      /Invalid scripts\/checks\/knip-ratchet\.json/i,
    );
  } finally {
    await rm(tempRoot, { recursive: true, force: true });
  }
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
