/**
 * @file 验证 shared/ast-rules/targets.ts 零依赖纯数据约束及服务端二进制解析与桌面打包清单的 4 平台一致性。
 * @implementation 覆盖 4 平台目标映射、resolveAstGrepPlatformTarget 边界查询、无 node:/#server/#desktop/electron/AppError 导入、desktop-ast-grep-release 同步映射与 resolveBundledAstGrepBinary 端到端一致性。
 * @updated 2026-12-28T03:07:00-08:00
 */
import assert from 'node:assert/strict';
import { chmod, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  AST_GREP_CLI_PACKAGE,
  AST_GREP_PLATFORM_TARGETS,
  resolveAstGrepPlatformTarget,
  type AstGrepPlatformTargetKey,
} from '#shared/ast-rules/targets.js';
import { AppError } from '#shared/errors.js';
import { resolveBundledAstGrepBinary } from '#server/modules/ast-rules/index.js';
import {
  astGrepCliPackage,
  astGrepNativeTargets,
} from '../../scripts/desktop-ast-grep-release.mjs';

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');

const EXPECTED_TARGET_KEYS: readonly AstGrepPlatformTargetKey[] = [
  'darwin-arm64',
  'darwin-x64',
  'linux-x64',
  'win32-x64',
];

test('AST_GREP_PLATFORM_TARGETS declares all 4 platform targets with single ast-grep binary', () => {
  assert.equal(AST_GREP_CLI_PACKAGE, '@ast-grep/cli');
  assert.deepEqual(Object.keys(AST_GREP_PLATFORM_TARGETS).sort(), [...EXPECTED_TARGET_KEYS]);

  assert.deepEqual(AST_GREP_PLATFORM_TARGETS['linux-x64'], {
    platform: 'linux',
    arch: 'x64',
    packageName: '@ast-grep/cli-linux-x64-gnu',
    binaryName: 'ast-grep',
  });
  assert.deepEqual(AST_GREP_PLATFORM_TARGETS['win32-x64'], {
    platform: 'win32',
    arch: 'x64',
    packageName: '@ast-grep/cli-win32-x64-msvc',
    binaryName: 'ast-grep.exe',
  });
  assert.deepEqual(AST_GREP_PLATFORM_TARGETS['darwin-arm64'], {
    platform: 'darwin',
    arch: 'arm64',
    packageName: '@ast-grep/cli-darwin-arm64',
    binaryName: 'ast-grep',
  });
  assert.deepEqual(AST_GREP_PLATFORM_TARGETS['darwin-x64'], {
    platform: 'darwin',
    arch: 'x64',
    packageName: '@ast-grep/cli-darwin-x64',
    binaryName: 'ast-grep',
  });
});

test('resolveAstGrepPlatformTarget resolves supported targets and rejects unsupported, mixed-case, empty, or prototype keys', () => {
  for (const target of Object.values(AST_GREP_PLATFORM_TARGETS)) {
    assert.deepEqual(resolveAstGrepPlatformTarget(target.platform, target.arch), target);
  }

  assert.equal(resolveAstGrepPlatformTarget('linux', 'arm64'), undefined);
  assert.equal(resolveAstGrepPlatformTarget('freebsd', 'x64'), undefined);
  assert.equal(resolveAstGrepPlatformTarget('Linux', 'x64'), undefined);
  assert.equal(resolveAstGrepPlatformTarget('', ''), undefined);
  assert.equal(resolveAstGrepPlatformTarget('__proto__', 'x64'), undefined);
  assert.equal(resolveAstGrepPlatformTarget('constructor', 'toString'), undefined);
  assert.equal(resolveAstGrepPlatformTarget('hasOwnProperty', 'valueOf'), undefined);
});

test('shared/ast-rules/targets.ts stays zero-dependency pure data without node:, #server/, #desktop/, electron, or AppError', async () => {
  const source = await readFile(join(REPO_ROOT, 'shared/ast-rules/targets.ts'), 'utf8');
  assert.doesNotMatch(source, /\bfrom\s+['"][^'"]+['"]/u);
  assert.doesNotMatch(source, /\bimport\s*\(/u);
  assert.doesNotMatch(source, /\brequire\s*\(/u);
  assert.doesNotMatch(source, /\bnode:/u);
  assert.doesNotMatch(source, /#server\//u);
  assert.doesNotMatch(source, /#desktop\//u);
  assert.doesNotMatch(source, /\belectron\b/u);
  assert.doesNotMatch(source, /\bAppError\b/u);
});

test('desktop-ast-grep-release.mts stays in lockstep with shared/ast-rules/targets.ts', () => {
  assert.equal(astGrepCliPackage, AST_GREP_CLI_PACKAGE);

  assert.deepEqual(Object.keys(astGrepNativeTargets).sort(), [...EXPECTED_TARGET_KEYS]);
  assert.deepEqual(Object.keys(AST_GREP_PLATFORM_TARGETS).sort(), [...EXPECTED_TARGET_KEYS]);

  for (const key of EXPECTED_TARGET_KEYS) {
    const sharedTarget = AST_GREP_PLATFORM_TARGETS[key];
    const releaseTarget = astGrepNativeTargets[key];
    assert.equal(releaseTarget.name, sharedTarget.packageName);
    assert.equal(releaseTarget.binary, sharedTarget.binaryName);
  }
});

test('resolveBundledAstGrepBinary resolves all 4 shared targets and fails closed for unsupported platforms', async () => {
  const work = await mkdtemp(join(tmpdir(), 'atelier-ast-targets-'));
  try {
    for (const target of Object.values(AST_GREP_PLATFORM_TARGETS)) {
      const binDir = join(work, 'node_modules', target.packageName);
      await mkdir(binDir, { recursive: true });
      const binPath = join(binDir, target.binaryName);
      await writeFile(binPath, '#!/bin/sh\necho ok\n');
      await chmod(binPath, 0o755);

      const resolved = resolveBundledAstGrepBinary({
        packagedRuntimeRoot: '',
        devRepoRoot: work,
        platform: target.platform,
        arch: target.arch,
      });
      assert.equal(resolved, binPath);
    }

    assert.throws(
      () =>
        resolveBundledAstGrepBinary({
          packagedRuntimeRoot: '',
          devRepoRoot: work,
          platform: 'freebsd',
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
