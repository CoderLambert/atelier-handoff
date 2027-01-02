/**
 * @file 测试多分支自动同步合并脚本（CLI 参数解析、保护分支校验、插件产物冲突识别与真实临时 worktree 端到端合并）。
 * @implementation 使用本地临时裸仓库与带脏改动的模拟主工作区验证零干扰合并、幂等跳过已合并分支与远端推送。
 * @updated 2027-01-01T11:02:00-08:00
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import {
  areAllConflictsGeneratedPluginArtifacts,
  isGeneratedPluginArtifactPath,
  loadProfilesFromJson,
  parseSyncCliArgs,
  resolveSyncProfiles,
  syncProfileInTempWorktree,
  validateTargetBranch,
} from '../../scripts/sync-branches.mjs';

test('parseSyncCliArgs parses batch, profile, explicit target/sources, and flags', () => {
  const batchOpts = parseSyncCliArgs(['--batch', 'm2', '--base', 'origin/main', '--push']);
  assert.equal(batchOpts.batch, 'm2');
  assert.equal(batchOpts.base, 'origin/main');
  assert.equal(batchOpts.push, true);
  assert.equal(batchOpts.rebuild, false);

  const explicitOpts = parseSyncCliArgs([
    '--target',
    'test/custom',
    '--sources',
    'origin/feat/a, origin/fix/b-*',
    '--watch',
    '30',
    '--rebuild',
    '--skip-checks',
    '--dry-run',
  ]);
  assert.equal(explicitOpts.target, 'test/custom');
  assert.deepEqual(explicitOpts.sources, ['origin/feat/a', 'origin/fix/b-*']);
  assert.equal(explicitOpts.watchSeconds, 30);
  assert.equal(explicitOpts.rebuild, true);
  assert.equal(explicitOpts.skipChecks, true);
  assert.equal(explicitOpts.dryRun, true);

  assert.throws(() => parseSyncCliArgs(['--watch', '2']), /--watch requires a number >= 5/u);
  assert.throws(() => parseSyncCliArgs(['--unknown']), /Unknown option/u);
});

test('validateTargetBranch blocks protected branches and restricts --rebuild to test/*', () => {
  assert.throws(() => validateTargetBranch('main', false), /protected/u);
  assert.throws(() => validateTargetBranch('master', false), /protected/u);
  assert.throws(() => validateTargetBranch('origin/test/m1', false), /protected/u);
  assert.throws(() => validateTargetBranch('feat/my-branch', true), /restricted to test\/\*/u);

  assert.doesNotThrow(() => validateTargetBranch('test/m1', true));
  assert.doesNotThrow(() => validateTargetBranch('feat/integration', false));
});

test('areAllConflictsGeneratedPluginArtifacts allows only plugin dist/worker bundles', () => {
  assert.equal(
    isGeneratedPluginArtifactPath('examples/plugins/code-explorer-ide/dist/client/index.mjs'),
    true,
  );
  assert.equal(isGeneratedPluginArtifactPath('examples/plugins/api-studio/worker/index.mjs'), true);
  assert.equal(
    isGeneratedPluginArtifactPath('examples/plugins/code-explorer-ide/src/client/i18n.ts'),
    false,
  );

  assert.equal(
    areAllConflictsGeneratedPluginArtifacts([
      'examples/plugins/code-explorer-ide/dist/client/index.mjs',
      'examples/plugins/api-studio/worker/index.mjs',
    ]),
    true,
  );
  assert.equal(
    areAllConflictsGeneratedPluginArtifacts([
      'examples/plugins/code-explorer-ide/dist/client/index.mjs',
      'examples/plugins/code-explorer-ide/src/client/i18n.ts',
    ]),
    false,
  );
  assert.equal(areAllConflictsGeneratedPluginArtifacts([]), false);
});

