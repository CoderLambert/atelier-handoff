/**
 * @file 验证分层 Git 文件丢弃逻辑（working / staged / untracked / all）。
 * @implementation 使用真实临时 Git 仓库创建同时存在暂存与未暂存改动的文件，验证按层丢弃互不覆盖以及默认兼容行为。
 * @updated 2026-12-29T20:39:00-06:00
 */
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { promisify } from 'node:util';
import { LocalGit } from './git-cli.js';
import { discardGitFiles } from './git-file-discard.js';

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

async function createDualLayerRepo() {
  const dir = await mkdtemp(join(tmpdir(), 'atelier-file-discard-'));
  await runGit(dir, 'init', '-b', 'main');
  const filePath = join(dir, 'dual.txt');
  await writeFile(filePath, 'base-line-1\nbase-line-2\n', 'utf8');
  await runGit(dir, 'add', 'dual.txt');
  await runGit(dir, 'commit', '-m', 'init');

  // Staged change on line 1
  await writeFile(filePath, 'staged-line-1\nbase-line-2\n', 'utf8');
  await runGit(dir, 'add', 'dual.txt');
  // Unstaged change on line 2
  await writeFile(filePath, 'staged-line-1\nworking-line-2\n', 'utf8');

  const git = await LocalGit.open(dir, undefined, { bypassCache: true });
  return { dir, filePath, git };
}

describe('discardGitFiles layered discard', () => {
  it('discardLayer: working restores only the working tree and preserves staged changes', async () => {
    const { dir, filePath, git } = await createDualLayerRepo();
    try {
      await discardGitFiles(git, {
        targets: [{ path: 'dual.txt', layer: 'unstaged', discardLayer: 'working' }],
      });

      const cached = await runGit(dir, 'diff', '--cached');
      assert.match(cached, /\+staged-line-1/);

      const unstaged = await runGit(dir, 'diff');
      assert.equal(unstaged, '');

      const content = await readFile(filePath, 'utf8');
      assert.equal(content, 'staged-line-1\nbase-line-2\n');
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('discardLayer: staged restores only the index and preserves working-tree changes', async () => {
    const { dir, filePath, git } = await createDualLayerRepo();
    try {
      await discardGitFiles(git, {
        targets: [{ path: 'dual.txt', layer: 'staged', discardLayer: 'staged' }],
      });

      const cached = await runGit(dir, 'diff', '--cached');
      assert.equal(cached, '');

      const content = await readFile(filePath, 'utf8');
      assert.equal(content, 'staged-line-1\nworking-line-2\n');
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('discardLayer: untracked deletes untracked files safely', async () => {
    const { dir, git } = await createDualLayerRepo();
    try {
      const untrackedPath = join(dir, 'temp.txt');
      await writeFile(untrackedPath, 'scratch\n', 'utf8');
      assert.equal(existsSync(untrackedPath), true);

      await discardGitFiles(git, {
        targets: [{ path: 'temp.txt', layer: 'untracked', discardLayer: 'untracked' }],
      });
      assert.equal(existsSync(untrackedPath), false);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('omitted discardLayer preserves legacy behavior for staged target (restores both index and worktree)', async () => {
    const { dir, filePath, git } = await createDualLayerRepo();
    try {
      await discardGitFiles(git, {
        targets: [{ path: 'dual.txt', layer: 'staged' }],
      });

      const cached = await runGit(dir, 'diff', '--cached');
      assert.equal(cached, '');

      const unstaged = await runGit(dir, 'diff');
      assert.equal(unstaged, '');

      const content = await readFile(filePath, 'utf8');
      assert.equal(content, 'base-line-1\nbase-line-2\n');
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
