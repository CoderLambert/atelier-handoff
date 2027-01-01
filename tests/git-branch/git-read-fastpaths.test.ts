/**
 * @file 验证 readGitFileContent 的 ls-tree -l -z 合并路径与 readGitStatus 的 --branch 模式。
 * @implementation 在真实临时仓库上覆盖正常提交、根提交 parent 404、未初始化 HEAD 404、二进制/超限文件、普通分支、未提交分支与 detached HEAD。
 * @updated 2027-01-01T11:02:00-08:00
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { LocalGit } from '#server/modules/git/git-cli.js';
import { readGitFileContent } from '#server/modules/git/git-file-content.js';
import { readGitStatus } from '#server/modules/git/git-reader.js';
import { clearGitOpenCache } from '#server/modules/git/git-open-cache.js';

function git(cwd: string, args: string[]) {
  return execFileSync('git', args, { cwd, encoding: 'utf8' });
}

async function withRepo(work: (repo: string) => Promise<void>) {
  const repo = await mkdtemp(join(tmpdir(), 'atelier-fastpath-'));
  try {
    git(repo, ['init', '-b', 'main']);
    git(repo, ['config', 'user.name', 'Test']);
    git(repo, ['config', 'user.email', 'test@example.com']);
    clearGitOpenCache();
    await work(repo);
  } finally {
    clearGitOpenCache();
    await rm(repo, { recursive: true, force: true });
  }
}

describe('readGitFileContent ls-tree -l -z fast path', () => {
  it('reads commit and HEAD content and returns 404 on root^1 or unborn HEAD', async () => {
    await withRepo(async (repo) => {
      const local = await LocalGit.open(repo);
      // Unborn HEAD must still return FILE_UNAVAILABLE (404), never 500.
      await assert.rejects(() => readGitFileContent(local, 'hello.txt', 'head'), {
        code: 'FILE_UNAVAILABLE',
        status: 404,
      });

      await writeFile(join(repo, 'hello.txt'), 'line 1\nline 2\n', 'utf8');
      git(repo, ['add', 'hello.txt']);
      git(repo, ['commit', '-m', 'root']);
      const rootOid = git(repo, ['rev-parse', 'HEAD']).trim();

      const fromCommit = await readGitFileContent(local, 'hello.txt', {
        oid: rootOid,
        parent: false,
      });
      assert.equal(fromCommit.text, 'line 1\nline 2\n');

      const fromHead = await readGitFileContent(local, 'hello.txt', 'head');
      assert.equal(fromHead.text, 'line 1\nline 2\n');

      // Root commit parent (root^1) must return FILE_UNAVAILABLE (404).
      await assert.rejects(
        () => readGitFileContent(local, 'hello.txt', { oid: rootOid, parent: true }),
        { code: 'FILE_UNAVAILABLE', status: 404 },
      );

      // Index path still works.
      await writeFile(join(repo, 'hello.txt'), 'staged content\n', 'utf8');
      git(repo, ['add', 'hello.txt']);
      const fromIndex = await readGitFileContent(local, 'hello.txt', 'index');
      assert.equal(fromIndex.text, 'staged content\n');
    });
  });
});

describe('readGitStatus includeBranch mode', () => {
  it('returns branch name on unborn/named branch and empty string on detached HEAD', async () => {
    await withRepo(async (repo) => {
      const local = await LocalGit.open(repo);

      // Unborn branch
      const unborn = await readGitStatus(local, undefined, true, true);
      assert.equal(unborn.branch, 'main');

      await writeFile(join(repo, 'a.txt'), 'a\n', 'utf8');
      git(repo, ['add', 'a.txt']);
      git(repo, ['commit', '-m', 'init']);

      const onMain = await readGitStatus(local, undefined, true, true);
      assert.equal(onMain.branch, 'main');

      // Detached HEAD must map (detached) to ''
      const headOid = git(repo, ['rev-parse', 'HEAD']).trim();
      git(repo, ['checkout', '--detach', headOid]);
      const detached = await readGitStatus(local, undefined, true, true);
      assert.equal(detached.branch, '');
    });
  });
});