test('resolveSyncProfiles supports --batch, --target/--sources, and JSON profiles', () => {
  const dir = mkdtempSync(join(tmpdir(), 'atelier-sync-profiles-'));
  try {
    const batchProfiles = resolveSyncProfiles(parseSyncCliArgs(['--batch', 'm2']), dir);
    assert.equal(batchProfiles.length, 1);
    assert.equal(batchProfiles[0]?.target, 'test/m2');
    assert.deepEqual(batchProfiles[0]?.sources, [
      'origin/feat/m2/*',
      'origin/fix/m2/*',
      'origin/chore/m2/*',
    ]);

    mkdirSync(join(dir, '.local'), { recursive: true });
    writeFileSync(
      join(dir, '.local', 'sync-profiles.json'),
      JSON.stringify({
        m1: { target: 'test/m1', base: 'origin/main', sources: ['origin/feat/ide-*'] },
        m2: { target: 'test/m2', base: 'origin/main', sources: ['origin/feat/m2/*'] },
      }),
      'utf8',
    );
    const loaded = loadProfilesFromJson(
      readFileSync(join(dir, '.local', 'sync-profiles.json'), 'utf8'),
    );
    assert.equal(Object.keys(loaded).length, 2);

    const single = resolveSyncProfiles(parseSyncCliArgs(['--profile', 'm1']), dir);
    assert.equal(single.length, 1);
    assert.equal(single[0]?.target, 'test/m1');

    const all = resolveSyncProfiles(parseSyncCliArgs(['--profile', 'all']), dir);
    assert.equal(all.length, 2);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('syncProfileInTempWorktree merges multiple remote branches without touching dirty main workspace', () => {
  const root = mkdtempSync(join(tmpdir(), 'atelier-sync-e2e-'));
  const bareDir = join(root, 'origin.git');
  const workDir = join(root, 'repo');
  const git = (cwd: string, args: readonly string[]) =>
    execFileSync('git', [...args], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });

  try {
    mkdirSync(bareDir, { recursive: true });
    git(bareDir, ['init', '--bare', '-b', 'main']);

    git(root, ['clone', bareDir, workDir]);
    git(workDir, ['config', 'user.email', 'test@atelier.local']);
    git(workDir, ['config', 'user.name', 'Atelier Test']);

    writeFileSync(join(workDir, 'README.md'), '# base\n', 'utf8');
    git(workDir, ['add', 'README.md']);
    git(workDir, ['commit', '-m', 'init']);
    git(workDir, ['push', '-u', 'origin', 'main']);

    // Feature branch 1
    git(workDir, ['checkout', '-b', 'feat/m9/alpha', 'main']);
    writeFileSync(join(workDir, 'alpha.txt'), 'alpha\n', 'utf8');
    git(workDir, ['add', 'alpha.txt']);
    git(workDir, ['commit', '-m', 'feat: alpha']);
    git(workDir, ['push', 'origin', 'feat/m9/alpha']);

    // Feature branch 2
    git(workDir, ['checkout', '-b', 'fix/m9/beta', 'main']);
    writeFileSync(join(workDir, 'beta.txt'), 'beta\n', 'utf8');
    git(workDir, ['add', 'beta.txt']);
    git(workDir, ['commit', '-m', 'fix: beta']);
    git(workDir, ['push', 'origin', 'fix/m9/beta']);

    // Leave main workspace dirty to prove temp worktree isolation does not touch it
    git(workDir, ['checkout', 'main']);
    writeFileSync(join(workDir, 'README.md'), '# local uncommitted edit\n', 'utf8');

    const profile = {
      name: 'm9',
      target: 'test/m9',
      base: 'origin/main',
      sources: ['origin/feat/m9/*', 'origin/fix/m9/*'],
    };

    const first = syncProfileInTempWorktree(workDir, profile, {
      push: true,
      rebuild: false,
      skipChecks: true,
      dryRun: false,
    });
    assert.equal(first.mergedCount, 2);
    assert.equal(readFileSync(join(workDir, 'README.md'), 'utf8'), '# local uncommitted edit\n');

    // Second run is idempotent: 0 branches merged
    const second = syncProfileInTempWorktree(workDir, profile, {
      push: true,
      rebuild: false,
      skipChecks: true,
      dryRun: false,
    });
    assert.equal(second.mergedCount, 0);

    // Remote test/m9 contains both files
    const treeFiles = git(bareDir, ['ls-tree', '--name-only', 'test/m9']);
    assert.match(treeFiles, /alpha\.txt/u);
    assert.match(treeFiles, /beta\.txt/u);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
