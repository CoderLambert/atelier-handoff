/**
 * @file 验证 check 编排器的配置指纹缓存守卫、双信号量调度器与共享源码 AST 快照。
 * @implementation 使用隔离临时目录验证分区缓存失效、--no-cache、异常 manifest 恢复、并发档位与车道互斥，以及单文件语法错误显式报路径且不吞掉其他检查。
 * @updated 2026-12-28T12:55:00-08:00
 */
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { getCheckCachePaths, prepareCheckCaches } from '../../scripts/check-runner/cache-guard.mjs';
import {
  computeConcurrencyProfile,
  runScheduledTasks,
  type ScheduledTask,
} from '../../scripts/check-runner/scheduler.mjs';
import { checkDatabaseBoundaries } from '../../scripts/checks/database-boundaries.mjs';
import { runI18nCheck } from '../../scripts/checks/i18n.mjs';
import { checkImportBoundaries } from '../../scripts/checks/import-boundaries.mjs';
import { runQueryBoundariesCheck } from '../../scripts/checks/query-boundaries.mjs';
import { SourceParseError, createSourceSnapshot } from '../../scripts/checks/shared-snapshot.mjs';
import { runTypeSafetyCheck } from '../../scripts/checks/type-safety.mjs';
import { runUiCheck } from '../../scripts/checks/ui.mjs';

const GIB = 1024 * 1024 * 1024;

async function writeFixtureFiles(root: string, files: Record<string, string>): Promise<void> {
  for (const [rel, content] of Object.entries(files)) {
    const abs = join(root, rel);
    await mkdir(dirname(abs), { recursive: true });
    await writeFile(abs, content, 'utf8');
  }
}

function baseRepoConfigs(): Record<string, string> {
  return {
    'package.json': JSON.stringify({ name: 'fixture', imports: { '#server/*': './server/*' } }),
    'package-lock.json': JSON.stringify({ name: 'fixture', lockfileVersion: 3 }),
    '.gitignore': 'node_modules/\n.cache/\n',
    'tsconfig.json': JSON.stringify({ compilerOptions: { strict: true } }),
    'frontend/tsconfig.json': JSON.stringify({ compilerOptions: { strict: true, paths: {} } }),
    'tsconfig.desktop.json': JSON.stringify({ extends: './tsconfig.json' }),
    'tsconfig.tools.json': JSON.stringify({ extends: './tsconfig.json' }),
    'examples/plugins/tsconfig.json': JSON.stringify({ compilerOptions: { strict: true } }),
  };
}

async function seedDummyCaches(root: string): Promise<void> {
  const paths = getCheckCachePaths(root);
  await writeFixtureFiles(root, {
    '.cache/tsc-root.tsbuildinfo': '{"cached":true}',
    '.cache/tsc-frontend.tsbuildinfo': '{"cached":true}',
    '.cache/tsc-desktop.tsbuildinfo': '{"cached":true}',
    '.cache/tsc-tools.tsbuildinfo': '{"cached":true}',
    '.cache/tsc-plugins.tsbuildinfo': '{"cached":true}',
  });
  assert.ok(existsSync(paths.tscBuildInfo.root));
}

