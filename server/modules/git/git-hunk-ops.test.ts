/**
 * @file 验证 Git Hunk 级补丁构造与暂存/取消暂存/丢弃操作。
 * @implementation 使用真实临时 Git 仓库创建含两个独立 Hunk 的文件，断言单 Hunk 暂存、取消暂存、丢弃与跨路径补丁拒绝。
 * @updated 2026-12-29T20:39:00-06:00
 */
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { promisify } from 'node:util';
import { AppError } from '#shared/errors.js';
import { LocalGit } from './git-cli.js';
import { applyGitHunk, buildUnifiedHunkPatch } from './git-hunk-ops.js';

const execFileAsync = promisify(execFile);

async function runGit(cwd: string, ...args: string[]) {
  const { stdout } = await execFileAsync('git', args, {
    cwd,
    env: {
      ...process.env,
      GIT_AUTHOR_NAME: 'Test User',
      GIT_AUTHOR_EMAIL: 'test@example.com',
      GIT_COMMITTER_NAME: 'Test User',
      GIT_COMMITTER_EMAIL: 'test@example.com',
    },
  });
  return stdout;
}

async function createRepoWithTwoHunks() {
  const dir = await mkdtemp(join(tmpdir(), 'atelier-hunk-ops-'));
  await runGit(dir, 'init', '-b', 'main');
  const originalLines = Array.from({ length: 12 }, (_, idx) => `line-${idx + 1}`);
  const filePath = join(dir, 'sample.txt');
  await writeFile(filePath, originalLines.join('\n') + '\n', 'utf8');
  await runGit(dir, 'add', 'sample.txt');
  await runGit(dir, 'commit', '-m', 'init');

  const modifiedLines = [...originalLines];
  modifiedLines[1] = 'line-2-changed';
  modifiedLines[10] = 'line-11-changed';
  await writeFile(filePath, modifiedLines.join('\n') + '\n', 'utf8');

  const git = await LocalGit.open(dir, undefined, { bypassCache: true });
  return { dir, filePath, git };
}

describe('buildUnifiedHunkPatch', () => {
  it('builds a valid unified diff patch with a/ and b/ headers', () => {
    const patch = buildUnifiedHunkPatch('src/example.ts', {
      oldStart: 2,
      oldLines: 1,
      newStart: 2,
      newLines: 1,
      lines: ['-const a = 1;', '+const a = 2;'],
    });
    assert.equal(
      patch,
      [
        '--- a/src/example.ts',
        '+++ b/src/example.ts',
        '@@ -2,1 +2,1 @@',
        '-const a = 1;',
        '+const a = 2;',
      ].join('\n') + '\n',
    );
  });
});

describe('applyGitHunk', () => {
  it('stages hunk 1 leaving hunk 2 unstaged, unstages hunk 1, and discards hunk 2 leaving hunk 1 intact', async () => {
    const { dir, filePath, git } = await createRepoWithTwoHunks();
    try {
      const hunk1 = buildUnifiedHunkPatch('sample.txt', {
        oldStart: 2,
        oldLines: 1,
        newStart: 2,
        newLines: 1,
        lines: ['-line-2', '+line-2-changed'],
      });
      const hunk2 = buildUnifiedHunkPatch('sample.txt', {
        oldStart: 11,
        oldLines: 1,
        newStart: 11,
        newLines: 1,
        lines: ['-line-11', '+line-11-changed'],
      });

      const stagedRes = await applyGitHunk(git, {
        path: 'sample.txt',
        action: 'stage',
        patch: hunk1,
      });
      assert.deepEqual(stagedRes, { updated: true });

      const cachedAfterStage = await runGit(dir, 'diff', '--cached');
      assert.match(cachedAfterStage, /\+line-2-changed/);
      assert.doesNotMatch(cachedAfterStage, /\+line-11-changed/);

      const unstagedAfterStage = await runGit(dir, 'diff');
      assert.doesNotMatch(unstagedAfterStage, /\+line-2-changed/);
      assert.match(unstagedAfterStage, /\+line-11-changed/);

      const unstagedRes = await applyGitHunk(git, {
        path: 'sample.txt',
        action: 'unstage',
        patch: hunk1,
      });
      assert.deepEqual(unstagedRes, { updated: true });

      const cachedAfterUnstage = await runGit(dir, 'diff', '--cached');
      assert.equal(cachedAfterUnstage, '');

      const discardRes = await applyGitHunk(git, {
        path: 'sample.txt',
        action: 'discard',
        patch: hunk2,
      });
      assert.deepEqual(discardRes, { updated: true });

      const contentAfterDiscard = await readFile(filePath, 'utf8');
      assert.match(contentAfterDiscard, /line-2-changed/);
      assert.doesNotMatch(contentAfterDiscard, /line-11-changed/);
      assert.match(contentAfterDiscard, /line-11\n/);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('rejects mismatched-path and multi-file patches with GIT_INVALID_PATCH (400)', async () => {
    const { dir, git } = await createRepoWithTwoHunks();
    try {
      const wrongPathPatch = buildUnifiedHunkPatch('other.txt', {
        oldStart: 2,
        oldLines: 1,
        newStart: 2,
        newLines: 1,
        lines: ['-line-2', '+line-2-changed'],
      });
      await assert.rejects(
        () =>
          applyGitHunk(git, {
            path: 'sample.txt',
            action: 'stage',
            patch: wrongPathPatch,
          }),
        (error: unknown) =>
          error instanceof AppError && error.code === 'GIT_INVALID_PATCH' && error.status === 400,
      );

      const multiFilePatch =
        wrongPathPatch +
        buildUnifiedHunkPatch('sample.txt', {
          oldStart: 2,
          oldLines: 1,
          newStart: 2,
          newLines: 1,
          lines: ['-line-2', '+line-2-changed'],
        });
      await assert.rejects(
        () =>
          applyGitHunk(git, {
            path: 'sample.txt',
            action: 'stage',
            patch: multiFilePatch,
          }),
        (error: unknown) =>
          error instanceof AppError && error.code === 'GIT_INVALID_PATCH' && error.status === 400,
      );
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('rejects metadata headers, mismatched diff --git paths, hunk line count mismatches, and NUL bytes', async () => {
    const { dir, git } = await createRepoWithTwoHunks();
    try {
      const renameSmuggle = [
        'diff --git a/sample.txt b/sample.txt',
        'rename from sample.txt',
        'rename to evil.txt',
        '--- a/sample.txt',
        '+++ b/sample.txt',
        '@@ -2,1 +2,1 @@',
        '-line-2',
        '+line-2-changed',
        '',
      ].join('\n');
      await assert.rejects(
        () => applyGitHunk(git, { path: 'sample.txt', action: 'stage', patch: renameSmuggle }),
        (error: unknown) =>
          error instanceof AppError && error.code === 'GIT_INVALID_PATCH' && error.status === 400,
      );

      const wrongCount = [
        '--- a/sample.txt',
        '+++ b/sample.txt',
        '@@ -2,2 +2,1 @@',
        '-line-2',
        '+line-2-changed',
        '',
      ].join('\n');
      await assert.rejects(
        () => applyGitHunk(git, { path: 'sample.txt', action: 'stage', patch: wrongCount }),
        (error: unknown) =>
          error instanceof AppError && error.code === 'GIT_INVALID_PATCH' && error.status === 400,
      );

      await assert.rejects(() =>
        applyGitHunk(git, {
          path: 'sample.txt',
          action: 'stage',
          patch:
            '--- a/sample.txt\n+++ b/sample.txt\n@@ -2,1 +2,1 @@\n-line-2\n+line-2-changed\0\n',
        }),
      );
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
