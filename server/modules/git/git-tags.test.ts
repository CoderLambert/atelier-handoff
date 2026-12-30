/**
 * @file 测试 Git 标签管理与扩展提交图历史（--first-parent、-S pickaxe、%P parents、%D refs）。
 * @implementation 使用真实临时 Git 仓库覆盖轻量/附注标签（含以 `-` 开头的消息）、非法标签名拦截及合并提交历史过滤。
 * @updated 2026-12-29T21:35:00-06:00
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, it } from 'node:test';
import { LocalGit } from './git-cli.js';
import { createGitTag, deleteGitTag, listGitTags, readGitGraphHistory } from './git-tags.js';

const tempDirs: string[] = [];

function createTempRepo(): string {
  const dir = mkdtempSync(join(tmpdir(), 'atelier-git-tags-'));
  tempDirs.push(dir);
  execFileSync('git', ['init', '-b', 'main'], { cwd: dir });
  execFileSync('git', ['config', 'user.name', 'Test User'], { cwd: dir });
  execFileSync('git', ['config', 'user.email', 'test@example.com'], { cwd: dir });
  return dir;
}

function commitFile(dir: string, filename: string, content: string, message: string): string {
  writeFileSync(join(dir, filename), content, 'utf8');
  execFileSync('git', ['add', filename], { cwd: dir });
  execFileSync('git', ['commit', '-m', message], { cwd: dir });
  return execFileSync('git', ['rev-parse', 'HEAD'], { cwd: dir, encoding: 'utf8' }).trim();
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) rmSync(dir, { recursive: true, force: true });
  }
});

describe('git-tags', () => {
  it('creates, lists, and deletes lightweight and annotated tags (including dash-prefixed message)', async () => {
    const dir = createTempRepo();
    const initialOid = commitFile(dir, 'a.txt', 'hello\n', 'initial commit');
    const secondOid = commitFile(dir, 'a.txt', 'hello world\n', 'second commit');
    const git = await LocalGit.open(dir);

    assert.deepEqual(await listGitTags(git), []);

    const lightweight = await createGitTag(git, { name: 'v0.1.0', target: initialOid });
    assert.deepEqual(lightweight, { created: true, name: 'v0.1.0' });

    const annotated = await createGitTag(git, {
      name: 'v0.2.0',
      target: secondOid,
      message: '-release notes with leading dash',
    });
    assert.deepEqual(annotated, { created: true, name: 'v0.2.0' });

    const tags = await listGitTags(git);
    assert.equal(tags.length, 2);

    const v2 = tags.find((tag) => tag.name === 'v0.2.0');
    assert.ok(v2);
    assert.equal(v2.annotated, true);
    assert.equal(v2.targetOid, secondOid);
    assert.equal(v2.message, '-release notes with leading dash');
    assert.ok(v2.createdAt);

    const v1 = tags.find((tag) => tag.name === 'v0.1.0');
    assert.ok(v1);
    assert.equal(v1.annotated, false);
    assert.equal(v1.oid, initialOid);
    assert.equal(v1.targetOid, undefined);

    const deleted = await deleteGitTag(git, 'v0.1.0');
    assert.deepEqual(deleted, { deleted: true, name: 'v0.1.0' });

    const remaining = await listGitTags(git);
    assert.deepEqual(
      remaining.map((tag) => tag.name),
      ['v0.2.0'],
    );
  });

  it('rejects invalid tag names and refs/ prefix', async () => {
    const dir = createTempRepo();
    commitFile(dir, 'a.txt', 'hello\n', 'initial commit');
    const git = await LocalGit.open(dir);

    for (const invalidName of [
      '-bad',
      'refs/tags/v1',
      'bad name',
      'a..b',
      'a.lock',
      'a'.repeat(40),
    ]) {
      await assert.rejects(() => createGitTag(git, { name: invalidName }));
      await assert.rejects(() => deleteGitTag(git, invalidName));
    }
  });

  it('reads graph history with merge parents, refs, --first-parent, -S pickaxe, and path filter', async () => {
    const dir = createTempRepo();
    const baseOid = commitFile(dir, 'base.txt', 'base\n', 'base commit');

    execFileSync('git', ['checkout', '-b', 'feature'], { cwd: dir });
    const featureOid = commitFile(dir, 'feature.txt', '--needle-flag\n', 'feature commit');

    execFileSync('git', ['checkout', 'main'], { cwd: dir });
    const mainOid = commitFile(dir, 'main.txt', 'main work\n', 'main commit');

    execFileSync('git', ['merge', '--no-ff', 'feature', '-m', 'merge feature'], { cwd: dir });
    const mergeOid = execFileSync('git', ['rev-parse', 'HEAD'], {
      cwd: dir,
      encoding: 'utf8',
    }).trim();

    await createGitTag(await LocalGit.open(dir), { name: 'v1.0.0', target: mergeOid });
    const git = await LocalGit.open(dir);

    const full = await readGitGraphHistory(git, { oid: mergeOid, limit: 10 });
    assert.equal(full.nextOffset, null);
    assert.equal(full.items.length, 4);

    const mergeCommit = full.items[0];
    assert.ok(mergeCommit);
    assert.equal(mergeCommit.oid, mergeOid);
    assert.deepEqual(mergeCommit.parents, [mainOid, featureOid]);
    assert.ok(mergeCommit.refs?.some((ref) => ref.kind === 'tag' && ref.name === 'v1.0.0'));
    assert.ok(mergeCommit.refs?.some((ref) => ref.kind === 'head' && ref.name === 'main'));

    const firstParent = await readGitGraphHistory(git, {
      oid: mergeOid,
      firstParent: true,
      limit: 10,
    });
    assert.deepEqual(
      firstParent.items.map((item) => item.oid),
      [mergeOid, mainOid, baseOid],
    );

    const pickaxe = await readGitGraphHistory(git, {
      oid: mergeOid,
      pickaxe: '--needle-flag',
      limit: 10,
    });
    assert.deepEqual(
      pickaxe.items.map((item) => item.oid),
      [featureOid],
    );

    const byPath = await readGitGraphHistory(git, {
      oid: mergeOid,
      path: 'feature.txt',
      limit: 10,
    });
    assert.deepEqual(
      byPath.items.map((item) => item.oid),
      [featureOid],
    );

    await assert.rejects(() => readGitGraphHistory(git, { oid: mergeOid, pickaxe: 'bad\0nul' }));
    await assert.rejects(() =>
      readGitGraphHistory(git, { oid: mergeOid, pickaxe: 'x'.repeat(201) }),
    );

    const paged = await readGitGraphHistory(git, { oid: mergeOid, limit: 2, offset: 0 });
    assert.equal(paged.items.length, 2);
    assert.equal(paged.nextOffset, 2);
  });
});
