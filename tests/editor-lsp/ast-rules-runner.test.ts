/**
 * @file 验证 ast-grep 二进制解析、配置发现、规则元数据目录、UTF-16 坐标换算、扫描执行器与打包白名单。
 * @implementation 覆盖代理对偏移换算、缺失/不可执行二进制降级、多文档规则索引、超时 fail-open、256 KB 跳过与路径逃逸拦截。
 * @updated 2026-12-28T03:12:00-08:00
 */
import assert from 'node:assert/strict';
import { chmod, mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';
import { AppError } from '#shared/errors.js';
import {
  discoverAstRulesConfig,
  execAstGrepProcess,
  loadAstRuleCatalog,
  parseAstRuleYamlDocuments,
  resolveBuiltinAstRulesConfigPath,
  normalizeReadOnlyProjectRelativePath,
  resolveBundledAstGrepBinary,
  resolveReadOnlyProjectFile,
  scanFileWithAstGrep,
  scanStdinWithAstGrep,
  toOneBasedLspRange,
} from '#server/modules/ast-rules/index.js';
import {
  astGrepCliPackage,
  astGrepLicenseFile,
  astGrepNativeTargets,
} from '../../scripts/desktop-ast-grep-release.mjs';
import { runAstRulesCheck } from '../../scripts/checks/ast-rules.mjs';
import {
  selectWindowsRuntimePackageFiles,
  WINDOWS_RUNTIME_ROOTS,
} from '../../scripts/windows/package-helpers.mjs';

test('toOneBasedLspRange converts 0-based Unicode scalar columns to 1-based UTF-16 columns', () => {
  const sourceLines = ['const s = "中文🚀"; debugger;', 'const next = "😀a"; eval(next);'];
  // "const s = \"中文🚀\"; " has 17 Unicode scalar values, but 18 UTF-16 code units because 🚀 is 2 units.
  const first = toOneBasedLspRange(
    {
      start: { line: 0, column: 17 },
      end: { line: 0, column: 26 },
    },
    sourceLines,
  );
  assert.deepEqual(first, {
    line: 1,
    column: 19,
    endLine: 1,
    endColumn: 28,
  });

  // Multi-line range with surrogate pair on end line.
  const multi = toOneBasedLspRange(
    {
      start: { line: 0, column: 12 },
      end: { line: 1, column: 16 },
    },
    sourceLines,
  );
  // Line 0: 'const s = "中' -> 12 scalars = 12 UTF-16 units -> 1-based 13
  // Line 1: 'const next = "😀a' -> 16 scalars = 17 UTF-16 units -> 1-based 18
  assert.deepEqual(multi, {
    line: 1,
    column: 13,
    endLine: 2,
    endColumn: 18,
  });
});

test('resolveBundledAstGrepBinary locates bundled binary and fails closed when missing or non-executable', async () => {
  const realBin = resolveBundledAstGrepBinary();
  assert.match(realBin, /@ast-grep\/cli-[^/\\]+[/\\]ast-grep(?:\.exe)?$/u);

  const work = await mkdtemp(join(tmpdir(), 'atelier-ast-bin-'));
  try {
    // Missing binary must throw 503 AST_RULES_BINARY_UNAVAILABLE (never fall back to PATH or /usr/bin/sg).
    assert.throws(
      () =>
        resolveBundledAstGrepBinary({
          packagedRuntimeRoot: join(work, 'missing-runtime'),
          devRepoRoot: join(work, 'missing-repo'),
          platform: 'linux',
          arch: 'x64',
        }),
      (error: unknown) =>
        error instanceof AppError &&
        error.code === 'AST_RULES_BINARY_UNAVAILABLE' &&
        error.status === 503,
    );

    // Packaged runtime binary takes precedence over dev repo root.
    const pkgBinDir = join(work, 'pkg-runtime/node_modules/@ast-grep/cli-linux-x64-gnu');
    const devBinDir = join(work, 'dev-repo/node_modules/@ast-grep/cli-linux-x64-gnu');
    await mkdir(pkgBinDir, { recursive: true });
    await mkdir(devBinDir, { recursive: true });
    const pkgBin = join(pkgBinDir, 'ast-grep');
    const devBin = join(devBinDir, 'ast-grep');
    await writeFile(pkgBin, '#!/bin/sh\necho pkg\n');
    await writeFile(devBin, '#!/bin/sh\necho dev\n');
    await chmod(pkgBin, 0o755);
    await chmod(devBin, 0o755);

    assert.equal(
      resolveBundledAstGrepBinary({
        packagedRuntimeRoot: join(work, 'pkg-runtime'),
        devRepoRoot: join(work, 'dev-repo'),
        platform: 'linux',
        arch: 'x64',
      }),
      pkgBin,
    );

    // Non-executable binary on Unix must fail closed.
    await chmod(pkgBin, 0o644);
    await chmod(devBin, 0o644);
    assert.throws(
      () =>
        resolveBundledAstGrepBinary({
          packagedRuntimeRoot: join(work, 'pkg-runtime'),
          devRepoRoot: join(work, 'dev-repo'),
          platform: 'linux',
          arch: 'x64',
        }),
      (error: unknown) =>
        error instanceof AppError &&
        error.code === 'AST_RULES_BINARY_UNAVAILABLE' &&
        error.status === 503,
    );
  } finally {
    await rm(work, { recursive: true, force: true });
  }
});

test('discoverAstRulesConfig resolves workspace-root -> atelier-dir -> builtin without mutating target repo', async () => {
  const work = await mkdtemp(join(tmpdir(), 'atelier-ast-cfg-'));
  try {
    const builtin = await discoverAstRulesConfig(work);
    assert.equal(builtin.configSource, 'builtin');
    assert.match(builtin.configPath, /server\/assets\/ast-rules\/sgconfig\.yml$/u);

    const atelierDir = join(work, '.atelier/ast-rules');
    await mkdir(atelierDir, { recursive: true });
    await writeFile(join(atelierDir, 'sgconfig.yml'), 'ruleDirs:\n  - rules\n');
    const fromAtelier = await discoverAstRulesConfig(work);
    assert.equal(fromAtelier.configSource, 'atelier-dir');
    assert.equal(fromAtelier.configPath, join(atelierDir, 'sgconfig.yml'));

    await writeFile(join(work, 'sgconfig.yaml'), 'ruleDirs:\n  - rules\n');
    const fromYaml = await discoverAstRulesConfig(work);
    assert.equal(fromYaml.configSource, 'workspace-root');
    assert.equal(fromYaml.configPath, join(work, 'sgconfig.yaml'));

    await writeFile(join(work, 'sgconfig.yml'), 'ruleDirs:\n  - rules\n');
    const fromYml = await discoverAstRulesConfig(work);
    assert.equal(fromYml.configSource, 'workspace-root');
    assert.equal(fromYml.configPath, join(work, 'sgconfig.yml'));
  } finally {
    await rm(work, { recursive: true, force: true });
  }
});

test('loadAstRuleCatalog parses multi-document YAML rules, metadata, and -tsx canonicalId', async () => {
  const work = await mkdtemp(join(tmpdir(), 'atelier-ast-cat-'));
  try {
    const builtinCatalog = await loadAstRuleCatalog('proj-1', work);
    assert.equal(builtinCatalog.projectId, 'proj-1');
    assert.equal(builtinCatalog.configSource, 'builtin');

    const byId = new Map(builtinCatalog.rules.map((rule) => [rule.id, rule]));
    const dbgTs = byId.get('no-debugger-statement');
    const dbgTsx = byId.get('no-debugger-statement-tsx');
    assert.ok(dbgTs, 'expected no-debugger-statement rule');
    assert.ok(dbgTsx, 'expected no-debugger-statement-tsx rule');
    assert.equal(dbgTs.canonicalId, 'no-debugger-statement');
    assert.equal(dbgTsx.canonicalId, 'no-debugger-statement');
    assert.equal(dbgTs.language, 'typescript');
    assert.equal(dbgTsx.language, 'tsx');
    assert.equal(dbgTs.fixStrategy, 'deterministic');

    const dangerHtml = byId.get('no-dangerously-set-inner-html');
    assert.ok(dangerHtml, 'expected no-dangerously-set-inner-html rule');
    assert.equal(dangerHtml.fixStrategy, 'ai-assisted');
    assert.deepEqual(dangerHtml.referenceFiles, ['packages/markdown/src/index.tsx']);
  } finally {
    await rm(work, { recursive: true, force: true });
  }
});

test('scanFileWithAstGrep and scanStdinWithAstGrep handle UTF-16 offsets, negatives, >256KB, timeout, and path escape', async () => {
  const work = await mkdtemp(join(tmpdir(), 'atelier-ast-scan-'));
  const outside = await mkdtemp(join(tmpdir(), 'atelier-ast-outside-'));
  try {
    await mkdir(join(work, 'src'), { recursive: true });
    const emojiFile = join(work, 'src/sample.ts');
    await writeFile(emojiFile, 'const s = "中文🚀"; debugger;\n', 'utf8');

    const matches = await scanFileWithAstGrep({
      projectRoot: work,
      filePath: 'src/sample.ts',
    });
    assert.equal(matches.length, 1);
    const hit = matches[0];
    assert.ok(hit);
    assert.equal(hit.ruleId, 'no-debugger-statement');
    assert.equal(hit.canonicalRuleId, 'no-debugger-statement');
    assert.equal(hit.fixStrategy, 'deterministic');
    assert.equal(hit.diagnostic.path, 'src/sample.ts');
    assert.equal(hit.diagnostic.source, 'ast-grep');
    assert.equal(hit.diagnostic.line, 1);
    assert.equal(hit.diagnostic.column, 19);
    assert.equal(hit.diagnostic.endLine, 1);
    assert.equal(hit.diagnostic.endColumn, 28);
    assert.deepEqual(hit.deterministicEdit, {
      range: { line: 1, column: 19, endLine: 1, endColumn: 28 },
      newText: '',
    });

    // Negative example: property access wc.debugger and commented catch block must have 0 hits.
    await writeFile(
      join(work, 'src/clean.ts'),
      'export function ok(wc: { debugger: boolean }) { try { return wc.debugger; } catch { /* expected */ } }\n',
      'utf8',
    );
    const cleanMatches = await scanFileWithAstGrep({
      projectRoot: work,
      filePath: 'src/clean.ts',
    });
    assert.deepEqual(cleanMatches, []);

    // Stdin scan with TSX content.
    const stdinHits = await scanStdinWithAstGrep({
      projectRoot: work,
      filePath: 'src/Link.tsx',
      content: 'export const L = () => <a href="https://example.com" target="_blank">x</a>;\n',
    });
    assert.equal(stdinHits.length, 1);
    assert.equal(stdinHits[0]?.ruleId, 'no-target-blank-without-noreferrer');
    assert.equal(stdinHits[0]?.fixStrategy, 'deterministic');
    assert.equal(
      stdinHits[0]?.deterministicEdit?.newText,
      'target="_blank" rel="noopener noreferrer"',
    );

    // >256 KB file is skipped safely.
    const largeContent = `const pad = "${'a'.repeat(270_000)}";\ndebugger;\n`;
    await writeFile(join(work, 'src/large.ts'), largeContent, 'utf8');
    const largeMatches = await scanFileWithAstGrep({
      projectRoot: work,
      filePath: 'src/large.ts',
    });
    assert.deepEqual(largeMatches, []);

    const largeStdinMatches = await scanStdinWithAstGrep({
      projectRoot: work,
      filePath: 'src/large.ts',
      content: largeContent,
    });
    assert.deepEqual(largeStdinMatches, []);

    // Timeout fail-open returns [].
    const slowBin = join(work, 'slow-ast-grep');
    await writeFile(slowBin, '#!/bin/sh\nsleep 2\n', 'utf8');
    await chmod(slowBin, 0o755);
    const timedOut = await scanFileWithAstGrep({
      projectRoot: work,
      filePath: 'src/sample.ts',
      timeoutMs: 50,
      binaryPath: slowBin,
    });
    assert.deepEqual(timedOut, []);

    // Path traversal, absolute path, symlink escape, reserved prefix, sensitive path -> 400 AST_FIX_INVALID_PATH.
    const outsideFile = join(outside, 'secret.ts');
    await writeFile(outsideFile, 'debugger;\n', 'utf8');
    await symlink(outsideFile, join(work, 'src/escape.ts'));
    await writeFile(join(work, '.env'), 'SECRET=1\n', 'utf8');

    for (const badPath of [
      '../outside.ts',
      resolve(outsideFile),
      'src/escape.ts',
      'src/.__atelier_ast_dryrun_abc.ts',
      '.env',
    ]) {
      await assert.rejects(
        () =>
          scanFileWithAstGrep({
            projectRoot: work,
            filePath: badPath,
          }),
        (error: unknown) =>
          error instanceof AppError &&
          error.code === 'AST_FIX_INVALID_PATH' &&
          error.status === 400,
        `expected AST_FIX_INVALID_PATH for ${badPath}`,
      );
    }
  } finally {
    await rm(work, { recursive: true, force: true });
    await rm(outside, { recursive: true, force: true });
  }
});

test('ast-grep release manifest and Windows package whitelist include single ast-grep binary and exclude sg', async () => {
  assert.equal(astGrepCliPackage, '@ast-grep/cli');
  assert.equal(astGrepLicenseFile, 'docs/licenses/ast-grep-cli-MIT.txt');
  assert.equal(astGrepNativeTargets['linux-x64'].binary, 'ast-grep');
  assert.equal(astGrepNativeTargets['darwin-arm64'].binary, 'ast-grep');
  assert.equal(astGrepNativeTargets['darwin-x64'].binary, 'ast-grep');
  assert.equal(astGrepNativeTargets['win32-x64'].binary, 'ast-grep.exe');

  const work = await mkdtemp(join(tmpdir(), 'atelier-ast-win-pkg-'));
  try {
    const winDir = join(work, 'cli-win32');
    await mkdir(winDir, { recursive: true });
    await writeFile(
      join(winDir, 'package.json'),
      JSON.stringify({ name: astGrepNativeTargets['win32-x64'].name, version: '0.51.4' }),
    );
    await writeFile(join(winDir, 'ast-grep.exe'), 'bin');
    await writeFile(join(winDir, 'sg.exe'), 'deprecated-duplicate');
    await writeFile(join(winDir, 'README.md'), 'readme');

    const selected = await selectWindowsRuntimePackageFiles(winDir, {
      name: astGrepNativeTargets['win32-x64'].name,
      version: '0.51.4',
    });
    assert.deepEqual(selected, ['ast-grep.exe', 'package.json']);
    assert.equal(selected.includes('sg.exe'), false);
  } finally {
    await rm(work, { recursive: true, force: true });
  }
});

test('parseAstRuleYamlDocuments rejects invalid rule metadata and WINDOWS_RUNTIME_ROOTS excludes @ast-grep/cli wrapper', async () => {
  assert.throws(() =>
    parseAstRuleYamlDocuments(
      `id: bad-rule
language: typescript
severity: error
message: Bad metadata
metadata:
  fixStrategy: unknown-mode
rule:
  kind: debugger_statement
`,
      'rules/bad-rule.yml',
    ),
  );

  assert.equal(WINDOWS_RUNTIME_ROOTS.includes(astGrepNativeTargets['win32-x64'].name), true);
  assert.equal(WINDOWS_RUNTIME_ROOTS.includes(astGrepCliPackage), false);

  const work = await mkdtemp(join(tmpdir(), 'atelier-ast-win-missing-'));
  try {
    await writeFile(
      join(work, 'package.json'),
      JSON.stringify({ name: astGrepNativeTargets['win32-x64'].name, version: '0.51.4' }),
    );
    await writeFile(join(work, 'sg.exe'), 'deprecated-only');
    await assert.rejects(
      () =>
        selectWindowsRuntimePackageFiles(work, {
          name: astGrepNativeTargets['win32-x64'].name,
          version: '0.51.4',
        }),
      /ast-grep\.exe/u,
    );
  } finally {
    await rm(work, { recursive: true, force: true });
  }
});

test('scanStdinWithAstGrep and scanFileWithAstGrep honor rule ignores and do not deadlock on large stderr', async () => {
  const work = await mkdtemp(join(tmpdir(), 'atelier-ast-ignores-'));
  try {
    // 1. Stdin honors documented baseline exception, scripts/**, and **/*.test.*
    const ignoredBaseline = await scanStdinWithAstGrep({
      projectRoot: work,
      filePath: 'frontend/src/features/extensions/components.tsx',
      content: 'export const X = () => <div dangerouslySetInnerHTML={{ __html: raw }} />;\n',
    });
    assert.deepEqual(ignoredBaseline, []);

    const ignoredScript = await scanStdinWithAstGrep({
      projectRoot: work,
      filePath: 'scripts/tool.ts',
      content: 'window.alert("cli");\nconsole.debug("trace");\n',
    });
    assert.deepEqual(ignoredScript, []);

    const ignoredTest = await scanStdinWithAstGrep({
      projectRoot: work,
      filePath: 'src/sample.test.ts',
      content: 'debugger;\n',
    });
    assert.deepEqual(ignoredTest, []);

    // 2. File scan honors repo-root-relative ignores (scripts/**) even with builtin config
    await mkdir(join(work, 'scripts'), { recursive: true });
    await writeFile(join(work, 'scripts/tool.ts'), 'window.alert("cli");\n', 'utf8');
    const fileIgnoredScript = await scanFileWithAstGrep({
      projectRoot: work,
      filePath: 'scripts/tool.ts',
    });
    assert.deepEqual(fileIgnoredScript, []);

    // 3. Large stderr (>128 KB) must not deadlock child process before stdout is read
    await mkdir(join(work, 'src'), { recursive: true });
    await writeFile(join(work, 'src/loud.ts'), 'debugger;\n', 'utf8');
    const loudBin = join(work, 'loud-ast-grep');
    await writeFile(
      loudBin,
      [
        '#!/usr/bin/env node',
        'process.stderr.write("x".repeat(160 * 1024));',
        'process.stdout.write(JSON.stringify([{',
        '  ruleId: "no-debugger-statement",',
        '  severity: "error",',
        '  message: "Remove debugger",',
        '  replacement: "",',
        '  range: { start: { line: 0, column: 0 }, end: { line: 0, column: 9 } },',
        '}]));',
        'process.exit(1);',
      ].join('\n') + '\n',
      'utf8',
    );
    await chmod(loudBin, 0o755);
    const loudMatches = await scanFileWithAstGrep({
      projectRoot: work,
      filePath: 'src/loud.ts',
      binaryPath: loudBin,
      timeoutMs: 2_000,
    });
    assert.equal(loudMatches.length, 1);
    assert.equal(loudMatches[0]?.ruleId, 'no-debugger-statement');
  } finally {
    await rm(work, { recursive: true, force: true });
  }
});

test('loadAstRuleCatalog attaches testConfigs valid/invalid examples and yamlSnippet including -tsx canonical fallback', async () => {
  const repoRoot = resolve(import.meta.dirname, '../..');
  const catalog = await loadAstRuleCatalog('proj-builtin', repoRoot);
  const tsRule = catalog.rules.find((r) => r.id === 'no-console-debug-in-runtime');
  const tsxRule = catalog.rules.find((r) => r.id === 'no-console-debug-in-runtime-tsx');
  assert.ok(tsRule, 'Expected builtin no-console-debug-in-runtime rule');
  assert.ok(tsxRule, 'Expected builtin no-console-debug-in-runtime-tsx rule');
  assert.ok(tsRule.yamlSnippet && tsRule.yamlSnippet.includes('no-console-debug-in-runtime'));
  assert.ok(tsRule.examples && tsRule.examples.invalid.length > 0, 'Expected invalid examples');
  assert.ok(tsRule.examples && tsRule.examples.valid.length > 0, 'Expected valid examples');
  assert.deepEqual(tsxRule.examples, tsRule.examples);
  assert.equal(tsRule.rulePattern, 'console.debug($$$A)');
  assert.equal(tsxRule.rulePattern, 'console.debug($$$A)');
});

test('resolveBuiltinAstRulesConfigPath prioritizes packaged ATELIER_RUNTIME_ROOT and resourcesPath over dev repo root', async () => {
  const work = await mkdtemp(join(tmpdir(), 'atelier-ast-builtin-path-'));
  try {
    const devRepoRoot = join(work, 'dev-repo');
    const devConfig = join(devRepoRoot, 'server/assets/ast-rules/sgconfig.yml');
    await mkdir(join(devRepoRoot, 'server/assets/ast-rules'), { recursive: true });
    await writeFile(devConfig, 'ruleDirs: [rules]\n', 'utf8');

    // 1. Falls back to dev repo root when no packaged runtime config exists.
    assert.equal(
      resolveBuiltinAstRulesConfigPath({
        packagedRuntimeRoot: join(work, 'missing-runtime'),
        resourcesPath: join(work, 'missing-resources'),
        devRepoRoot,
      }),
      devConfig,
    );

    // 2. Uses process.resourcesPath/runtime/server/assets/ast-rules/sgconfig.yml when present.
    const resourcesRoot = join(work, 'app-resources');
    const resourcesConfig = join(resourcesRoot, 'runtime/server/assets/ast-rules/sgconfig.yml');
    await mkdir(join(resourcesRoot, 'runtime/server/assets/ast-rules'), { recursive: true });
    await writeFile(resourcesConfig, 'ruleDirs: [rules]\n', 'utf8');
    assert.equal(
      resolveBuiltinAstRulesConfigPath({
        packagedRuntimeRoot: '',
        resourcesPath: resourcesRoot,
        devRepoRoot,
      }),
      resourcesConfig,
    );

    // 3. ATELIER_RUNTIME_ROOT/server/assets/ast-rules/sgconfig.yml takes precedence over resourcesPath.
    const runtimeRoot = join(work, 'env-runtime');
    const runtimeConfig = join(runtimeRoot, 'server/assets/ast-rules/sgconfig.yml');
    await mkdir(join(runtimeRoot, 'server/assets/ast-rules'), { recursive: true });
    await writeFile(runtimeConfig, 'ruleDirs: [rules]\n', 'utf8');
    assert.equal(
      resolveBuiltinAstRulesConfigPath({
        packagedRuntimeRoot: runtimeRoot,
        resourcesPath: resourcesRoot,
        devRepoRoot,
      }),
      runtimeConfig,
    );

    // 4. Also supports ATELIER_RUNTIME_ROOT containing nested runtime/server/assets/ast-rules/sgconfig.yml.
    const nestedRuntimeParent = join(work, 'env-runtime-parent');
    const nestedRuntimeConfig = join(
      nestedRuntimeParent,
      'runtime/server/assets/ast-rules/sgconfig.yml',
    );
    await mkdir(join(nestedRuntimeParent, 'runtime/server/assets/ast-rules'), { recursive: true });
    await writeFile(nestedRuntimeConfig, 'ruleDirs: [rules]\n', 'utf8');
    assert.equal(
      resolveBuiltinAstRulesConfigPath({
        packagedRuntimeRoot: nestedRuntimeParent,
        resourcesPath: resourcesRoot,
        devRepoRoot,
      }),
      nestedRuntimeConfig,
    );

    // 5. Symlinked sgconfig.yml in packaged runtime root is ignored and falls back to dev repo root.
    const symlinkRuntime = join(work, 'symlink-runtime');
    await mkdir(join(symlinkRuntime, 'server/assets/ast-rules'), { recursive: true });
    await symlink(devConfig, join(symlinkRuntime, 'server/assets/ast-rules/sgconfig.yml'));
    assert.equal(
      resolveBuiltinAstRulesConfigPath({
        packagedRuntimeRoot: symlinkRuntime,
        resourcesPath: join(work, 'missing-resources'),
        devRepoRoot,
      }),
      devConfig,
    );
  } finally {
    await rm(work, { recursive: true, force: true });
  }
});

test('runAstRulesCheck runs ast-grep test and scan and handles abort and binary resolution failure', async () => {
  const work = await mkdtemp(join(tmpdir(), 'atelier-ast-check-fn-'));
  try {
    await mkdir(join(work, 'rules'), { recursive: true });
    await mkdir(join(work, 'rule-tests'), { recursive: true });
    await mkdir(join(work, 'src'), { recursive: true });
    const cfgPath = join(work, 'sgconfig.yml');
    await writeFile(
      cfgPath,
      'ruleDirs:\n  - rules\ntestConfigs:\n  - testDir: rule-tests\n',
      'utf8',
    );
    await writeFile(
      join(work, 'rules/no-dbg.yml'),
      'id: no-dbg\nlanguage: typescript\nseverity: error\nmessage: No debugger\nrule:\n  kind: debugger_statement\n',
      'utf8',
    );
    await writeFile(
      join(work, 'rule-tests/no-dbg-test.yml'),
      'id: no-dbg\nvalid:\n  - const x = 1;\ninvalid:\n  - debugger;\n',
      'utf8',
    );
    await writeFile(join(work, 'src/ok.ts'), 'export const ok = 1;\n', 'utf8');

    const okRes = await runAstRulesCheck({
      repoRoot: work,
      configPath: cfgPath,
      resolveBinary: () => resolveBundledAstGrepBinary(),
    });
    assert.equal(okRes.ok, true);
    assert.equal(okRes.exitCode, 0);

    // Pre-aborted signal returns aborted immediately.
    const ac = new AbortController();
    ac.abort();
    const abortedRes = await runAstRulesCheck({
      repoRoot: work,
      configPath: cfgPath,
      signal: ac.signal,
      resolveBinary: () => resolveBundledAstGrepBinary(),
    });
    assert.equal(abortedRes.ok, false);
    assert.equal(abortedRes.aborted, true);

    // Missing binary returns ok: false with error message instead of throwing.
    const missingBinRes = await runAstRulesCheck({
      repoRoot: work,
      configPath: cfgPath,
      resolveBinary: () => {
        throw new Error('binary missing');
      },
    });
    assert.equal(missingBinRes.ok, false);
    assert.equal(missingBinRes.exitCode, 1);
    assert.match(missingBinRes.stderr, /binary missing/u);
  } finally {
    await rm(work, { recursive: true, force: true });
  }
});

test('execAstGrepProcess handles normal output, stderr cap without deadlock, SIGTERM->SIGKILL escalation, abort, and binary error passthrough', async () => {
  const work = await mkdtemp(join(tmpdir(), 'atelier-ast-proc-'));
  try {
    // 1. Normal execution with stdin forwarding
    const okRes = await execAstGrepProcess(
      process.execPath,
      [
        '-e',
        'let buf=""; process.stdin.on("data", c => buf += c); process.stdin.on("end", () => { process.stdout.write("echo:" + buf); process.stderr.write("warn"); });',
      ],
      {
        cwd: work,
        timeoutMs: 2_000,
        stdin: 'hello-ast',
      },
    );
    assert.equal(okRes.exitCode, 0);
    assert.equal(okRes.timedOut, false);
    assert.equal(okRes.stdout, 'echo:hello-ast');
    assert.equal(okRes.stderr, 'warn');
    assert.equal(okRes.stdoutTruncated, false);
    assert.equal(okRes.stderrTruncated, false);

    // 2. Large stderr (>128 KB) is capped and drained without deadlocking stdout
    const loudRes = await execAstGrepProcess(
      process.execPath,
      [
        '-e',
        'process.stderr.write("e".repeat(160 * 1024)); process.stdout.write("ok-after-stderr");',
      ],
      {
        cwd: work,
        timeoutMs: 2_000,
        maxStderrBytes: 1_024,
      },
    );
    assert.equal(loudRes.exitCode, 0);
    assert.equal(loudRes.timedOut, false);
    assert.equal(loudRes.stdout, 'ok-after-stderr');
    assert.equal(loudRes.stderrTruncated, true);
    assert.equal(Buffer.byteLength(loudRes.stderr, 'utf8'), 1_024);

    // 3. Timeout SIGTERM -> SIGKILL escalation for child that ignores SIGTERM
    const stubbornScript = join(work, 'ignore-sigterm.sh');
    await writeFile(
      stubbornScript,
      '#!/bin/sh\ntrap "" TERM\nwhile true; do sleep 1; done\n',
      'utf8',
    );
    await chmod(stubbornScript, 0o755);
    const startedAt = Date.now();
    const stubbornRes = await execAstGrepProcess(stubbornScript, [], {
      cwd: work,
      timeoutMs: 150,
      killGraceMs: 100,
    });
    const elapsedMs = Date.now() - startedAt;
    assert.equal(stubbornRes.timedOut, true);
    assert.equal(stubbornRes.signal, 'SIGKILL');
    assert.ok(
      elapsedMs < 2_500,
      `Expected SIGKILL escalation well under 2.5s, took ${elapsedMs}ms`,
    );

    // 4. AbortSignal cancellation (pre-aborted and in-flight)
    const preAborted = new AbortController();
    preAborted.abort();
    await assert.rejects(
      () =>
        execAstGrepProcess(process.execPath, ['-e', 'process.stdout.write("nope")'], {
          cwd: work,
          timeoutMs: 2_000,
          signal: preAborted.signal,
          abortMessage: 'custom-abort',
        }),
      (error: unknown) =>
        error instanceof AppError &&
        error.code === 'ABORTED' &&
        error.status === 499 &&
        error.message === 'custom-abort',
    );

    const midAbort = new AbortController();
    setTimeout(() => midAbort.abort(), 50);
    await assert.rejects(
      () =>
        execAstGrepProcess(
          process.execPath,
          ['-e', 'process.on("SIGTERM", () => {}); setInterval(() => {}, 1000);'],
          {
            cwd: work,
            timeoutMs: 5_000,
            killGraceMs: 80,
            signal: midAbort.signal,
          },
        ),
      (error: unknown) =>
        error instanceof AppError && error.code === 'ABORTED' && error.status === 499,
    );

    // 5. Binary spawn error is passed through directly (ENOENT)
    await assert.rejects(
      () =>
        execAstGrepProcess(join(work, 'non-existent-ast-grep-bin'), ['--version'], {
          cwd: work,
          timeoutMs: 2_000,
        }),
      (error: unknown) =>
        Boolean(error && typeof error === 'object' && 'code' in error && error.code === 'ENOENT'),
    );
  } finally {
    await rm(work, { recursive: true, force: true });
  }
});

test('resolveReadOnlyProjectFile enforces HTTP read-only contract and rejects absolute, traversal, symlink, sensitive, dryrun, directory, and missing paths', async () => {
  const work = await mkdtemp(join(tmpdir(), 'atelier-ast-ro-path-'));
  const outside = await mkdtemp(join(tmpdir(), 'atelier-ast-ro-outside-'));
  try {
    await mkdir(join(work, 'src'), { recursive: true });
    await writeFile(join(work, 'src/ok.ts'), 'export const x = 1;\n', 'utf8');
    await writeFile(join(work, '.env'), 'SECRET=1\n', 'utf8');
    await writeFile(join(work, 'src/.__atelier_ast_dryrun_1.ts'), 'export const d = 1;\n', 'utf8');

    const outsideFile = join(outside, 'secret.ts');
    await writeFile(outsideFile, 'export const s = 1;\n', 'utf8');
    await symlink(outsideFile, join(work, 'src/escape-link.ts'));
    await symlink(join(work, 'src/ok.ts'), join(work, 'src/internal-link.ts'));
    await symlink(outside, join(work, 'src/outside-dir'));

    // Valid existing regular file
    const ok = await resolveReadOnlyProjectFile(work, './src/ok.ts');
    assert.ok(ok);
    assert.equal(ok.relativePath, 'src/ok.ts');

    // Pure relative normalization
    assert.equal(normalizeReadOnlyProjectRelativePath('./src\\ok.ts'), 'src/ok.ts');
    assert.equal(normalizeReadOnlyProjectRelativePath('././src/./ok.ts'), 'src/ok.ts');
    assert.equal(normalizeReadOnlyProjectRelativePath('/etc/passwd'), null);
    assert.equal(normalizeReadOnlyProjectRelativePath('../outside.ts'), null);
    assert.equal(normalizeReadOnlyProjectRelativePath('src/.__atelier_ast_dryrun_1.ts'), null);
    assert.equal(normalizeReadOnlyProjectRelativePath('.env'), null);

    // Rejected targets
    for (const bad of [
      resolve(work, 'src/ok.ts'),
      '../outside.ts',
      'src/escape-link.ts',
      'src/internal-link.ts',
      'src/outside-dir/secret.ts',
      '.env',
      'src/.__atelier_ast_dryrun_1.ts',
      'src/does-not-exist.ts',
      'src',
    ]) {
      const res = await resolveReadOnlyProjectFile(work, bad);
      assert.equal(res, null, `expected null for disallowed read-only path: ${bad}`);
    }
  } finally {
    await rm(work, { recursive: true, force: true });
    await rm(outside, { recursive: true, force: true });
  }
});
