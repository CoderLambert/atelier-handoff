/**
 * @file 验证 commit-plan 快照的批量 check-attr 与局部 cat-file --batch-check / --batch 辅助模块。
 * @implementation 使用真实临时 Git 仓库覆盖多文件属性顺序、二进制与文本 blob 精确还原、缺失对象标记与预算一致性。
 * @updated 2026-12-28T23:35:00-08:00
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { LocalGit } from '#server/modules/git/git-cli.js';
import {
  readBatchedBlobBytes,
  readBatchedBlobMetadata,
  readBatchedGitAttributes,
} from '#server/modules/git/commit-plan/snapshot-batch.js';
import { clearGitOpenCache } from '#server/modules/git/git-open-cache.js';

function git(cwd: string, args: string[]) {
  return execFileSync('git', args, { cwd, encoding: 'utf8' });
}

async function withRepo(work: (repo: string) => Promise<void>) {
  const repo = await mkdtemp(join(tmpdir(), 'atelier-snap-batch-'));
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

describe('commit-plan snapshot-batch helpers', () => {
  it('batches check-attr for multiple paths preserving index-then-worktree order', async () => {
    await withRepo(async (repo) => {
      await writeFile(join(repo, '.gitattributes'), '*.bin binary\n*.txt text eol=lf\n', 'utf8');
      await writeFile(join(repo, 'a.txt'), 'hello\n', 'utf8');
      await writeFile(join(repo, 'b.bin'), Buffer.from([0, 1, 2, 3]));
      git(repo, ['add', '.gitattributes', 'a.txt', 'b.bin']);
      git(repo, ['commit', '-m', 'init']);

      // Change worktree .gitattributes without staging to verify index vs worktree distinction.
      await writeFile(join(repo, '.gitattributes'), '*.txt -diff\n', 'utf8');

      const local = await LocalGit.open(repo);
      const attrs = await readBatchedGitAttributes(local, ['a.txt', 'b.bin']);
      const aAttrs = attrs.get('a.txt');
      const bAttrs = attrs.get('b.bin');
      assert.ok(aAttrs && bAttrs);
      assert.equal(aAttrs.length, 10);
      assert.deepEqual(
        aAttrs.slice(0, 5).map((item) => item.source),
        ['index', 'index', 'index', 'index', 'index'],
      );
      assert.deepEqual(
        aAttrs.slice(5, 10).map((item) => item.source),
        ['worktree', 'worktree', 'worktree', 'worktree', 'worktree'],
      );
      assert.equal(
        aAttrs.find((item) => item.source === 'index' && item.name === 'eol')?.value,
        'lf',
      );
      assert.equal(
        aAttrs.find((item) => item.source === 'worktree' && item.name === 'diff')?.value,
        'unset',
      );
      assert.equal(
        bAttrs.find((item) => item.source === 'index' && item.name === 'diff')?.value,
        'unset',
      );
    });
  });

  it('batches cat-file --batch-check and --batch for text and binary blobs accurately', async () => {
    await withRepo(async (repo) => {
      const textPayload = Buffer.from('hello world\nline2\n', 'utf8');
      const binPayload = Buffer.from([0x00, 0x0a, 0xff, 0x00, 0x42, 0x0a]);
      await writeFile(join(repo, 'text.txt'), textPayload);
      await writeFile(join(repo, 'raw.bin'), binPayload);
      git(repo, ['add', 'text.txt', 'raw.bin']);
      git(repo, ['commit', '-m', 'init']);

      const textOid = git(repo, ['rev-parse', 'HEAD:text.txt']).trim();
      const binOid = git(repo, ['rev-parse', 'HEAD:raw.bin']).trim();
      const missingOid = '0'.repeat(40);

      const local = await LocalGit.open(repo);
      const meta = await readBatchedBlobMetadata(local, [textOid, binOid, missingOid]);
      assert.deepEqual(meta.get(textOid), { type: 'blob', size: textPayload.length });
      assert.deepEqual(meta.get(binOid), { type: 'blob', size: binPayload.length });
      assert.equal(meta.get(missingOid), 'missing');

      const expectedSizes = new Map([
        [textOid, textPayload.length],
        [binOid, binPayload.length],
      ]);
      const bytes = await readBatchedBlobBytes(
        local,
        [textOid, binOid, textOid],
        expectedSizes,
        1024 * 1024,
      );
      assert.deepEqual(bytes.get(textOid), textPayload);
      assert.deepEqual(bytes.get(binOid), binPayload);
    });
  });
});
