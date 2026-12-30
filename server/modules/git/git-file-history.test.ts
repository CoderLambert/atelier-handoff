/**
 * @file 验证整文件 Git Blame（git-blame.ts）与单文件 --follow 历史（git-file-history.ts）。
 * @implementation 使用真实临时 Git 仓库覆盖多提交块合并、指定 ref、非法路径/引用拒绝、重命名历史跟踪及分页。
 * @updated 2026-12-29T21:15:00-06:00
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { gitFileBlameResponse, gitFileHistoryResponse } from '#shared/git/git-workbench.js';
import { readGitFileBlame } from './git-blame.js';
import { LocalGit } from './git-cli.js';
import { readGitFileHistory } from './git-file-history.js';
import { clearGitOpenCache } from './git-open-cache.js';

function git(cwd: string, args: string[], env?: NodeJS.ProcessEnv): string {
  return execFileSync('git', args, {
    cwd,
    encoding: 'utf8',
    env: env ? { ...process.env, ...env } : process.env,
  });
}

async function withRepo(work: (repo: string) => Promise<void>) {
  const repo = await mkdtemp(join(tmpdir(), 'atelier-file-history-'));
  try {
    git(repo, ['init', '-b', 'main']);
    git(repo, ['config', 'user.name', 'Alice']);
    git(repo, ['config', 'user.email', 'alice@example.com']);
    clearGitOpenCache();
    await work(repo);
  } finally {
    clearGitOpenCache();
    await rm(repo, { recursive: true, force: true });
  }
}

describe('readGitFileBlame', () => {
  it('groups contiguous lines from multiple commits into blocks and supports specific ref', async () => {
    await withRepo(async (repo) => {
      await writeFile(join(repo, 'notes.txt'), 'line 1\nline 2\nline 3\n', 'utf8');
      git(repo, ['add', 'notes.txt']);
      git(repo, ['commit', '-m', 'initial notes'], {
        GIT_AUTHOR_NAME: 'Alice',
        GIT_AUTHOR_EMAIL: 'alice@example.com',
        GIT_AUTHOR_DATE: '2026-01-10T10:00:00Z',
        GIT_COMMITTER_DATE: '2026-01-10T10:00:00Z',
      });
      const firstOid = git(repo, ['rev-parse', 'HEAD']).trim();

      await writeFile(join(repo, 'notes.txt'), 'line 1\nline 2 edited\nline 3 edited\n', 'utf8');
      git(repo, ['add', 'notes.txt']);
      git(repo, ['commit', '-m', 'update lines 2 and 3'], {
        GIT_AUTHOR_NAME: 'Bob',
        GIT_AUTHOR_EMAIL: 'bob@example.com',
        GIT_AUTHOR_DATE: '2026-01-11T12:00:00Z',
        GIT_COMMITTER_DATE: '2026-01-11T12:00:00Z',
      });
      const secondOid = git(repo, ['rev-parse', 'HEAD']).trim();

      const local = await LocalGit.open(repo);
      const latest = await readGitFileBlame(local, { path: 'notes.txt' });
      gitFileBlameResponse.parse(latest);

      assert.equal(latest.path, 'notes.txt');
      assert.equal(latest.blocks.length, 2);
      assert.deepEqual(latest.blocks[0], {
        startLine: 1,
        endLine: 1,
        oid: firstOid,
        author: 'Alice',
        authorTimeMs: Date.parse('2026-01-10T10:00:00Z'),
        summary: 'initial notes',
      });
      assert.deepEqual(latest.blocks[1], {
        startLine: 2,
        endLine: 3,
        oid: secondOid,
        author: 'Bob',
        authorTimeMs: Date.parse('2026-01-11T12:00:00Z'),
        summary: 'update lines 2 and 3',
      });

      const atFirst = await readGitFileBlame(local, { path: 'notes.txt', ref: firstOid });
      gitFileBlameResponse.parse(atFirst);
      assert.equal(atFirst.blocks.length, 1);
      assert.equal(atFirst.blocks[0]?.startLine, 1);
      assert.equal(atFirst.blocks[0]?.endLine, 3);
      assert.equal(atFirst.blocks[0]?.oid, firstOid);
      assert.equal(atFirst.blocks[0]?.author, 'Alice');
    });
  });

  it('normalizes uncommitted lines to 40-zero oid', async () => {
    await withRepo(async (repo) => {
      await writeFile(join(repo, 'app.txt'), 'committed\n', 'utf8');
      git(repo, ['add', 'app.txt']);
      git(repo, ['commit', '-m', 'init']);
      const firstOid = git(repo, ['rev-parse', 'HEAD']).trim();

      await writeFile(join(repo, 'app.txt'), 'committed\ndirty 1\ndirty 2\n', 'utf8');

      const local = await LocalGit.open(repo);
      const blame = await readGitFileBlame(local, { path: 'app.txt' });
      assert.equal(blame.blocks.length, 2);
      assert.equal(blame.blocks[0]?.oid, firstOid);
      assert.equal(blame.blocks[1]?.oid, '0'.repeat(40));
      assert.equal(blame.blocks[1]?.startLine, 2);
      assert.equal(blame.blocks[1]?.endLine, 3);
    });
  });

  it('rejects invalid paths and refs', async () => {
    await withRepo(async (repo) => {
      await writeFile(join(repo, 'a.txt'), 'hello\n', 'utf8');
      git(repo, ['add', 'a.txt']);
      git(repo, ['commit', '-m', 'init']);

      const local = await LocalGit.open(repo);
      await assert.rejects(() => readGitFileBlame(local, { path: '../secret.txt' }));
      await assert.rejects(() => readGitFileBlame(local, { path: '.git/config' }));
      await assert.rejects(() => readGitFileBlame(local, { path: 'a.txt', ref: '-L1,1' }));
      await assert.rejects(() => readGitFileBlame(local, { path: 'a.txt', ref: 'main..HEAD' }));
    });
  });
});

describe('readGitFileHistory', () => {
  it('follows commits across git mv rename and paginates with limit/offset/nextOffset', async () => {
    await withRepo(async (repo) => {
      await writeFile(join(repo, 'old.txt'), 'v1\n', 'utf8');
      git(repo, ['add', 'old.txt']);
      git(repo, ['commit', '-m', 'create old.txt']);
      const c1 = git(repo, ['rev-parse', 'HEAD']).trim();

      await writeFile(join(repo, 'old.txt'), 'v1\nv2\n', 'utf8');
      git(repo, ['add', 'old.txt']);
      git(repo, ['commit', '-m', 'edit old.txt']);
      const c2 = git(repo, ['rev-parse', 'HEAD']).trim();

      git(repo, ['mv', 'old.txt', 'new.txt']);
      git(repo, ['commit', '-m', 'rename to new.txt']);
      const c3 = git(repo, ['rev-parse', 'HEAD']).trim();

      await writeFile(join(repo, 'new.txt'), 'v1\nv2\nv3\n', 'utf8');
      git(repo, ['add', 'new.txt']);
      git(repo, ['commit', '-m', 'edit new.txt']);
      const c4 = git(repo, ['rev-parse', 'HEAD']).trim();

      const local = await LocalGit.open(repo);
      const page1 = await readGitFileHistory(local, { path: 'new.txt', limit: 2, offset: 0 });
      gitFileHistoryResponse.parse(page1);
      assert.equal(page1.path, 'new.txt');
      assert.deepEqual(
        page1.items.map((item) => item.oid),
        [c4, c3],
      );
      assert.equal(page1.nextOffset, 2);

      const page2 = await readGitFileHistory(local, { path: 'new.txt', limit: 2, offset: 2 });
      gitFileHistoryResponse.parse(page2);
      assert.deepEqual(
        page2.items.map((item) => item.oid),
        [c2, c1],
      );
      assert.equal(page2.nextOffset, null);

      const clamped = await readGitFileHistory(local, { path: 'new.txt', limit: 500, offset: -5 });
      gitFileHistoryResponse.parse(clamped);
      assert.equal(clamped.items.length, 4);
      assert.equal(clamped.nextOffset, null);
    });
  });

  it('rejects invalid paths', async () => {
    await withRepo(async (repo) => {
      const local = await LocalGit.open(repo);
      await assert.rejects(() => readGitFileHistory(local, { path: '../outside.txt' }));
    });
  });
});
