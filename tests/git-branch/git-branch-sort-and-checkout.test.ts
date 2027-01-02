/**
 * @file 验证 readGitOverview 分支提交时间排序与 gitCheckoutBranch 远端分支跟踪检出。
 * @implementation 使用临时裸远端仓库和真实 git 命令验证 -committerdate 排序、committedAt 字段与 --track 检出（含脏工作区自动暂存）。
 * @updated 2027-01-01T11:02:00-08:00
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { gitCheckoutBranch } from '../../desktop/host/git/branch.mjs';
import { LocalGit } from '../../server/modules/git/git-cli.js';
import { readGitOverview } from '../../server/modules/git/git-reader.js';

function runGit(cwd: string, args: string[], env?: Record<string, string>) {
  return execFileSync('git', args, {
    cwd,
    env: {
      ...process.env,
      GIT_AUTHOR_NAME: 'Test User',
      GIT_AUTHOR_EMAIL: 'test@example.com',
      GIT_COMMITTER_NAME: 'Test User',
      GIT_COMMITTER_EMAIL: 'test@example.com',
      ...env,
    },
    encoding: 'utf8',
  }).trim();
}

test('readGitOverview returns branches sorted by committerdate with committedAt and gitCheckoutBranch tracks remote branch', async () => {
  const root = mkdtempSync(join(tmpdir(), 'atelier-git-remote-checkout-'));
  try {
    const remoteDir = join(root, 'remote.git');
    const seedDir = join(root, 'seed');
    const cloneDir = join(root, 'clone');

    runGit(root, ['init', '--bare', remoteDir]);
    runGit(root, ['clone', remoteDir, seedDir]);
    runGit(seedDir, ['checkout', '-b', 'main']);
    writeFileSync(join(seedDir, 'README.md'), 'init\n');
    runGit(seedDir, ['add', 'README.md']);
    runGit(seedDir, ['commit', '-m', 'init'], {
      GIT_AUTHOR_DATE: '2026-01-01T00:00:00Z',
      GIT_COMMITTER_DATE: '2026-01-01T00:00:00Z',
    });
    runGit(seedDir, ['push', '-u', 'origin', 'main']);

    // Older remote branch (alphabetically first: a-older)
    runGit(seedDir, ['checkout', '-b', 'a-older']);
    writeFileSync(join(seedDir, 'old.txt'), 'old\n');
    runGit(seedDir, ['add', 'old.txt']);
    runGit(seedDir, ['commit', '-m', 'older branch'], {
      GIT_AUTHOR_DATE: '2026-02-01T00:00:00Z',
      GIT_COMMITTER_DATE: '2026-02-01T00:00:00Z',
    });
    runGit(seedDir, ['push', '-u', 'origin', 'a-older']);

    // Newer remote branch (alphabetically last: z-newer)
    runGit(seedDir, ['checkout', 'main']);
    runGit(seedDir, ['checkout', '-b', 'feat/z-newer']);
    writeFileSync(join(seedDir, 'new.txt'), 'new\n');
    runGit(seedDir, ['add', 'new.txt']);
    runGit(seedDir, ['commit', '-m', 'newer branch'], {
      GIT_AUTHOR_DATE: '2026-03-01T00:00:00Z',
      GIT_COMMITTER_DATE: '2026-03-01T00:00:00Z',
    });
    runGit(seedDir, ['push', '-u', 'origin', 'feat/z-newer']);

    // Fresh clone only has local main + 3 remote-tracking branches
    runGit(root, ['clone', '--branch', 'main', remoteDir, cloneDir]);

    const git = await LocalGit.open(cloneDir);
    const overview = await readGitOverview(git, 'proj-1');
    const remoteNames = overview.branches.filter((b) => b.kind === 'remote').map((b) => b.name);
    assert.deepEqual(remoteNames, ['origin/feat/z-newer', 'origin/a-older', 'origin/main']);
    assert.ok(
      overview.branches.every((b) => typeof b.committedAt === 'string' && b.committedAt.length > 0),
    );

    // Checkout remote branch to local tracking branch with dirty working tree + autoStash
    writeFileSync(join(cloneDir, 'untracked-note.txt'), 'keep me\n');
    const res = await gitCheckoutBranch(cloneDir, 'feat/z-newer', true, 'origin/feat/z-newer');
    assert.equal(res.success, true, res.stderr);
    assert.equal(runGit(cloneDir, ['branch', '--show-current']), 'feat/z-newer');
    assert.equal(
      runGit(cloneDir, ['rev-parse', '--abbrev-ref', '--symbolic-full-name', '@{u}']),
      'origin/feat/z-newer',
    );
    // Untracked file preserved by auto-stash
    assert.match(runGit(cloneDir, ['status', '--porcelain']), /untracked-note\.txt/);

    // Switch back to main, then checkout existing local branch via startPoint again (should switch cleanly)
    const back = await gitCheckoutBranch(cloneDir, 'main', false);
    assert.equal(back.success, true, back.stderr);
    const again = await gitCheckoutBranch(cloneDir, 'feat/z-newer', false, 'origin/feat/z-newer');
    assert.equal(again.success, true, again.stderr);
    assert.equal(runGit(cloneDir, ['branch', '--show-current']), 'feat/z-newer');
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
