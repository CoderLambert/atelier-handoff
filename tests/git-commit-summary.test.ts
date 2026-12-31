/**
 * @file 验证提交摘要两阶段解析 parseRawNumstatZ 与按需单文件 Diff 读取。
 * @implementation 在真实临时仓库上覆盖根提交、M/A/D、含中文/空格/引号/制表符的重命名、纯权限变更、类型变更、二进制、子模块、空提交、合并提交、SHA-256 与大 blobSize 检测，并验证忽略空白不影响默认读取。
 * @updated 2027-01-01T01:00:00+08:00
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { chmod, mkdtemp, rm, symlink, unlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { LocalGit } from '#server/modules/git/git-cli.js';
import {
  parseRawNumstatZ,
  readCommitDetailSummary,
  readCommitFileDiff,
} from '#server/modules/git/git-commit-summary.js';
import { clearGitOpenCache } from '#server/modules/git/git-open-cache.js';

function git(cwd: string, args: string[]) {
  return execFileSync('git', args, { cwd, encoding: 'utf8' });
}

async function withRepo(work: (repo: string) => Promise<void>, initArgs: string[] = []) {
  const repo = await mkdtemp(join(tmpdir(), 'atelier-commit-sum-'));
  try {
    git(repo, ['init', '-b', 'main', ...initArgs]);
    git(repo, ['config', 'user.name', 'Test']);
    git(repo, ['config', 'user.email', 'test@example.com']);
    clearGitOpenCache();
    await work(repo);
  } finally {
    clearGitOpenCache();
    await rm(repo, { recursive: true, force: true });
  }
}

describe('git-commit-summary', () => {
  it('can ignore whitespace when reviewing one file without changing the default patch', async () => {
    await withRepo(async (repo) => {
      const path = 'indent.txt';
      for (const text of ['original', '  original']) {
        await writeFile(join(repo, path), text + '\n');
        git(repo, ['add', path]);
        git(repo, ['commit', '-m', 'indent']);
      }
      const local = await LocalGit.open(repo);
      const oid = git(repo, ['rev-parse', 'HEAD']).trim();
      assert.equal(
        (await readCommitFileDiff(local, oid, path, undefined, undefined, true)).text,
        '',
      );
      assert.match((await readCommitFileDiff(local, oid, path)).text, /\+  original/u);
    });
  });

  it('handles root commit, M/A/D, CJK/space/quote/tab rename, mode-only, typechange, binary, empty, and merge commits', async () => {
    await withRepo(async (repo) => {
      // 1. Root commit with text, binary, and large minified single-line bundle
      const bigBundle = 'export const x="' + 'a'.repeat(150_000) + '";\n';
      await writeFile(join(repo, 'base.txt'), 'line1\nline2\nline3\nline4\n', 'utf8');
      await writeFile(join(repo, 'script.sh'), '#!/bin/sh\necho hi\n', 'utf8');
      await writeFile(join(repo, 'logo.bin'), Buffer.from([0x00, 0x89, 0x50, 0x4e, 0x47, 0x00]));
      await writeFile(join(repo, 'bundle.min.js'), bigBundle, 'utf8');
      await writeFile(join(repo, 'to-delete.txt'), 'bye\n', 'utf8');
      await writeFile(join(repo, 'to-link.txt'), 'target\n', 'utf8');
      git(repo, ['add', '.']);
      git(repo, ['commit', '-m', 'root']);
      const rootOid = git(repo, ['rev-parse', 'HEAD']).trim();

      const local = await LocalGit.open(repo);
      const rootSummary = await readCommitDetailSummary(local, rootOid);
      assert.equal(rootSummary.oid, rootOid);
      assert.equal(rootSummary.files.length, 6);

      const bundleEntry = rootSummary.files.find((f) => f.path === 'bundle.min.js');
      assert.ok(bundleEntry);
      assert.equal(bundleEntry.status, 'A');
      assert.equal(bundleEntry.added, 1);
      assert.equal(bundleEntry.blobSize, Buffer.byteLength(bigBundle));

      const binEntry = rootSummary.files.find((f) => f.path === 'logo.bin');
      assert.ok(binEntry);
      assert.equal(binEntry.binary, true);
      assert.equal(binEntry.added, null);
      assert.equal(binEntry.removed, null);
      assert.equal(binEntry.blobSize, 6);

      // 2. Complex commit: rename with CJK + space + quote + tab, mode-only, typechange, delete
      const renamedName = '中文 "quoted"\tname.txt';
      await writeFile(join(repo, renamedName), 'line1\nline2\nline3\nline4 modified\n', 'utf8');
      await unlink(join(repo, 'base.txt'));
      await chmod(join(repo, 'script.sh'), 0o755);
      await unlink(join(repo, 'to-delete.txt'));
      await unlink(join(repo, 'to-link.txt'));
      await symlink('script.sh', join(repo, 'to-link.txt'));
      git(repo, ['add', '-A']);
      git(repo, ['commit', '-m', 'complex']);
      const complexOid = git(repo, ['rev-parse', 'HEAD']).trim();

      const complexSummary = await readCommitDetailSummary(local, complexOid);
      const renamed = complexSummary.files.find((f) => f.path === renamedName);
      assert.ok(renamed);
      assert.equal(renamed.status, 'R');
      assert.equal(renamed.previousPath, 'base.txt');
      assert.equal(renamed.added, 1);
      assert.equal(renamed.removed, 1);

      const modeOnly = complexSummary.files.find((f) => f.path === 'script.sh');
      assert.ok(modeOnly);
      assert.equal(modeOnly.oldMode, '100644');
      assert.equal(modeOnly.newMode, '100755');
      assert.equal(modeOnly.added, 0);
      assert.equal(modeOnly.removed, 0);

      const typeChanged = complexSummary.files.find((f) => f.path === 'to-link.txt');
      assert.ok(typeChanged);
      assert.equal(typeChanged.status, 'T');
      assert.equal(typeChanged.newMode, '120000');

      const deleted = complexSummary.files.find((f) => f.path === 'to-delete.txt');
      assert.ok(deleted);
      assert.equal(deleted.status, 'D');
      assert.equal(deleted.blobSize, 4);

      // Single-file diff for renamed file must return full rename diff
      const renameDiff = await readCommitFileDiff(local, complexOid, renamedName, 'base.txt');
      assert.ok(renameDiff.text.includes('rename from base.txt'));
      assert.ok(renameDiff.text.includes('line4 modified'));

      // 3. Empty commit
      git(repo, ['commit', '--allow-empty', '-m', 'empty']);
      const emptyOid = git(repo, ['rev-parse', 'HEAD']).trim();
      const emptySummary = await readCommitDetailSummary(local, emptyOid);
      assert.equal(emptySummary.files.length, 0);
      assert.equal(emptySummary.totalAdded, 0);
      assert.equal(emptySummary.totalRemoved, 0);

      // 4. Merge commit (--diff-merges=first-parent)
      git(repo, ['checkout', '-b', 'feature']);
      await writeFile(join(repo, 'feat.txt'), 'feat line\n', 'utf8');
      git(repo, ['add', 'feat.txt']);
      git(repo, ['commit', '-m', 'feat']);
      git(repo, ['checkout', 'main']);
      git(repo, ['merge', '--no-ff', 'feature', '-m', 'merge feature']);
      const mergeOid = git(repo, ['rev-parse', 'HEAD']).trim();

      const mergeSummary = await readCommitDetailSummary(local, mergeOid);
      assert.equal(mergeSummary.files.length, 1);
      assert.equal(mergeSummary.files[0]?.path, 'feat.txt');
    });
  });

  it('supports SHA-256 repositories', async () => {
    await withRepo(
      async (repo) => {
        await writeFile(join(repo, 'sha256.txt'), 'hello sha256\n', 'utf8');
        git(repo, ['add', 'sha256.txt']);
        git(repo, ['commit', '-m', 'init sha256']);
        const oid = git(repo, ['rev-parse', 'HEAD']).trim();
        assert.equal(oid.length, 64);

        const local = await LocalGit.open(repo);
        const summary = await readCommitDetailSummary(local, oid);
        assert.equal(summary.oid, oid);
        assert.equal(summary.files.length, 1);
        assert.equal(summary.files[0]?.path, 'sha256.txt');
        assert.equal(summary.files[0]?.blobSize, 13);
      },
      ['--object-format=sha256'],
    );
  });

  it('identifies submodule 160000 entries in parseRawNumstatZ', () => {
    const z40 = '0'.repeat(40);
    const oidA = 'a'.repeat(40);
    const raw = `:000000 160000 ${z40} ${oidA} A\0libs/sub\0` + `1\t0\tlibs/sub\0`;
    const parsed = parseRawNumstatZ(raw);
    assert.equal(parsed.length, 1);
    assert.equal(parsed[0]?.submodule, true);
    assert.equal(parsed[0]?.status, 'A');
    assert.equal(parsed[0]?.path, 'libs/sub');
  });
});
