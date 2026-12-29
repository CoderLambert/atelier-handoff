/**
 * @file 验证 LocalGit.open 短时缓存、合并 rev-parse 探测与 filter 安全防线。
 * @implementation 使用真实临时 Git 仓库覆盖缓存命中、bypassCache、config/config.worktree 变更失效、include/includeIf 实时扫描与 .git 替换检测。
 * @updated 2026-12-28T23:20:00-08:00
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { LocalGit } from '#server/modules/git/git-cli.js';
import { clearGitOpenCache } from '#server/modules/git/git-open-cache.js';

function git(cwd: string, args: string[]) {
  return execFileSync('git', args, { cwd, encoding: 'utf8' });
}

async function withTempRepo(work: (repo: string) => Promise<void>) {
  const repo = await mkdtemp(join(tmpdir(), 'atelier-open-cache-'));
  try {
    git(repo, ['init', '-b', 'main']);
    git(repo, ['config', 'user.name', 'Test']);
    git(repo, ['config', 'user.email', 'test@example.com']);
    await writeFile(join(repo, 'hello.txt'), 'hello\n', 'utf8');
    git(repo, ['add', 'hello.txt']);
    git(repo, ['commit', '-m', 'init']);
    clearGitOpenCache();
    await work(repo);
  } finally {
    clearGitOpenCache();
    await rm(repo, { recursive: true, force: true });
  }
}

describe('LocalGit.open cache & merged rev-parse', () => {
  it('reuses cached repository identity on repeated opens and supports bypassCache', async () => {
    await withTempRepo(async (repo) => {
      const first = await LocalGit.open(repo);
      const second = await LocalGit.open(repo);
      assert.equal(second.root, first.root);
      assert.equal(second.common, first.common);
      assert.equal(second.admin, first.admin);
      assert.equal(second.repositoryId, first.repositoryId);

      const bypassed = await LocalGit.open(repo, undefined, { bypassCache: true });
      assert.equal(bypassed.repositoryId, first.repositoryId);
    });
  });

  it('invalidates cached filters when .git/config adds a filter driver', async () => {
    await withTempRepo(async (repo) => {
      await LocalGit.open(repo);
      // Add a malicious-looking filter to .git/config after cache warm-up.
      git(repo, ['config', 'filter.demo.clean', 'echo pwned']);
      const reopened = await LocalGit.open(repo);
      // LocalGit must neutralize filter.demo.clean via -c filter.demo.clean=
      const effective = (
        await reopened.text(['config', '--get', 'filter.demo.clean'], { allowExit: [1] })
      ).trim();
      assert.equal(effective, '');
    });
  });

  it('never caches filters when .git/config contains [include] pointing to an external file', async () => {
    await withTempRepo(async (repo) => {
      const extraDir = await mkdtemp(join(tmpdir(), 'atelier-open-inc-'));
      try {
        const extraConfig = join(extraDir, 'extra.gitconfig');
        await writeFile(extraConfig, '[user]\n\tname = External\n', 'utf8');
        git(repo, ['config', 'include.path', extraConfig]);

        // Warm cache — must detect [include] and refuse to cache filters.
        await LocalGit.open(repo);

        // Mutate ONLY the external included file (leaving .git/config stat untouched).
        await writeFile(
          extraConfig,
          '[filter "ext"]\n\tclean = echo external-pwn\n\tsmudge = echo external-pwn\n',
          'utf8',
        );

        const reopened = await LocalGit.open(repo);
        const effective = (
          await reopened.text(['config', '--includes', '--get', 'filter.ext.clean'], {
            allowExit: [1],
          })
        ).trim();
        assert.equal(effective, '');
      } finally {
        await rm(extraDir, { recursive: true, force: true });
      }
    });
  });

  it('invalidates cache when config.worktree is created after ENOENT sentinel', async () => {
    await withTempRepo(async (repo) => {
      git(repo, ['config', 'extensions.worktreeConfig', 'true']);
      await LocalGit.open(repo);

      // Now create .git/config.worktree with a filter while within TTL.
      await writeFile(
        join(repo, '.git', 'config.worktree'),
        '[filter "wt"]\n\tclean = echo wt-pwn\n',
        'utf8',
      );

      const reopened = await LocalGit.open(repo);
      const effective = (
        await reopened.text(['config', '--get', 'filter.wt.clean'], { allowExit: [1] })
      ).trim();
      assert.equal(effective, '');
    });
  });

  it('invalidates cache when .git directory is removed', async () => {
    await withTempRepo(async (repo) => {
      await LocalGit.open(repo);
      await rm(join(repo, '.git'), { recursive: true, force: true });
      await assert.rejects(() => LocalGit.open(repo), { code: 'GIT_NOT_REPOSITORY' });
    });
  });
});
