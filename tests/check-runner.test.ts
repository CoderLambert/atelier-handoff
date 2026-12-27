/**
 * @file 验证 check 编排器的配置指纹缓存守卫、双信号量调度器与共享源码 AST 快照。
 * @implementation 使用隔离临时目录验证分区缓存失效、--no-cache、异常 manifest 恢复、并发档位与车道互斥，以及单文件语法错误显式报路径且不吞掉其他检查。
 * @updated 2026-12-27T11:51:30-08:00
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { getCheckCachePaths, prepareCheckCaches } from '../scripts/check-runner/cache-guard.mjs';
import {
  matchesPrettierTarget,
  requiresFullFormatCheck,
  resolveFormatTargets,
} from '../scripts/check-runner/format-targets.mjs';
import {
  computeConcurrencyProfile,
  runScheduledTasks,
  type ScheduledTask,
} from '../scripts/check-runner/scheduler.mjs';
import { checkDatabaseBoundaries } from '../scripts/checks/database-boundaries.mjs';
import { runI18nCheck } from '../scripts/checks/i18n.mjs';
import { checkImportBoundaries } from '../scripts/checks/import-boundaries.mjs';
import { runQueryBoundariesCheck } from '../scripts/checks/query-boundaries.mjs';
import { SourceParseError, createSourceSnapshot } from '../scripts/checks/shared-snapshot.mjs';
import { runTypeSafetyCheck } from '../scripts/checks/type-safety.mjs';
import { runUiCheck } from '../scripts/checks/ui.mjs';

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
    '.dependency-cruiser.cjs': 'module.exports = { forbidden: [] };\n',
    '.prettierrc.json': JSON.stringify({ printWidth: 100, singleQuote: true }),
    '.prettierignore': '.cache/\ndist/\n',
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
    '.cache/prettier-cache.json': '{"cached":true}',
    '.cache/depcruise-srv/cache.json': '{"cached":true}',
    '.cache/depcruise-fe/cache.json': '{"cached":true}',
    '.cache/tsc-root.tsbuildinfo': '{"cached":true}',
    '.cache/tsc-frontend.tsbuildinfo': '{"cached":true}',
    '.cache/tsc-desktop.tsbuildinfo': '{"cached":true}',
    '.cache/tsc-tools.tsbuildinfo': '{"cached":true}',
    '.cache/tsc-plugins.tsbuildinfo': '{"cached":true}',
  });
  assert.ok(existsSync(paths.prettierCacheFile));
  assert.ok(existsSync(paths.depcruiseSrvDir));
}

test('cache-guard invalidates only affected domains on config change and keeps unaffected caches', async () => {
  const root = await mkdtemp(join(tmpdir(), 'atelier-cache-guard-'));
  try {
    await writeFixtureFiles(root, baseRepoConfigs());
    const paths = getCheckCachePaths(root);

    // Cold run writes manifest
    const first = await prepareCheckCaches(root, { noCache: false });
    assert.ok(first.invalidatedDomains.includes('depcruise'));
    assert.ok(existsSync(paths.manifestFile));

    // Seed caches; unchanged run invalidates nothing
    await seedDummyCaches(root);
    const warm = await prepareCheckCaches(root, { noCache: false });
    assert.deepEqual(warm.invalidatedDomains, []);
    assert.ok(existsSync(paths.depcruiseSrvDir));
    assert.ok(existsSync(paths.prettierCacheFile));
    assert.ok(existsSync(paths.tscBuildInfo.frontend));

    // Modify .dependency-cruiser.cjs -> ONLY depcruise cache purged
    await writeFile(
      join(root, '.dependency-cruiser.cjs'),
      'module.exports = { forbidden: [{ name: "no-foo" }] };\n',
    );
    const afterDepRule = await prepareCheckCaches(root, { noCache: false });
    assert.deepEqual(afterDepRule.invalidatedDomains, ['depcruise']);
    assert.equal(existsSync(paths.depcruiseSrvDir), false);
    assert.equal(existsSync(paths.depcruiseFeDir), false);
    assert.equal(existsSync(paths.prettierCacheFile), true);
    assert.equal(existsSync(paths.tscBuildInfo.frontend), true);

    // Re-seed and modify frontend/tsconfig.json -> invalidates depcruise + tsc:frontend only
    await seedDummyCaches(root);
    await writeFile(
      join(root, 'frontend/tsconfig.json'),
      JSON.stringify({ compilerOptions: { strict: true, paths: { '@/*': ['./src/*'] } } }),
    );
    const afterFeTsconfig = await prepareCheckCaches(root, { noCache: false });
    assert.ok(afterFeTsconfig.invalidatedDomains.includes('depcruise'));
    assert.ok(afterFeTsconfig.invalidatedDomains.includes('tsc:frontend'));
    assert.equal(afterFeTsconfig.invalidatedDomains.includes('prettier'), false);
    assert.equal(afterFeTsconfig.invalidatedDomains.includes('tsc:desktop'), false);
    assert.equal(existsSync(paths.depcruiseFeDir), false);
    assert.equal(existsSync(paths.tscBuildInfo.frontend), false);
    assert.equal(existsSync(paths.tscBuildInfo.desktop), true);
    assert.equal(existsSync(paths.prettierCacheFile), true);

    // Re-seed and modify .prettierrc.json -> invalidates prettier only
    await seedDummyCaches(root);
    await writeFile(
      join(root, '.prettierrc.json'),
      JSON.stringify({ printWidth: 80, singleQuote: false }),
    );
    const afterPrettier = await prepareCheckCaches(root, { noCache: false });
    assert.deepEqual(afterPrettier.invalidatedDomains, ['prettier']);
    assert.equal(existsSync(paths.prettierCacheFile), false);
    assert.equal(existsSync(paths.depcruiseSrvDir), true);

    // --no-cache clears all tool caches including NODE_COMPILE_CACHE and experimental prettier cache
    await seedDummyCaches(root);
    await writeFixtureFiles(root, {
      '.cache/prettier-experimental-cache.json': '{"cached":true}',
      '.cache/node-compile-cache/dummy': '1',
    });
    const noCacheRes = await prepareCheckCaches(root, { noCache: true });
    assert.ok(noCacheRes.invalidatedDomains.length >= 7);
    assert.equal(existsSync(paths.prettierCacheFile), false);
    assert.equal(existsSync(paths.prettierExperimentalCacheFile), false);
    assert.equal(existsSync(paths.compileCacheDir), false);
    assert.equal(existsSync(paths.depcruiseSrvDir), false);
    assert.equal(existsSync(paths.tscBuildInfo.root), false);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('cache-guard recovers cleanly from corrupted manifest JSON', async () => {
  const root = await mkdtemp(join(tmpdir(), 'atelier-cache-corrupt-'));
  try {
    await writeFixtureFiles(root, baseRepoConfigs());
    await seedDummyCaches(root);
    const paths = getCheckCachePaths(root);
    await writeFile(paths.manifestFile, '{not valid json', 'utf8');

    const res = await prepareCheckCaches(root, { noCache: false });
    assert.ok(res.invalidatedDomains.includes('depcruise'));
    assert.ok(res.invalidatedDomains.includes('prettier'));
    assert.equal(existsSync(paths.depcruiseSrvDir), false);
    assert.equal(existsSync(paths.prettierCacheFile), false);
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
      'scripts/checks/database-legacy.json': '{}',
      'scripts/checks/database-exceptions.json': '[]',
      'scripts/checks/query-legacy.json': '{}',
      'scripts/checks/type-safety-legacy.json': JSON.stringify({
        nonNullAssertions: {},
        doubleAssertions: {},
        apiLegacy: {},
      }),
      'scripts/checks/ui-legacy.json': JSON.stringify({
        rawCheckbox: {},
        rawRadio: {},
        rawFile: {},
        focusOutlineNone: {},
        arbitraryFontSize: {},
        buttonMissingType: {},
        pluginRawSelect: {},
      }),
      'scripts/checks/plugin-ratchet.json': JSON.stringify({
        largeFiles: {},
        hardcodedHexColors: {},
      }),
      'scripts/checks/i18n-exceptions.json': '[]',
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

test('format-targets accurately matches PRETTIER_GLOBS and full-check config triggers', () => {
  assert.equal(matchesPrettierTarget('server/main.ts'), true);
  assert.equal(matchesPrettierTarget('scripts/check-runner/format-targets.mts'), true);
  assert.equal(matchesPrettierTarget('frontend/src/app/store.ts'), true);
  assert.equal(matchesPrettierTarget('examples/plugins/api-studio/src/client/index.tsx'), true);
  assert.equal(matchesPrettierTarget('examples/plugins/api-studio/dist/client/index.mjs'), false);
  assert.equal(matchesPrettierTarget('docs/README.md'), false);

  assert.equal(requiresFullFormatCheck(['.prettierrc.json']), true);
  assert.equal(requiresFullFormatCheck(['.prettierignore']), true);
  assert.equal(requiresFullFormatCheck(['.gitignore']), true);
  assert.equal(requiresFullFormatCheck(['frontend/.gitignore']), true);
  assert.equal(requiresFullFormatCheck(['.editorconfig']), true);
  assert.equal(requiresFullFormatCheck(['package.json']), true);
  assert.equal(requiresFullFormatCheck(['package-lock.json']), true);
  assert.equal(requiresFullFormatCheck(['frontend/.prettierrc.cjs']), true);
  assert.equal(requiresFullFormatCheck(['server/main.ts', 'frontend/src/a.tsx']), false);
});

test('resolveFormatTargets scopes to changed git files and safely falls back to full check', async () => {
  const root = await mkdtemp(join(tmpdir(), 'atelier-format-targets-'));
  const nonGitRoot = await mkdtemp(join(tmpdir(), 'atelier-format-nongit-'));
  const git = (args: string[]) =>
    execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  try {
    // Non-git directory must fail-safe to full check
    const nonGitRes = resolveFormatTargets(nonGitRoot, { forceFull: false, env: {} });
    assert.equal(nonGitRes.mode, 'full');

    git(['init', '-b', 'main']);
    git(['config', 'user.email', 'test@example.com']);
    git(['config', 'user.name', 'Test']);
    await writeFixtureFiles(root, {
      'server/main.ts': 'export const a = 1;\n',
      'server/delete-me.ts': 'export const dead = 1;\n',
      'frontend/src/app.tsx': 'export const App = () => <div />;\n',
      '.prettierrc.json': '{"singleQuote":true}\n',
    });
    git(['add', '.']);
    git(['commit', '-m', 'init']);
    git(['update-ref', 'refs/remotes/origin/main', 'HEAD']);

    // Clean tree on main -> skip
    const cleanRes = resolveFormatTargets(root, { forceFull: false, env: {} });
    assert.equal(cleanRes.mode, 'skip');
    assert.deepEqual(cleanRes.files, []);

    // Feature branch: committed edit + deleted file + unstaged edit + untracked file + non-prettier doc
    git(['checkout', '-b', 'feat/demo']);
    await writeFile(join(root, 'server/main.ts'), 'export const a = 2;\n');
    await rm(join(root, 'server/delete-me.ts'));
    git(['add', '-A']);
    git(['commit', '-m', 'feat change']);

    await writeFile(join(root, 'frontend/src/app.tsx'), 'export const App = () => <main />;\n');
    await writeFixtureFiles(root, {
      'frontend/src/new-file.tsx': 'export const New = () => <span />;\n',
      'docs/notes.md': '# Not prettier-scoped\n',
    });

    const incRes = resolveFormatTargets(root, { forceFull: false, env: {} });
    assert.equal(incRes.mode, 'incremental');
    assert.deepEqual(incRes.files, [
      'frontend/src/app.tsx',
      'frontend/src/new-file.tsx',
      'server/main.ts',
    ]);

    // Large changeset cap falls back to full
    const largeRes = resolveFormatTargets(root, {
      forceFull: false,
      env: {},
      maxIncrementalFiles: 2,
    });
    assert.equal(largeRes.mode, 'full');
    assert.equal(largeRes.reason, 'large-changeset');

    // CI pull_request resolves origin/main cleanly
    const ciPrRes = resolveFormatTargets(root, {
      forceFull: false,
      env: {
        GITHUB_ACTIONS: 'true',
        GITHUB_EVENT_NAME: 'pull_request',
        GITHUB_BASE_REF: 'main',
      },
    });
    assert.equal(ciPrRes.mode, 'incremental');
    assert.deepEqual(ciPrRes.files, [
      'frontend/src/app.tsx',
      'frontend/src/new-file.tsx',
      'server/main.ts',
    ]);

    // CI workflow_dispatch falls back to full
    const ciDispatchRes = resolveFormatTargets(root, {
      forceFull: false,
      env: {
        GITHUB_ACTIONS: 'true',
        GITHUB_EVENT_NAME: 'workflow_dispatch',
      },
    });
    assert.equal(ciDispatchRes.mode, 'full');

    // Forced full mode always returns full
    const forcedRes = resolveFormatTargets(root, { forceFull: true, env: {} });
    assert.equal(forcedRes.mode, 'full');
    assert.equal(forcedRes.reason, 'forced');

    // Config edit triggers automatic full fallback
    await writeFile(join(root, '.prettierrc.json'), '{"singleQuote":false}\n');
    const configRes = resolveFormatTargets(root, { forceFull: false, env: {} });
    assert.equal(configRes.mode, 'full');
    assert.equal(configRes.reason, 'config-changed');
  } finally {
    await rm(root, { recursive: true, force: true });
    await rm(nonGitRoot, { recursive: true, force: true });
  }
});
