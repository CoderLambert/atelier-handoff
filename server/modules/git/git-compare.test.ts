/**
 * @file 验证分支对比后端引擎（git-compare.ts）。
 * @implementation 使用真实临时 Git 仓库覆盖分叉领先/落后计数、重命名与空白忽略、无共同祖先、二进制与超大文件截断以及提交分页。
 * @updated 2026-12-29T20:50:00-06:00
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, rename, rm, unlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { AppError } from '#shared/errors.js';
import {
  gitCompareFilePairResponse,
  gitCompareSummary,
  gitHistorySchema,
} from '#shared/git/git-workbench.js';
import { LocalGit } from './git-cli.js';
import {
  readGitCompareCommits,
  readGitCompareFilePair,
  readGitCompareSummary,
} from './git-compare.js';
import { clearGitOpenCache } from './git-open-cache.js';

function git(cwd: string, args: string[]): string {
  return execFileSync('git', args, { cwd, encoding: 'utf8' });
}

async function withRepo(work: (repo: string) => Promise<void>) {
  const repo = await mkdtemp(join(tmpdir(), 'atelier-compare-'));
  try {
    git(repo, ['init', '-b', 'main']);
    git(repo, ['config', 'user.name', 'Test User']);
    git(repo, ['config', 'user.email', 'test@example.com']);
    clearGitOpenCache();
    await work(repo);
  } finally {
    clearGitOpenCache();
    await rm(repo, { recursive: true, force: true });
  }
}

describe('git-compare', () => {
  it('computes merge-base, ahead/behind, renames with spaces, binary files, and ignoreWhitespace', async () => {
    await withRepo(async (repo) => {
      await writeFile(join(repo, 'app.ts'), 'export const a = 1;\nexport const b = 2;\n', 'utf8');
      await writeFile(join(repo, 'old name.txt'), 'hello world\nkeep line\n', 'utf8');
      await writeFile(join(repo, 'obsolete.txt'), 'bye\n', 'utf8');
      await writeFile(join(repo, 'ws.txt'), 'alpha\nbeta\n', 'utf8');
      git(repo, ['add', '.']);
      git(repo, ['commit', '-m', 'base init']);
      const mergeBaseOid = git(repo, ['rev-parse', 'HEAD']).trim();

      await writeFile(join(repo, 'app.ts'), 'export const a = 999;\nexport const b = 2;\n', 'utf8');
      await writeFile(join(repo, 'main-only.txt'), 'main branch\n', 'utf8');
      git(repo, ['add', '.']);
      git(repo, ['commit', '-m', 'main diverges']);
      const baseOid = git(repo, ['rev-parse', 'HEAD']).trim();

      git(repo, ['checkout', '-b', 'feat/compare-test', mergeBaseOid]);
      await writeFile(join(repo, 'app.ts'), 'export const a = 1;\nexport const b = 42;\n', 'utf8');
      await rename(join(repo, 'old name.txt'), join(repo, 'new name.txt'));
      await unlink(join(repo, 'obsolete.txt'));
      await writeFile(join(repo, 'added.txt'), 'new file\nsecond line\n', 'utf8');
      await writeFile(join(repo, 'ws.txt'), 'alpha   \n   beta\n', 'utf8');
      git(repo, ['add', '.']);
      git(repo, ['commit', '-m', 'feat step 1']);

      await writeFile(join(repo, 'bin.dat'), Buffer.from([0x89, 0x50, 0x4e, 0x00, 0x01, 0x02]));
      git(repo, ['add', '.']);
      git(repo, ['commit', '-m', 'feat step 2']);
      const headOid = git(repo, ['rev-parse', 'HEAD']).trim();

      const local = await LocalGit.open(repo);
      const summary = await readGitCompareSummary(local, {
        baseRef: 'main',
        headRef: 'feat/compare-test',
      });
      gitCompareSummary.parse(summary);

      assert.equal(summary.baseOid, baseOid);
      assert.equal(summary.headOid, headOid);
      assert.equal(summary.mergeBaseOid, mergeBaseOid);
      assert.equal(summary.behind, 1);
      assert.equal(summary.ahead, 2);

      const renamed = summary.files.find((f) => f.path === 'new name.txt');
      assert.ok(renamed);
      assert.equal(renamed.status, 'R');
      assert.equal(renamed.previousPath, 'old name.txt');

      const added = summary.files.find((f) => f.path === 'added.txt');
      assert.ok(added);
      assert.equal(added.status, 'A');
      assert.equal(added.added, 2);
      assert.equal(added.removed, 0);

      const deleted = summary.files.find((f) => f.path === 'obsolete.txt');
      assert.ok(deleted);
      assert.equal(deleted.status, 'D');
      assert.equal(deleted.added, 0);
      assert.equal(deleted.removed, 1);

      const bin = summary.files.find((f) => f.path === 'bin.dat');
      assert.ok(bin);
      assert.equal(bin.binary, true);
      assert.equal(bin.added, null);
      assert.equal(bin.removed, null);

      const wsEntry = summary.files.find((f) => f.path === 'ws.txt');
      assert.ok(wsEntry);
      assert.equal(wsEntry.added, 2);

      const mainOnly = summary.files.find((f) => f.path === 'main-only.txt');
      assert.equal(mainOnly, undefined);

      assert.equal(summary.totalAdded, 5);
      assert.equal(summary.totalRemoved, 4);

      const summaryIgnoreWs = await readGitCompareSummary(local, {
        baseRef: 'main',
        headRef: 'feat/compare-test',
        ignoreWhitespace: true,
      });
      const wsIgnored = summaryIgnoreWs.files.find((f) => f.path === 'ws.txt');
      assert.equal(wsIgnored?.added ?? 0, 0);
      assert.equal(wsIgnored?.removed ?? 0, 0);
      assert.equal(summaryIgnoreWs.totalAdded, 3);
      assert.equal(summaryIgnoreWs.totalRemoved, 2);
    });
  });

  it('handles orphan branches with no common ancestor and missing/invalid refs', async () => {
    await withRepo(async (repo) => {
      await writeFile(join(repo, 'root.txt'), 'main root\n', 'utf8');
      git(repo, ['add', '.']);
      git(repo, ['commit', '-m', 'main root']);

      git(repo, ['checkout', '--orphan', 'orphan-branch']);
      git(repo, ['rm', '-rf', '.']);
      await writeFile(join(repo, 'orphan.txt'), 'independent\n', 'utf8');
      git(repo, ['add', '.']);
      git(repo, ['commit', '-m', 'orphan root']);

      const local = await LocalGit.open(repo);
      const summary = await readGitCompareSummary(local, {
        baseRef: 'main',
        headRef: 'orphan-branch',
      });
      assert.equal(summary.mergeBaseOid, null);
      assert.equal(summary.behind, 1);
      assert.equal(summary.ahead, 1);
      assert.equal(summary.files.length, 2);

      await assert.rejects(
        () => readGitCompareSummary(local, { baseRef: 'does-not-exist', headRef: 'main' }),
        (error: unknown) =>
          error instanceof AppError && error.code === 'GIT_REF_NOT_FOUND' && error.status === 404,
      );
      await assert.rejects(
        () => readGitCompareSummary(local, { baseRef: 'main', headRef: 'missing-head' }),
        (error: unknown) =>
          error instanceof AppError && error.code === 'GIT_REF_NOT_FOUND' && error.status === 404,
      );
      await assert.rejects(() =>
        readGitCompareSummary(local, { baseRef: '--invalid', headRef: 'main' }),
      );
    });
  });

  it('reads compare file pairs for modified, added, deleted, binary, and oversized files', async () => {
    await withRepo(async (repo) => {
      await writeFile(join(repo, 'mod.txt'), 'base line\n', 'utf8');
      await writeFile(join(repo, 'del.txt'), 'to remove\n', 'utf8');
      git(repo, ['add', '.']);
      git(repo, ['commit', '-m', 'merge base']);
      const mb = git(repo, ['rev-parse', 'HEAD']).trim();

      await writeFile(join(repo, 'mod.txt'), 'main tip line\n', 'utf8');
      git(repo, ['add', '.']);
      git(repo, ['commit', '-m', 'main tip']);

      git(repo, ['checkout', '-b', 'feat/pair', mb]);
      await writeFile(join(repo, 'mod.txt'), 'feature line\n', 'utf8');
      await writeFile(join(repo, 'add.txt'), 'fresh content\n', 'utf8');
      await unlink(join(repo, 'del.txt'));
      await writeFile(join(repo, 'img.bin'), Buffer.from([0x00, 0x01, 0x02, 0x03]));
      await writeFile(join(repo, 'huge.txt'), 'x'.repeat(2_200_000), 'utf8');
      git(repo, ['add', '.']);
      git(repo, ['commit', '-m', 'feat changes']);

      const local = await LocalGit.open(repo);

      const modPair = await readGitCompareFilePair(local, {
        baseRef: 'main',
        headRef: 'feat/pair',
        path: 'mod.txt',
      });
      gitCompareFilePairResponse.parse(modPair);
      assert.equal(modPair.originalText, 'base line\n');
      assert.equal(modPair.modifiedText, 'feature line\n');
      assert.equal(modPair.binary, false);

      const addPair = await readGitCompareFilePair(local, {
        baseRef: 'main',
        headRef: 'feat/pair',
        path: 'add.txt',
      });
      assert.equal(addPair.originalText, '');
      assert.equal(addPair.modifiedText, 'fresh content\n');
      assert.equal(addPair.binary, false);

      const delPair = await readGitCompareFilePair(local, {
        baseRef: 'main',
        headRef: 'feat/pair',
        path: 'del.txt',
      });
      assert.equal(delPair.originalText, 'to remove\n');
      assert.equal(delPair.modifiedText, '');
      assert.equal(delPair.binary, false);

      const binPair = await readGitCompareFilePair(local, {
        baseRef: 'main',
        headRef: 'feat/pair',
        path: 'img.bin',
      });
      assert.equal(binPair.binary, true);
      assert.equal(binPair.originalText, '');
      assert.equal(binPair.modifiedText, '');

      const hugePair = await readGitCompareFilePair(local, {
        baseRef: 'main',
        headRef: 'feat/pair',
        path: 'huge.txt',
      });
      assert.equal(hugePair.truncated, true);
      assert.equal(hugePair.binary, false);

      // Rename regression: reading renamed file pair with previousPath resolves original from merge-base
      await rename(join(repo, 'mod.txt'), join(repo, 'mod-renamed.txt'));
      git(repo, ['add', '.']);
      git(repo, ['commit', '-m', 'rename mod']);
      const renamedPair = await readGitCompareFilePair(local, {
        baseRef: 'main',
        headRef: 'feat/pair',
        path: 'mod-renamed.txt',
        previousPath: 'mod.txt',
      });
      assert.equal(renamedPair.originalText, 'base line\n');
      assert.equal(renamedPair.modifiedText, 'feature line\n');
    });
  });

  it('paginates compare commits', async () => {
    await withRepo(async (repo) => {
      await writeFile(join(repo, 'base.txt'), 'v0\n', 'utf8');
      git(repo, ['add', '.']);
      git(repo, ['commit', '-m', 'base commit']);

      git(repo, ['checkout', '-b', 'feat/log']);
      for (let i = 1; i <= 3; i++) {
        await writeFile(join(repo, `f${i}.txt`), `content ${i}\n`, 'utf8');
        git(repo, ['add', '.']);
        git(repo, ['commit', '-m', `feat commit ${i}`]);
      }

      const local = await LocalGit.open(repo);
      const page1 = await readGitCompareCommits(local, {
        baseRef: 'main',
        headRef: 'feat/log',
        limit: 2,
        offset: 0,
      });
      gitHistorySchema.parse(page1);
      assert.equal(page1.items.length, 2);
      assert.equal(page1.nextOffset, 2);
      assert.equal(page1.items[0]?.subject, 'feat commit 3');
      assert.equal(page1.items[1]?.subject, 'feat commit 2');

      const page2 = await readGitCompareCommits(local, {
        baseRef: 'main',
        headRef: 'feat/log',
        limit: 2,
        offset: 2,
      });
      assert.equal(page2.items.length, 1);
      assert.equal(page2.nextOffset, null);
      assert.equal(page2.items[0]?.subject, 'feat commit 1');
    });
  });
});
