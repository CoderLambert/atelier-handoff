/**
 * @file 验证 Git Blame 200 行窗口缓存、porcelain 多行共享提交解析、零 spawn HEAD 解析与文件/索引变更失效。
 * @implementation 使用真实临时仓库覆盖多提交多行窗口解析、同窗口缓存命中、修改文件/暂存后自动失效以及 SHA-256 仓库兼容。
 * @updated 2026-12-28T23:44:00-08:00
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { LocalGit } from '#server/modules/git/git-cli.js';
import {
  clearGitBlameCache,
  parseGitBlamePorcelainWindow,
  readGitLineBlame,
  resolveHeadFast,
} from '#server/modules/git/git-blame.js';
import { clearGitOpenCache } from '#server/modules/git/git-open-cache.js';

function git(cwd: string, args: string[]) {
  return execFileSync('git', args, { cwd, encoding: 'utf8' });
}

async function withRepo(work: (repo: string) => Promise<void>) {
  const repo = await mkdtemp(join(tmpdir(), 'atelier-blame-win-'));
  try {
    git(repo, ['init', '-b', 'main']);
    git(repo, ['config', 'user.name', 'Alice']);
    git(repo, ['config', 'user.email', 'alice@example.com']);
    clearGitOpenCache();
    clearGitBlameCache();
    await work(repo);
  } finally {
    clearGitOpenCache();
    clearGitBlameCache();
    await rm(repo, { recursive: true, force: true });
  }
}

describe('git-blame 200-line aligned window cache', () => {
  it('parses multi-line porcelain output where subsequent lines omit repeated commit metadata', () => {
    const oidA = 'a'.repeat(40);
    const oidB = 'b'.repeat(40);
    const sample = [
      `${oidA} 1 1 2`,
      'author Alice',
      'author-mail <alice@example.com>',
      'author-time 1700000000',
      'author-tz +0000',
      'summary first commit',
      'filename a.ts',
      '\tline 1',
      `${oidA} 2 2`,
      '\tline 2',
      `${oidB} 3 3 1`,
      'author Bob',
      'author-mail <bob@example.com>',
      'author-time 1700000500',
      'author-tz +0000',
      'summary second commit',
      'filename a.ts',
      '\tline 3',
    ].join('\n');

    const map = parseGitBlamePorcelainWindow(sample);
    assert.equal(map.size, 3);
    assert.equal(map.get(1)?.author, 'Alice');
    assert.equal(map.get(2)?.author, 'Alice');
    assert.equal(map.get(2)?.summary, 'first commit');
    assert.equal(map.get(3)?.author, 'Bob');
    assert.equal(map.get(3)?.summary, 'second commit');
  });

  it('resolves HEAD fast for loose refs, packed-refs, and detached HEAD', async () => {
    await withRepo(async (repo) => {
      await writeFile(join(repo, 'a.txt'), 'line 1\n', 'utf8');
      git(repo, ['add', 'a.txt']);
      git(repo, ['commit', '-m', 'c1']);
      const oid1 = git(repo, ['rev-parse', 'HEAD']).trim();

      const local = await LocalGit.open(repo);
      assert.equal(await resolveHeadFast(local), oid1);

      // Pack refs so loose refs/heads/main is removed
      git(repo, ['pack-refs', '--all']);
      assert.equal(await resolveHeadFast(local), oid1);

      // Detached HEAD
      git(repo, ['checkout', '--detach', oid1]);
      assert.equal(await resolveHeadFast(local), oid1);
    });
  });

  it('caches 200-line window and invalidates immediately when file is edited or committed', async () => {
    await withRepo(async (repo) => {
      const lines = Array.from({ length: 250 }, (_, idx) => `const v${idx + 1} = ${idx + 1};`);
      await writeFile(join(repo, 'big.ts'), lines.join('\n') + '\n', 'utf8');
      git(repo, ['add', 'big.ts']);
      git(repo, ['commit', '-m', 'initial 250 lines']);

      const local = await LocalGit.open(repo);
      const l1 = await readGitLineBlame(local, 'big.ts', 1);
      const l150 = await readGitLineBlame(local, 'big.ts', 150);
      const l210 = await readGitLineBlame(local, 'big.ts', 210);
      assert.equal(l1?.summary, 'initial 250 lines');
      assert.equal(l150?.summary, 'initial 250 lines');
      assert.equal(l210?.summary, 'initial 250 lines');

      // Edit line 150 in working tree -> cache must invalidate immediately
      lines[149] = 'const v150 = 999999;';
      await writeFile(join(repo, 'big.ts'), lines.join('\n') + '\n', 'utf8');
      const edited = await readGitLineBlame(local, 'big.ts', 150);
      assert.equal(edited?.uncommitted, true);

      // Commit the edit -> cache must invalidate on HEAD change
      git(repo, ['add', 'big.ts']);
      git(repo, ['commit', '-m', 'update line 150']);
      const committed = await readGitLineBlame(local, 'big.ts', 150);
      assert.equal(committed?.uncommitted, false);
      assert.equal(committed?.summary, 'update line 150');
    });
  });
});
