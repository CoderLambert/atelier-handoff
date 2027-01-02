/**
 * @file 验证 Phase 2 热路径优化：readFileDiff 窄化状态查询与 readMergedLocalBranchInfo 并行探测。
 * @implementation 在真实临时 Git 仓库中验证普通改动、含通配符路径、staged 重命名透传 previousPath、以及 origin/HEAD 与 main/master 回退场景。
 * @updated 2027-01-01T11:02:00-08:00
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { AppError } from '#shared/errors.js';
import {
  applyMergedBranchFlags,
  LocalGit,
  readFileDiff,
  readGitOverview,
  readMergedLocalBranchInfo,
} from '../../server/modules/git/index.js';

function gitExec(cwd: string, args: string[]): string {
  return execFileSync('git', args, {
    cwd,
    encoding: 'utf8',
    env: {
      ...process.env,
      GIT_AUTHOR_NAME: 'Test',
      GIT_AUTHOR_EMAIL: 'test@example.com',
      GIT_COMMITTER_NAME: 'Test',
      GIT_COMMITTER_EMAIL: 'test@example.com',
    },
  }).trim();
}

async function initRepo(defaultBranch = 'main'): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'atelier-git-phase2-'));
  gitExec(dir, ['init', '-b', defaultBranch]);
  gitExec(dir, ['config', 'user.name', 'Test']);
  gitExec(dir, ['config', 'user.email', 'test@example.com']);
  return dir;
}

test('readFileDiff uses narrowed pathspec status and handles staged rename, glob-like paths, untracked, and stale 404', async () => {
  const dir = await initRepo('main');
  try {
    await mkdir(join(dir, 'src', '[id]'), { recursive: true });
    await writeFile(join(dir, 'old.txt'), 'line 1\nline 2\nline 3\nline 4\n', 'utf8');
    await writeFile(join(dir, 'src', '[id]', 'page.tsx'), 'export const a = 1;\n', 'utf8');
    gitExec(dir, ['add', '.']);
    gitExec(dir, ['commit', '-m', 'init']);

    // 1. Staged rename with minor edit
    gitExec(dir, ['mv', 'old.txt', 'new.txt']);
    await writeFile(join(dir, 'new.txt'), 'line 1\nline 2\nline 3\nline 4 updated\n', 'utf8');
    gitExec(dir, ['add', 'new.txt']);

    // 2. Unstaged modification on glob-like path
    await writeFile(join(dir, 'src', '[id]', 'page.tsx'), 'export const a = 2;\n', 'utf8');

    // 3. Untracked file with glob-like path
    await writeFile(join(dir, 'src', '[id]', 'new.tsx'), 'export const b = 3;\n', 'utf8');

    const git = await LocalGit.open(dir);

    // Spy on git.text to verify narrowed status pathspec is used
    const recordedArgs: string[][] = [];
    const origText = git.text.bind(git);
    git.text = (args, options) => {
      recordedArgs.push([...args]);
      return origText(args, options);
    };

    // Passing previousPath detects rename in scoped status and produces rename diff
    const renameDiff = await readFileDiff(git, 'new.txt', 'staged', undefined, 'old.txt');
    assert.equal(renameDiff.binary, false);
    assert.match(renameDiff.text, /rename from old\.txt/u);
    assert.match(renameDiff.text, /rename to new\.txt/u);
    assert.match(renameDiff.text, /\+line 4 updated/u);

    const statusCall = recordedArgs.find((args) => args.includes('status'));
    assert.ok(statusCall, 'expected a git status call');
    const sepIndex = statusCall.indexOf('--');
    assert.ok(sepIndex >= 0, 'expected narrowed pathspec separator "--" in git status');
    assert.deepEqual(statusCall.slice(sepIndex + 1), ['old.txt', 'new.txt']);

    // Omitting previousPath still succeeds without 404
    const fallbackDiff = await readFileDiff(git, 'new.txt', 'staged');
    assert.equal(fallbackDiff.binary, false);
    assert.match(fallbackDiff.text, /line 4 updated/u);

    // Glob-like path unstaged diff
    const globUnstaged = await readFileDiff(git, 'src/[id]/page.tsx', 'unstaged');
    assert.equal(globUnstaged.binary, false);
    assert.match(globUnstaged.text, /\+export const a = 2;/u);

    // Glob-like path untracked diff
    const globUntracked = await readFileDiff(git, 'src/[id]/new.tsx', 'untracked');
    assert.equal(globUntracked.binary, false);
    assert.match(globUntracked.text, /\+export const b = 3;/u);

    // Stale/unchanged layer throws GIT_FILE_CHANGED (404)
    await assert.rejects(
      () => readFileDiff(git, 'src/[id]/page.tsx', 'staged'),
      (error: unknown) =>
        error instanceof AppError && error.code === 'GIT_FILE_CHANGED' && error.status === 404,
    );
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('readMergedLocalBranchInfo parallelizes detection for main, master fallback, and origin/HEAD', async () => {
  const dir = await initRepo('main');
  try {
    await writeFile(join(dir, 'a.txt'), 'v1\n', 'utf8');
    gitExec(dir, ['add', 'a.txt']);
    gitExec(dir, ['commit', '-m', 'c1']);

    // Create merged feature branch and unmerged feature branch
    gitExec(dir, ['checkout', '-b', 'feat-merged']);
    await writeFile(join(dir, 'b.txt'), 'b\n', 'utf8');
    gitExec(dir, ['add', 'b.txt']);
    gitExec(dir, ['commit', '-m', 'c2']);
    gitExec(dir, ['checkout', 'main']);
    gitExec(dir, ['merge', '--no-ff', 'feat-merged', '-m', 'merge feat-merged']);

    gitExec(dir, ['checkout', '-b', 'feat-wip']);
    await writeFile(join(dir, 'c.txt'), 'c\n', 'utf8');
    gitExec(dir, ['add', 'c.txt']);
    gitExec(dir, ['commit', '-m', 'c3']);
    gitExec(dir, ['checkout', 'main']);

    // Same-OID branch should not be flagged as merged by applyMergedBranchFlags
    gitExec(dir, ['branch', 'same-as-main']);

    const git = await LocalGit.open(dir);
    const info = await readMergedLocalBranchInfo(git);
    assert.equal(info.defaultBranchNames.has('main'), true);
    assert.equal(info.merged.has('feat-merged'), true);
    assert.equal(info.merged.has('feat-wip'), false);

    const overview = await readGitOverview(git, dir);
    applyMergedBranchFlags(overview.branches, info);
    const byName = new Map(
      overview.branches.filter((b) => b.kind === 'local').map((b) => [b.name, b]),
    );
    assert.equal(byName.get('feat-merged')?.merged, true);
    assert.equal(byName.get('feat-wip')?.merged, undefined);
    assert.equal(byName.get('main')?.merged, undefined);
    assert.equal(byName.get('same-as-main')?.merged, undefined);

    // Simulate origin/HEAD pointing to a custom default branch (develop)
    gitExec(dir, ['branch', 'develop', 'feat-wip']);
    gitExec(dir, ['update-ref', 'refs/remotes/origin/develop', 'refs/heads/develop']);
    gitExec(dir, ['symbolic-ref', 'refs/remotes/origin/HEAD', 'refs/remotes/origin/develop']);

    const originInfo = await readMergedLocalBranchInfo(git);
    assert.equal(originInfo.defaultBranchNames.has('develop'), true);
    assert.equal(originInfo.defaultBranchNames.has('main'), false);
    assert.equal(originInfo.merged.has('feat-wip'), true);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('readMergedLocalBranchInfo falls back to master when neither origin/HEAD nor main exists', async () => {
  const dir = await initRepo('master');
  try {
    await writeFile(join(dir, 'a.txt'), 'v1\n', 'utf8');
    gitExec(dir, ['add', 'a.txt']);
    gitExec(dir, ['commit', '-m', 'c1']);
    gitExec(dir, ['checkout', '-b', 'old-topic']);
    await writeFile(join(dir, 'b.txt'), 'b\n', 'utf8');
    gitExec(dir, ['add', 'b.txt']);
    gitExec(dir, ['commit', '-m', 'c2']);
    gitExec(dir, ['checkout', 'master']);
    gitExec(dir, ['merge', '--no-ff', 'old-topic', '-m', 'merge old-topic']);

    const git = await LocalGit.open(dir);
    const info = await readMergedLocalBranchInfo(git);
    assert.equal(info.defaultBranchNames.has('master'), true);
    assert.equal(info.baseRefs.has('refs/heads/master'), true);
    assert.equal(info.merged.has('old-topic'), true);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('readMergedLocalBranchInfo propagates AbortSignal cancellation instead of swallowing', async () => {
  const dir = await initRepo('main');
  try {
    await writeFile(join(dir, 'a.txt'), 'v1\n', 'utf8');
    gitExec(dir, ['add', 'a.txt']);
    gitExec(dir, ['commit', '-m', 'c1']);
    const git = await LocalGit.open(dir);
    const controller = new AbortController();
    controller.abort(new Error('cancelled by test'));
    await assert.rejects(() => readMergedLocalBranchInfo(git, controller.signal));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('readFileDiff ignores previousPath on unstaged layer so recreated original path edits never leak', async () => {
  const dir = await initRepo('main');
  try {
    await writeFile(join(dir, 'a.txt'), 'alpha 1\nalpha 2\nalpha 3\n', 'utf8');
    gitExec(dir, ['add', 'a.txt']);
    gitExec(dir, ['commit', '-m', 'init']);

    // Stage rename a.txt -> b.txt, edit b.txt in worktree, AND recreate a.txt with distinct content
    gitExec(dir, ['mv', 'a.txt', 'b.txt']);
    await writeFile(join(dir, 'b.txt'), 'alpha 1\nalpha 2\nalpha 3\nbeta unstaged\n', 'utf8');
    await writeFile(join(dir, 'a.txt'), 'recreated original secret\n', 'utf8');

    const git = await LocalGit.open(dir);
    // Even if a caller passes previousPath on unstaged layer, a.txt must NOT leak into b.txt's diff
    const unstagedDiff = await readFileDiff(git, 'b.txt', 'unstaged', undefined, 'a.txt');
    assert.match(unstagedDiff.text, /\+beta unstaged/u);
    assert.doesNotMatch(unstagedDiff.text, /recreated original secret/u);
    assert.doesNotMatch(unstagedDiff.text, /a\.txt/u);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