test('cache-guard invalidates only affected domains on config change and keeps unaffected caches', async () => {
  const root = await mkdtemp(join(tmpdir(), 'atelier-cache-guard-'));
  try {
    await writeFixtureFiles(root, baseRepoConfigs());
    const paths = getCheckCachePaths(root);

    // Cold run writes schemaVersion 3 manifest across 5 tsc domains
    const first = await prepareCheckCaches(root, { noCache: false });
    assert.equal(first.manifest.schemaVersion, 3);
    assert.equal(first.invalidatedDomains.length, 5);
    assert.ok(first.invalidatedDomains.includes('tsc:root'));
    assert.ok(existsSync(paths.manifestFile));

    // Seed caches; unchanged run invalidates nothing
    await seedDummyCaches(root);
    const warm = await prepareCheckCaches(root, { noCache: false });
    assert.deepEqual(warm.invalidatedDomains, []);
    assert.ok(existsSync(paths.tscBuildInfo.root));
    assert.ok(existsSync(paths.tscBuildInfo.frontend));

    // Modify frontend/tsconfig.json -> invalidates ONLY tsc:frontend
    await writeFile(
      join(root, 'frontend/tsconfig.json'),
      JSON.stringify({ compilerOptions: { strict: true, paths: { '@/*': ['./src/*'] } } }),
    );
    const afterFeTsconfig = await prepareCheckCaches(root, { noCache: false });
    assert.deepEqual(afterFeTsconfig.invalidatedDomains, ['tsc:frontend']);
    assert.equal(existsSync(paths.tscBuildInfo.frontend), false);
    assert.equal(existsSync(paths.tscBuildInfo.desktop), true);
    assert.equal(existsSync(paths.tscBuildInfo.root), true);

    // --no-cache clears all 5 tool caches including NODE_COMPILE_CACHE
    await seedDummyCaches(root);
    await writeFixtureFiles(root, {
      '.cache/node-compile-cache/dummy': '1',
    });
    const noCacheRes = await prepareCheckCaches(root, { noCache: true });
    assert.equal(noCacheRes.invalidatedDomains.length, 5);
    assert.equal(existsSync(paths.compileCacheDir), false);
    assert.equal(existsSync(paths.tscBuildInfo.root), false);
    assert.equal(existsSync(paths.tscBuildInfo.frontend), false);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('cache-guard recovers cleanly from corrupted or legacy-schema manifest JSON', async () => {
  const root = await mkdtemp(join(tmpdir(), 'atelier-cache-corrupt-'));
  try {
    await writeFixtureFiles(root, baseRepoConfigs());
    await seedDummyCaches(root);
    const paths = getCheckCachePaths(root);
    await writeFile(paths.manifestFile, '{not valid json', 'utf8');

    const res = await prepareCheckCaches(root, { noCache: false });
    assert.equal(res.invalidatedDomains.length, 5);
    assert.equal(existsSync(paths.tscBuildInfo.root), false);

    // Legacy schemaVersion 2 manifest (pre-depcruise-retirement) also triggers clean invalidation
    await seedDummyCaches(root);
    await writeFile(
      paths.manifestFile,
      JSON.stringify({ schemaVersion: 2, nodeVersion: process.version, domains: {} }),
      'utf8',
    );
    const legacyRes = await prepareCheckCaches(root, { noCache: false });
    assert.equal(legacyRes.invalidatedDomains.length, 5);
    assert.equal(existsSync(paths.tscBuildInfo.root), false);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('computeConcurrencyProfile adapts safely to low-spec VM, CI, desktop, and explicit override', () => {
  assert.deepEqual(computeConcurrencyProfile({ cpus: 2, totalMemoryBytes: 4 * GIB }), {
    globalSlots: 2,
    tscSlots: 1,
  });
  assert.deepEqual(computeConcurrencyProfile({ cpus: 8, totalMemoryBytes: 4 * GIB }), {
    globalSlots: 2,
    tscSlots: 1,
  });
  assert.deepEqual(computeConcurrencyProfile({ cpus: 4, totalMemoryBytes: 7 * GIB }), {
    globalSlots: 4,
    tscSlots: 2,
  });
  assert.deepEqual(computeConcurrencyProfile({ cpus: 12, totalMemoryBytes: 16 * GIB }), {
    globalSlots: 6,
    tscSlots: 2,
  });
  assert.deepEqual(
    computeConcurrencyProfile({ cpus: 12, totalMemoryBytes: 16 * GIB, overrideJobs: 1 }),
    { globalSlots: 1, tscSlots: 1 },
  );
  assert.deepEqual(
    computeConcurrencyProfile({ cpus: 12, totalMemoryBytes: 16 * GIB, overrideJobs: 3 }),
    { globalSlots: 3, tscSlots: 2 },
  );
});

test('runScheduledTasks enforces dual-semaphore limits and supports failFast vs collect-all', async () => {
  let activeTotal = 0;
  let peakTotal = 0;
  let activeTsc = 0;
  let peakTsc = 0;

  const makeTask = (
    id: string,
    lane: 'tsc' | 'node',
    delayMs: number,
    ok = true,
  ): ScheduledTask => ({
    id,
    lane,
    run: async (signal) => {
      activeTotal += 1;
      peakTotal = Math.max(peakTotal, activeTotal);
      if (lane === 'tsc') {
        activeTsc += 1;
        peakTsc = Math.max(peakTsc, activeTsc);
      }
      try {
        await new Promise<void>((resolve, reject) => {
          const timer = setTimeout(resolve, delayMs);
          signal.addEventListener(
            'abort',
            () => {
              clearTimeout(timer);
              reject(new Error('aborted'));
            },
            { once: true },
          );
        });
        return { ok, exitCode: ok ? 0 : 1, stdout: `${id}-out`, stderr: ok ? '' : `${id}-err` };
      } catch {
        return { ok: false, exitCode: 130, stdout: '', stderr: 'aborted' };
      } finally {
        activeTotal -= 1;
        if (lane === 'tsc') activeTsc -= 1;
      }
    },
  });

  const results = await runScheduledTasks(
    [
      makeTask('tsc:a', 'tsc', 30, false),
      makeTask('node:a', 'node', 25, true),
      makeTask('tsc:b', 'tsc', 20, true),
      makeTask('node:b', 'node', 20, false),
    ],
    { globalSlots: 2, tscSlots: 1 },
    { failFast: false },
  );

  assert.equal(peakTsc, 1, 'tsc lane must not exceed tscSlots=1');
  assert.equal(peakTotal, 2, 'global concurrency must reach 2 (1 tsc + 1 node)');
  assert.equal(results.length, 4);
  assert.deepEqual(
    results
      .filter((r) => !r.ok)
      .map((r) => r.id)
      .sort(),
    ['node:b', 'tsc:a'],
  );

  const fastFailResults = await runScheduledTasks(
    [
      makeTask('node:fail', 'node', 10, false),
      makeTask('tsc:slow', 'tsc', 200, true),
      makeTask('node:queued', 'node', 200, true),
    ],
    { globalSlots: 2, tscSlots: 1 },
    { failFast: true },
  );
  assert.ok(fastFailResults.some((r) => r.id === 'node:fail' && !r.ok));
  assert.equal(
    fastFailResults.some((r) => r.id === 'node:queued' && r.ok),
    false,
    'failFast must not execute queued tasks after first failure',
  );
});

test('shared SourceSnapshot caches AST parses and reports single-file syntax errors without swallowing other checks', async () => {
  const root = await mkdtemp(join(tmpdir(), 'atelier-snapshot-'));
  try {
    await writeFixtureFiles(root, {
      'frontend/tsconfig.json': JSON.stringify({ compilerOptions: { paths: {} } }),
      'desktop/ok.mts': 'export const ok = 1;\n',
      'server/broken.ts': 'export const x = (;\n',
      'server/escape.ts': 'export const bad = 1 as any;\n',
      'shared/ok.ts': 'export const s = 1;\n',
      'frontend/src/ok.tsx': 'export const App = () => <div />;\n',
      'scripts/ok.mts': 'export const n = 1;\n',
      'packages/markdown/src/ok.ts': 'export const m = 1;\n',
      'packages/markdown/scripts/ok.mts': 'export const ms = 1;\n',
    });

    const snapshot = createSourceSnapshot(root);
    const ast1 = snapshot.parseAst('shared/ok.ts', 'export const s = 1;\n');
    const ast2 = snapshot.parseAst('shared/ok.ts', 'export const s = 1;\n');
    assert.equal(ast1, ast2, 'repeated parseAst calls must return cached AST instance');

    assert.throws(
      () => snapshot.parseAst('server/broken.ts', 'export const x = (;\n'),
      (err: unknown) => err instanceof SourceParseError && err.message.includes('server/broken.ts'),
    );

    const errors = await checkImportBoundaries(root, snapshot);
    assert.ok(
      errors.some((e) => e.includes('server/broken.ts') && /syntax|parse/i.test(e)),
      `expected explicit syntax error with path for server/broken.ts, got: ${JSON.stringify(errors)}`,
    );
    assert.ok(
      errors.some((e) => e.includes('server/escape.ts') && e.includes('as any')),
      `syntax error in broken.ts must not swallow violation in server/escape.ts, got: ${JSON.stringify(errors)}`,
    );

    // Verify cross-checker isolation across all 6 AST checkers when files contain both syntax errors and valid violations.
    await writeFixtureFiles(root, {
      'frontend/index.html': '<!doctype html><title>atelier</title>\n',
      'frontend/src/broken.tsx': 'export const Broken = (<;\n',
      'frontend/src/bad-query.tsx':
        "import { api } from '@/api/client';\nexport const send = () => api('/x', { body: JSON.stringify({}) });\n",
      'frontend/src/bad-ui.tsx': 'export const Bad = () => <textarea />;\n',
      'frontend/src/bad-i18n.tsx': 'export const BadText = () => <span>未翻译文案</span>;\n',
      'server/broken-db.ts': "const q = 'SELECT id FROM users'; export const x = (;\n",
      'server/bad-db.ts': "import Database from 'better-sqlite3';\nexport const d = Database;\n",
      'scripts/checks/database-exceptions.json': '[]',
      'scripts/checks/type-safety-legacy.json': JSON.stringify({
        nonNullAssertions: {},
        doubleAssertions: {},
        apiLegacy: {},
      }),
      'scripts/checks/plugin-ratchet.json': JSON.stringify({
        largeFiles: {},
        hardcodedHexColors: {},
        rawCheckbox: {},
        rawTextarea: {},
        nonNullAssertions: {},
        doubleAssertions: {},
      }),
      'scripts/checks/i18n-exceptions.json': '[]',
      'scripts/checks/ui-tooltip-ratchet.json': JSON.stringify({
        hostNativeTitle: {},
        pluginNativeTitle: {},
      }),
    });
    const shared = createSourceSnapshot(root);
    const [dbErrs, queryRes, tsRes, i18nRes, uiRes] = await Promise.all([
      checkDatabaseBoundaries(root, shared),
      runQueryBoundariesCheck(root, shared),
      runTypeSafetyCheck(root, shared),
      runI18nCheck(root, shared),
      runUiCheck(root, shared),
    ]);
    assert.ok(
      dbErrs.some((e) => e.includes('server/broken-db.ts') && /syntax/i.test(e)),
      `database-boundaries must report syntax error path, got: ${JSON.stringify(dbErrs)}`,
    );
    assert.ok(
      dbErrs.some((e) => e.includes('server/bad-db.ts')),
      `database-boundaries must still catch server/bad-db.ts violation, got: ${JSON.stringify(dbErrs)}`,
    );
    assert.ok(
      queryRes.errors.some((e) => e.includes('frontend/src/broken.tsx')),
      `query-boundaries must report syntax error path, got: ${JSON.stringify(queryRes.errors)}`,
    );
    assert.ok(
      queryRes.errors.some((e) => e.includes('bad-query.tsx') && e.includes('JSON.stringify')),
      `query-boundaries must still catch bad-query.tsx violation, got: ${JSON.stringify(queryRes.errors)}`,
    );
    assert.ok(
      tsRes.errors.some((e) => e.includes('frontend/src/broken.tsx')),
      `type-safety must report syntax error path, got: ${JSON.stringify(tsRes.errors)}`,
    );
    assert.ok(
      i18nRes.errors.some((e) => e.includes('frontend/src/broken.tsx')),
      `i18n must report syntax error path, got: ${JSON.stringify(i18nRes.errors)}`,
    );
    assert.ok(
      i18nRes.errors.some(
        (e) => e.includes('frontend/src/bad-i18n.tsx') && e.includes('未翻译文案'),
      ),
      `i18n must still catch bad-i18n.tsx bare Chinese text, got: ${JSON.stringify(i18nRes.errors)}`,
    );
    assert.ok(
      uiRes.errors.some((e) => e.includes('frontend/src/broken.tsx')),
      `ui check must report syntax error path, got: ${JSON.stringify(uiRes.errors)}`,
    );
    assert.ok(
      uiRes.errors.some((e) => e.includes('bad-ui.tsx') && e.includes('<textarea>')),
      `ui check must still catch bad-ui.tsx raw control violation, got: ${JSON.stringify(uiRes.errors)}`,
    );
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
