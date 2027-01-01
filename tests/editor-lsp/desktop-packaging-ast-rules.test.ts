/**
 * @file 验证 Linux 与 Windows 桌面端打包流程对 server/assets/ast-rules/ 的资产纳入、复制与完整性校验。
 * @implementation 覆盖双端打包清单、临时目录复制、sgconfig.yml/rules/rule-tests 缺失、空文件、多余文件与符号链接失败路径，以及打包态内置规则路径解析对齐。
 * @updated 2026-12-28T03:31:00-06:00
 */
import assert from 'node:assert/strict';
import { lstat, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { resolveBuiltinAstRulesConfigPath } from '#server/modules/ast-rules/config-discovery.js';
import {
  LINUX_AST_RULES_ASSET_DIR,
  assertLinuxBundledAstRulesIntegrity,
  selectLinuxRuntimeAstRulesFiles,
  stageLinuxRuntimeAstRules,
} from '../../scripts/linux/package.mjs';
import {
  WINDOWS_AST_RULES_ASSET_DIR,
  WINDOWS_RUNTIME_ASSET_DIRS,
  assertWindowsBundledAstRulesIntegrity,
  selectWindowsRuntimeAstRulesFiles,
  stageWindowsRuntimeAstRules,
} from '../../scripts/windows/package-helpers.mjs';

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');

test('Linux and Windows packaging configs both cover server/assets/ast-rules/ with complete sgconfig, rules, and rule-tests', async () => {
  assert.equal(LINUX_AST_RULES_ASSET_DIR, 'server/assets/ast-rules');
  assert.equal(WINDOWS_AST_RULES_ASSET_DIR, 'server/assets/ast-rules');
  assert.ok(WINDOWS_RUNTIME_ASSET_DIRS.includes('server/assets/ast-rules'));

  const linuxFiles = await selectLinuxRuntimeAstRulesFiles(REPO_ROOT);
  const windowsFiles = await selectWindowsRuntimeAstRulesFiles(REPO_ROOT);

  assert.deepEqual(windowsFiles, linuxFiles);
  assert.ok(linuxFiles.includes('server/assets/ast-rules/sgconfig.yml'));
  assert.ok(
    linuxFiles.some(
      (file) => file.startsWith('server/assets/ast-rules/rules/') && /\.ya?ml$/u.test(file),
    ),
  );
  assert.ok(
    linuxFiles.some(
      (file) => file.startsWith('server/assets/ast-rules/rule-tests/') && /\.ya?ml$/u.test(file),
    ),
  );
});

test('Linux packaging stages server/assets/ast-rules/ into runtime and verifies integrity + packaged resolution', async () => {
  const work = await mkdtemp(join(tmpdir(), 'atelier-linux-ast-rules-'));
  try {
    const resourcesDir = join(work, 'resources');
    const runtimeDir = join(resourcesDir, 'runtime');
    const staged = await stageLinuxRuntimeAstRules(REPO_ROOT, runtimeDir);

    assert.ok(staged.length >= 3);
    assert.ok(
      staged.every((entry) => entry.path.startsWith('resources/runtime/server/assets/ast-rules/')),
    );
    assert.ok(staged.every((entry) => /^[a-f0-9]{64}$/u.test(entry.sha256)));

    const expectedRelPaths = staged.map((entry) =>
      entry.path.replace(/^resources\/runtime\//u, ''),
    );
    const verified = await assertLinuxBundledAstRulesIntegrity(runtimeDir, expectedRelPaths);
    assert.deepEqual(verified, expectedRelPaths);

    const stagedConfig = join(runtimeDir, 'server/assets/ast-rules/sgconfig.yml');
    assert.equal((await lstat(stagedConfig)).isFile(), true);
    assert.equal(
      resolveBuiltinAstRulesConfigPath({
        packagedRuntimeRoot: '',
        resourcesPath: resourcesDir,
        devRepoRoot: join(work, 'missing-dev-root'),
      }),
      stagedConfig,
    );

    // Failure path: unexpected extra YAML file
    const extraRule = join(runtimeDir, 'server/assets/ast-rules/rules/unexpected-extra.yml');
    await writeFile(extraRule, 'id: extra\n');
    await assert.rejects(
      () => assertLinuxBundledAstRulesIntegrity(runtimeDir, expectedRelPaths),
      /unexpected extra/iu,
    );
    await rm(extraRule);

    // Failure path: empty rule YAML file
    const firstRule = expectedRelPaths.find((file) =>
      file.startsWith('server/assets/ast-rules/rules/'),
    );
    assert.ok(firstRule);
    await writeFile(join(runtimeDir, firstRule), '');
    await assert.rejects(
      () => assertLinuxBundledAstRulesIntegrity(runtimeDir, expectedRelPaths),
      /empty/iu,
    );

    // Failure path: missing expected file
    await rm(join(runtimeDir, firstRule));
    await assert.rejects(
      () => assertLinuxBundledAstRulesIntegrity(runtimeDir, expectedRelPaths),
      /missing expected/iu,
    );

    // Failure path: missing rule-tests directory
    await rm(join(runtimeDir, 'server/assets/ast-rules/rule-tests'), {
      recursive: true,
      force: true,
    });
    await assert.rejects(() => assertLinuxBundledAstRulesIntegrity(runtimeDir), /rule-tests/iu);

    // Failure path: missing sgconfig.yml
    await rm(stagedConfig);
    await assert.rejects(() => assertLinuxBundledAstRulesIntegrity(runtimeDir), /sgconfig\.yml/iu);
  } finally {
    await rm(work, { recursive: true, force: true });
  }
});

test('Windows packaging helpers stage server/assets/ast-rules/ into runtime and reject incomplete, empty, extra, or symlinked bundles', async () => {
  const work = await mkdtemp(join(tmpdir(), 'atelier-win-ast-rules-'));
  try {
    const resourcesDir = join(work, 'resources');
    const runtimeDir = join(resourcesDir, 'runtime');
    const staged = await stageWindowsRuntimeAstRules(REPO_ROOT, runtimeDir);

    assert.ok(staged.includes('server/assets/ast-rules/sgconfig.yml'));
    const verified = await assertWindowsBundledAstRulesIntegrity(runtimeDir, staged);
    assert.deepEqual(verified, staged);

    const stagedConfig = join(runtimeDir, 'server/assets/ast-rules/sgconfig.yml');
    assert.equal(
      resolveBuiltinAstRulesConfigPath({
        packagedRuntimeRoot: '',
        resourcesPath: resourcesDir,
        devRepoRoot: join(work, 'missing-dev-root'),
      }),
      stagedConfig,
    );

    // Failure path: unexpected extra YAML file
    const extraRule = join(runtimeDir, 'server/assets/ast-rules/rules/stray.yml');
    await writeFile(extraRule, 'id: stray\n');
    await assert.rejects(
      () => assertWindowsBundledAstRulesIntegrity(runtimeDir, staged),
      /unexpected extra/iu,
    );
    await rm(extraRule);

    // Failure path: 0-byte sgconfig.yml
    await writeFile(stagedConfig, '');
    await assert.rejects(() => assertWindowsBundledAstRulesIntegrity(runtimeDir), /empty/iu);

    // Failure path: empty rules directory
    await writeFile(stagedConfig, 'ruleDirs: [rules]\n');
    await rm(join(runtimeDir, 'server/assets/ast-rules/rules'), { recursive: true, force: true });
    await mkdir(join(runtimeDir, 'server/assets/ast-rules/rules'), { recursive: true });
    await assert.rejects(() => assertWindowsBundledAstRulesIntegrity(runtimeDir), /rules/iu);

    // Failure path: missing root directory
    const emptyRoot = join(work, 'missing-root');
    await mkdir(emptyRoot, { recursive: true });
    await assert.rejects(() => selectWindowsRuntimeAstRulesFiles(emptyRoot), /missing/iu);
    await assert.rejects(() => selectLinuxRuntimeAstRulesFiles(emptyRoot), /missing/iu);

    // Failure path: symlinked root asset directory
    const symlinkRoot = join(work, 'symlink-root');
    await mkdir(join(symlinkRoot, 'server/assets'), { recursive: true });
    await symlink(
      join(REPO_ROOT, 'server/assets/ast-rules'),
      join(symlinkRoot, 'server/assets/ast-rules'),
    );
    await assert.rejects(() => selectWindowsRuntimeAstRulesFiles(symlinkRoot), /symlink/iu);
    await assert.rejects(() => selectLinuxRuntimeAstRulesFiles(symlinkRoot), /symlink/iu);

    // Failure path: symlink inside source asset tree
    const badSource = join(work, 'bad-source');
    await mkdir(join(badSource, 'server/assets/ast-rules/rules'), { recursive: true });
    await mkdir(join(badSource, 'server/assets/ast-rules/rule-tests'), { recursive: true });
    await writeFile(join(badSource, 'server/assets/ast-rules/sgconfig.yml'), 'ruleDirs: [rules]\n');
    await writeFile(join(work, 'outside.yml'), 'id: bad\n');
    await symlink(
      join(work, 'outside.yml'),
      join(badSource, 'server/assets/ast-rules/rules/link.yml'),
    );
    await assert.rejects(() => selectWindowsRuntimeAstRulesFiles(badSource), /symlink/iu);
    await assert.rejects(() => selectLinuxRuntimeAstRulesFiles(badSource), /symlink/iu);
  } finally {
    await rm(work, { recursive: true, force: true });
  }
});

test('Linux package.mts invokes ast-rules staging, post-stage integrity assertion, and both archive listing checks', async () => {
  const source = await readFile(join(REPO_ROOT, 'scripts/linux/package.mts'), 'utf8');
  assert.match(source, /stageLinuxRuntimeAstRules\(/u);
  assert.match(source, /assertLinuxBundledAstRulesIntegrity\(/u);
  assert.match(source, /astRulesAssets\.map\(\(asset\) => `atelier\/\$\{asset\.path\}`\)/u);
  assert.match(source, /astRulesAssets\.map\(\(asset\) => `opt\/atelier\/\$\{asset\.path\}`\)/u);
});
