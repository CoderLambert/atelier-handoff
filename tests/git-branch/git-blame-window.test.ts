/**
 * @file 验证 Git Blame 200 行窗口缓存、porcelain 多行共享提交解析、零 spawn HEAD 解析与文件/索引变更失效。
 * @implementation 使用真实临时仓库覆盖多提交多行窗口解析、同窗口缓存命中、修改文件/暂存后自动失效以及 SHA-256 仓库兼容。
 * @updated 2027-01-01T11:02:00-08:00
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

  it('handles wide 200-line windows (> 300 KiB), short files, out-of-range lines, and SHA-256 repos', async () => {
    await withRepo(async (repo) => {
      clearGitBlameCache();
      // 200 lines * 1,600 chars = ~320 KiB porcelain output (exceeded old 256 KiB buffer)
      const wideLines = Array.from(
        { length: 200 },
        (_, i) => `const k${i} = "${'x'.repeat(1600)}";`,
      );
      await writeFile(join(repo, 'wide.ts'), wideLines.join('\n') + '\n', 'utf8');
      await writeFile(join(repo, 'short.ts'), 'const a = 1;\nconst b = 2;\n', 'utf8');
      git(repo, ['add', '.']);
      git(repo, ['commit', '-m', 'add wide and short files']);

      const local = await LocalGit.open(repo);
      const wideResult = await readGitLineBlame(local, 'wide.ts', 120);
      assert.equal(wideResult?.summary, 'add wide and short files');

      const shortResult = await readGitLineBlame(local, 'short.ts', 2);
      assert.equal(shortResult?.summary, 'add wide and short files');

      const outOfRange = await readGitLineBlame(local, 'short.ts', 250);
      assert.equal(outOfRange, null);
    });

    // SHA-256 repository support
    const sha256Dir = await mkdtemp(join(tmpdir(), 'atelier-git-blame-sha256-'));
    try {
      clearGitBlameCache();
      git(sha256Dir, ['init', '--object-format=sha256', '-b', 'main']);
      git(sha256Dir, ['config', 'user.name', 'Test']);
      git(sha256Dir, ['config', 'user.email', 'test@example.com']);
      await writeFile(join(sha256Dir, 'sha256.ts'), 'export const ok = true;\n', 'utf8');
      git(sha256Dir, ['add', 'sha256.ts']);
      git(sha256Dir, ['commit', '-m', 'sha256 commit']);

      const local = await LocalGit.open(sha256Dir);
      const head = await resolveHeadFast(local);
      assert.ok(head && head.length === 64, 'expected 64-char SHA-256 HEAD OID');
      const blame = await readGitLineBlame(local, 'sha256.ts', 1);
      assert.equal(blame?.oid, head);
      assert.equal(blame?.summary, 'sha256 commit');
    } finally {
      await rm(sha256Dir, { recursive: true, force: true });
    }
  });

  it('resolveHeadFast fails closed when an existing loose ref is symbolic/non-OID even if packed-refs has an entry', async () => {
    await withRepo(async (repo) => {
      await writeFile(join(repo, 'a.txt'), 'v1\n', 'utf8');
      git(repo, ['add', 'a.txt']);
      git(repo, ['commit', '-m', 'c1']);
      git(repo, ['pack-refs', '--all']);

      const local = await LocalGit.open(repo);
      const packedOid = await resolveHeadFast(local);
      assert.ok(packedOid && packedOid.length === 40);

      // Create a symbolic loose ref shadowing packed-refs
      await writeFile(
        join(local.common, 'refs', 'heads', 'main'),
        'ref: refs/heads/other\n',
        'utf8',
      );
      const shadowed = await resolveHeadFast(local);
      assert.equal(shadowed, null);
    });
  });

  it('resolveHeadFast fails closed on per-worktree refs and readGitLineBlame caches negative untracked results', async () => {
    await withRepo(async (repo) => {
      clearGitBlameCache();
      await writeFile(join(repo, 'tracked.txt'), 'v1\n', 'utf8');
      git(repo, ['add', 'tracked.txt']);
      git(repo, ['commit', '-m', 'c1']);
      await writeFile(join(repo, 'untracked.txt'), 'line1\nline2\n', 'utf8');

      const local = await LocalGit.open(repo);

      // Spy on local.run to verify negative untracked blame is cached within the 200-line window
      let blameSpawns = 0;
      const origRun = local.run.bind(local);
      local.run = (args, options) => {
        if (args[0] === 'blame') blameSpawns += 1;
        return origRun(args, options);
      };

      assert.equal(await readGitLineBlame(local, 'untracked.txt', 1), null);
      assert.equal(await readGitLineBlame(local, 'untracked.txt', 2), null);
      assert.equal(
        blameSpawns,
        1,
        'second lookup on untracked file should hit negative window cache',
      );

      // Staging the file changes indexStat and invalidates the negative cache immediately
      git(repo, ['add', 'untracked.txt']);
      const stagedBlame = await readGitLineBlame(local, 'untracked.txt', 1);
      assert.equal(stagedBlame?.uncommitted, true);
      assert.equal(blameSpawns, 2);

      // Per-worktree ref in HEAD (e.g. refs/worktree/custom) must fail closed to null
      await writeFile(join(local.admin, 'HEAD'), 'ref: refs/worktree/custom\n', 'utf8');
      assert.equal(await resolveHeadFast(local), null);
    });
  });
});
