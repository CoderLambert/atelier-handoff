/**
 * @file 测试本地与远程分支快速同步脚本（参数解析、worktree 解析、分支分类与临时裸仓库端到端同步）。
 * @implementation 通过纯函数单测覆盖分支状态分类，并以临时 bare 远程 + 本地克隆验证快进、推送、删除 gone/ticket 分支、分叉跳过与脏 worktree 保护。
 * @updated 2027-01-01T11:02:00-08:00
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';
import {
  classifyBranchSync,
  parseSyncLocalRemoteArgs,
  parseWorktreePorcelain,
  splitRemoteRef,
} from '../../scripts/sync-local-remote.mjs';

test('parseSyncLocalRemoteArgs parses flags and rejects unknown options', () => {
  const defaults = parseSyncLocalRemoteArgs([]);
  assert.deepEqual(defaults, { dryRun: false, noPush: false, noDelete: false, help: false });

  const parsed = parseSyncLocalRemoteArgs(['--dry-run', '--no-push', '--no-delete', '--help']);
  assert.deepEqual(parsed, { dryRun: true, noPush: true, noDelete: true, help: true });

  assert.throws(() => parseSyncLocalRemoteArgs(['--unknown']), /未知选项/u);
});

test('parseWorktreePorcelain parses main, linked, and detached worktrees', () => {
  const output = [
    'worktree /repo/main',
    'HEAD 1111111',
    'branch refs/heads/main',
    '',
    'worktree /repo/wt',
    'HEAD 2222222',
    'branch refs/heads/ticket/t-1',
    '',
    'worktree /repo/detached',
    'HEAD 3333333',
    'detached',
    '',
  ].join('\n');
  assert.deepEqual(parseWorktreePorcelain(output), [
    { path: '/repo/main', branch: 'main' },
    { path: '/repo/wt', branch: 'ticket/t-1' },
    { path: '/repo/detached', branch: null },
  ]);
});

test('splitRemoteRef parses remote tracking refs', () => {
  assert.deepEqual(splitRemoteRef('refs/remotes/origin/feat/a'), {
    remoteName: 'origin',
    remoteBranch: 'feat/a',
  });
  assert.equal(splitRemoteRef('refs/heads/main'), null);
  assert.equal(splitRemoteRef('refs/remotes/origin'), null);
});

test('classifyBranchSync maps branch states to safe actions', () => {
  const base = {
    name: 'feat/x',
    isTicket: false,
    hasUpstream: true,
    upstreamGone: false,
    remoteName: 'origin',
    remoteRef: 'origin/feat/x',
    remoteBranch: 'feat/x',
    ahead: 0,
    behind: 0,
  };

  assert.deepEqual(classifyBranchSync({ ...base, isTicket: true, upstreamGone: true }), {
    kind: 'delete',
    reason: 'ticket',
  });
  assert.deepEqual(classifyBranchSync({ ...base, upstreamGone: true }), {
    kind: 'delete',
    reason: 'gone',
  });
  assert.deepEqual(
    classifyBranchSync({
      ...base,
      hasUpstream: false,
      remoteName: null,
      remoteRef: null,
      remoteBranch: null,
    }),
    { kind: 'skip', reason: 'no-remote', ahead: 0, behind: 0 },
  );
  assert.deepEqual(classifyBranchSync({ ...base, ahead: 2 }), {
    kind: 'push',
    remoteName: 'origin',
    remoteBranch: 'feat/x',
    ahead: 2,
  });
  assert.deepEqual(classifyBranchSync({ ...base, behind: 3 }), {
    kind: 'fast-forward',
    remoteName: 'origin',
    remoteRef: 'origin/feat/x',
  });
  assert.deepEqual(classifyBranchSync({ ...base, ahead: 1, behind: 1 }), {
    kind: 'skip',
    reason: 'diverged',
    ahead: 1,
    behind: 1,
  });
  assert.deepEqual(classifyBranchSync(base), { kind: 'up-to-date' });
});

test('sync-local-remote script syncs ahead/behind/gone/ticket branches in a temp repo', () => {
  const root = mkdtempSync(join(tmpdir(), 'atelier-sync-local-remote-'));
  const bareDir = join(root, 'origin.git');
  const localDir = join(root, 'local');
  const otherDir = join(root, 'other');
  const scriptPath = resolve(process.cwd(), 'scripts', 'sync-local-remote.mts');
  const tsxLoader = createRequire(import.meta.url).resolve('tsx');

  const git = (cwd: string, args: readonly string[]) =>
    execFileSync('git', [...args], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  const commitFile = (cwd: string, file: string, content: string, message: string): void => {
    writeFileSync(join(cwd, file), content, 'utf8');
    git(cwd, ['add', file]);
    git(cwd, ['commit', '-m', message]);
  };
  const runScript = (...args: string[]) =>
    execFileSync(process.execPath, ['--import', tsxLoader, scriptPath, ...args], {
      cwd: localDir,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    });

  try {
    mkdirSync(bareDir, { recursive: true });
    git(bareDir, ['init', '--bare', '-b', 'main']);
    git(root, ['clone', bareDir, localDir]);
    git(root, ['clone', bareDir, otherDir]);
    for (const dir of [localDir, otherDir]) {
      git(dir, ['config', 'user.email', 'test@atelier.local']);
      git(dir, ['config', 'user.name', 'Atelier Test']);
    }

    commitFile(localDir, 'README.md', '# base\n', 'init');
    git(localDir, ['push', '-u', 'origin', 'main']);

    // feat/behind: remote gains one commit, local stays behind.
    git(localDir, ['checkout', '-b', 'feat/behind']);
    commitFile(localDir, 'behind.txt', 'v1\n', 'behind v1');
    git(localDir, ['push', '-u', 'origin', 'feat/behind']);
    git(localDir, ['checkout', 'main']);
    git(otherDir, ['fetch', 'origin']);
    git(otherDir, ['checkout', 'feat/behind']);
    commitFile(otherDir, 'behind.txt', 'v2\n', 'behind v2');
    git(otherDir, ['push', 'origin', 'feat/behind']);
    git(otherDir, ['checkout', 'main']);

    // feat/ahead: local has one extra commit not pushed.
    git(localDir, ['checkout', '-b', 'feat/ahead']);
    commitFile(localDir, 'ahead.txt', 'v1\n', 'ahead v1');
    git(localDir, ['push', '-u', 'origin', 'feat/ahead']);
    commitFile(localDir, 'ahead.txt', 'v2\n', 'ahead v2');
    const aheadLocalSha = git(localDir, ['rev-parse', 'feat/ahead']).trim();
    git(localDir, ['checkout', 'main']);

    // feat/gone: remote branch deleted, local tracking entry becomes gone after fetch --prune.
    git(localDir, ['checkout', '-b', 'feat/gone']);
    commitFile(localDir, 'gone.txt', 'gone\n', 'gone');
    git(localDir, ['push', '-u', 'origin', 'feat/gone']);
    git(localDir, ['checkout', 'main']);
    git(localDir, ['push', 'origin', '--delete', 'feat/gone']);

    // ticket/t-1: plain ticket branch deleted directly.
    git(localDir, ['branch', 'ticket/t-1', 'main']);

    // ticket/t-wt: ticket branch checked out in a clean linked worktree.
    git(localDir, ['branch', 'ticket/t-wt', 'main']);
    const wtClean = join(root, 'wt-clean');
    git(localDir, ['worktree', 'add', wtClean, 'ticket/t-wt']);

    // ticket/t-dirty: ticket branch in a dirty worktree must be preserved.
    git(localDir, ['branch', 'ticket/t-dirty', 'main']);
    const wtDirty = join(root, 'wt-dirty');
    git(localDir, ['worktree', 'add', wtDirty, 'ticket/t-dirty']);
    writeFileSync(join(wtDirty, 'untracked.txt'), 'keep me\n', 'utf8');

    // feat/diverged: both sides have one unique commit.
    git(localDir, ['checkout', '-b', 'feat/diverged']);
    commitFile(localDir, 'diverged.txt', 'base\n', 'diverged base');
    git(localDir, ['push', '-u', 'origin', 'feat/diverged']);
    git(otherDir, ['fetch', 'origin']);
    git(otherDir, ['checkout', 'feat/diverged']);
    commitFile(otherDir, 'diverged-remote.txt', 'remote\n', 'diverged remote');
    git(otherDir, ['push', 'origin', 'feat/diverged']);
    git(otherDir, ['checkout', 'main']);
    commitFile(localDir, 'diverged-local.txt', 'local\n', 'diverged local');
    const divergedLocalSha = git(localDir, ['rev-parse', 'feat/diverged']).trim();
    git(localDir, ['checkout', 'main']);

    // main behind remote: other clone pushes one commit to main.
    commitFile(otherDir, 'remote-main.txt', 'main v2\n', 'main v2');
    git(otherDir, ['push', 'origin', 'main']);

    // Dry run reports planned work without changing refs.
    const dryRunOutput = runScript('--dry-run');
    assert.match(dryRunOutput, /将快进 main/u);
    assert.match(dryRunOutput, /将推送 feat\/ahead/u);
    assert.match(dryRunOutput, /将删除分支 feat\/gone/u);
    assert.match(dryRunOutput, /将删除分支 ticket\/t-1/u);
    assert.match(dryRunOutput, /将移除 worktree .* 并删除分支 ticket\/t-wt/u);
    assert.match(dryRunOutput, /跳过删除 ticket\/t-dirty/u);
    assert.match(dryRunOutput, /跳过 feat\/diverged：本地与远程已分叉/u);
    assert.notEqual(
      git(localDir, ['rev-parse', 'origin/feat/ahead']).trim(),
      aheadLocalSha,
      'dry-run must not push ahead branch',
    );

    const output = runScript();
    assert.match(output, /已快进 main/u);
    assert.match(output, /已快进 feat\/behind/u);
    assert.match(output, /已推送 feat\/ahead/u);
    assert.match(output, /已删除分支 feat\/gone/u);
    assert.match(output, /已删除分支 ticket\/t-1/u);
    assert.match(output, /已删除分支 ticket\/t-wt/u);

    assert.equal(
      git(localDir, ['rev-parse', 'main']).trim(),
      git(localDir, ['rev-parse', 'origin/main']).trim(),
    );
    assert.equal(
      git(localDir, ['rev-parse', 'feat/behind']).trim(),
      git(localDir, ['rev-parse', 'origin/feat/behind']).trim(),
    );
    assert.equal(git(localDir, ['rev-parse', 'origin/feat/ahead']).trim(), aheadLocalSha);
    assert.equal(git(localDir, ['branch', '--list', 'feat/gone']).trim(), '');
    assert.equal(git(localDir, ['branch', '--list', 'ticket/t-1']).trim(), '');
    assert.equal(git(localDir, ['branch', '--list', 'ticket/t-wt']).trim(), '');
    assert.match(git(localDir, ['branch', '--list', 'ticket/t-dirty']).trim(), /ticket\/t-dirty/u);
    assert.equal(git(localDir, ['rev-parse', 'feat/diverged']).trim(), divergedLocalSha);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
