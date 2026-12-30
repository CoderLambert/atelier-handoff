/**
 * @file 验证 Git 冲突安全写回服务的原子写入、SHA-256 并发校验与路径安全防线。
 * @implementation 在真实临时 Git 仓库中覆盖写回并暂存、仅写回不暂存、过期 SHA-256 返回 409 GIT_CONFLICT_STALE、UTF-8 字节上限、未解决冲突标记拒绝暂存、NUL 字节与符号链接/路径穿越拒绝。
 * @updated 2026-12-29T21:50:00-06:00
 */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, it } from 'node:test';
import { AppError } from '#shared/errors.js';
import { LocalGit } from './git-cli.js';
import { writeGitConflictResolution } from './git-conflict-write.js';

const sha256 = (value: string | Buffer) => createHash('sha256').update(value).digest('hex');

const tempDirs: string[] = [];

async function createTempRepo(): Promise<{ dir: string; git: LocalGit }> {
  const dir = await mkdtemp(join(tmpdir(), 'atelier-git-conflict-write-'));
  tempDirs.push(dir);
  execFileSync('git', ['init', '-b', 'main'], { cwd: dir });
  execFileSync('git', ['config', 'user.email', 'test@atelier.local'], { cwd: dir });
  execFileSync('git', ['config', 'user.name', 'Atelier Test'], { cwd: dir });
  await writeFile(join(dir, 'conflict.txt'), '<<<<<<< HEAD\nours\n=======\ntheirs\n>>>>>>> feat\n');
  execFileSync('git', ['add', 'conflict.txt'], { cwd: dir });
  execFileSync('git', ['commit', '-m', 'initial'], { cwd: dir });
  const git = await LocalGit.open(dir);
  return { dir, git };
}

afterEach(async () => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) await rm(dir, { recursive: true, force: true });
  }
});

describe('writeGitConflictResolution', () => {
  it('writes resolved content atomically and stages when stageAfterWrite is true', async () => {
    const { dir, git } = await createTempRepo();
    const filePath = join(dir, 'conflict.txt');
    const before = await readFile(filePath, 'utf8');
    const resolved = 'ours\ntheirs\n';

    const receipt = await writeGitConflictResolution(git, {
      path: 'conflict.txt',
      content: resolved,
      expectedSha256: sha256(before),
      stageAfterWrite: true,
    });

    assert.deepEqual(receipt, {
      updated: true,
      staged: true,
      sha256: sha256(resolved),
    });
    assert.equal(await readFile(filePath, 'utf8'), resolved);
    const cachedDiff = await git.text(['diff', '--cached', '--name-only']);
    assert.equal(cachedDiff.trim(), 'conflict.txt');
  });

  it('writes resolved content without staging when stageAfterWrite is false', async () => {
    const { dir, git } = await createTempRepo();
    const filePath = join(dir, 'conflict.txt');
    const before = await readFile(filePath, 'utf8');
    const resolved = 'ours\n';

    const receipt = await writeGitConflictResolution(git, {
      path: 'conflict.txt',
      content: resolved,
      expectedSha256: sha256(before),
      stageAfterWrite: false,
    });

    assert.deepEqual(receipt, {
      updated: true,
      staged: false,
      sha256: sha256(resolved),
    });
    assert.equal(await readFile(filePath, 'utf8'), resolved);
    const cachedDiff = await git.text(['diff', '--cached', '--name-only']);
    assert.equal(cachedDiff.trim(), '');
  });

  it('rejects stale expectedSha256 with 409 GIT_CONFLICT_STALE', async () => {
    const { dir, git } = await createTempRepo();
    const filePath = join(dir, 'conflict.txt');
    const before = await readFile(filePath, 'utf8');

    await assert.rejects(
      () =>
        writeGitConflictResolution(git, {
          path: 'conflict.txt',
          content: 'resolved\n',
          expectedSha256: sha256('outdated content'),
          stageAfterWrite: true,
        }),
      (error: unknown) => {
        assert.ok(error instanceof AppError);
        assert.equal(error.code, 'GIT_CONFLICT_STALE');
        assert.equal(error.status, 409);
        return true;
      },
    );
    assert.equal(await readFile(filePath, 'utf8'), before);
  });

  it('rejects NUL bytes in content', async () => {
    const { dir, git } = await createTempRepo();
    const before = await readFile(join(dir, 'conflict.txt'), 'utf8');

    await assert.rejects(() =>
      writeGitConflictResolution(git, {
        path: 'conflict.txt',
        content: 'bad\0content',
        expectedSha256: sha256(before),
      }),
    );
  });

  it('rejects path traversal and symlinks escaping worktree', async () => {
    const { dir, git } = await createTempRepo();
    const outsideDir = await mkdtemp(join(tmpdir(), 'atelier-git-outside-'));
    tempDirs.push(outsideDir);
    const outsideFile = join(outsideDir, 'secret.txt');
    await writeFile(outsideFile, 'outside-secret\n');
    const linkPath = join(dir, 'escape-link.txt');
    await symlink(outsideFile, linkPath);

    await assert.rejects(() =>
      writeGitConflictResolution(git, {
        path: '../escape.txt',
        content: 'pwned',
        expectedSha256: sha256('outside-secret\n'),
      }),
    );

    await assert.rejects(
      () =>
        writeGitConflictResolution(git, {
          path: 'escape-link.txt',
          content: 'pwned',
          expectedSha256: sha256('outside-secret\n'),
        }),
      (error: unknown) => {
        assert.ok(error instanceof AppError);
        assert.ok(error.status >= 400 && error.status < 500);
        return true;
      },
    );
    assert.equal(await readFile(outsideFile, 'utf8'), 'outside-secret\n');
  });

  it('rejects multi-byte UTF-8 content exceeding 5 MB bytes even when under 5M UTF-16 chars', async () => {
    const { dir, git } = await createTempRepo();
    const filePath = join(dir, 'conflict.txt');
    const before = await readFile(filePath, 'utf8');
    // Each '中' is 1 UTF-16 code unit and 3 UTF-8 bytes: 1,700,000 chars = 5,100,000 bytes.
    const oversized = '中'.repeat(1_700_000);
    assert.ok(oversized.length < 5_000_000);
    assert.ok(Buffer.byteLength(oversized, 'utf8') > 5_000_000);

    await assert.rejects(
      () =>
        writeGitConflictResolution(git, {
          path: 'conflict.txt',
          content: oversized,
          expectedSha256: sha256(before),
          stageAfterWrite: false,
        }),
      (error: unknown) => {
        assert.ok(error instanceof AppError);
        assert.equal(error.code, 'GIT_FILE_TOO_LARGE');
        assert.equal(error.status, 413);
        return true;
      },
    );
    assert.equal(await readFile(filePath, 'utf8'), before);
  });

  it('rejects stageAfterWrite when conflict markers remain without modifying or staging file', async () => {
    const { dir, git } = await createTempRepo();
    const filePath = join(dir, 'conflict.txt');
    const before = await readFile(filePath, 'utf8');
    const stillConflicted = 'header\n<<<<<<< HEAD\nours\n=======\ntheirs\n>>>>>>> feat\nfooter\n';

    await assert.rejects(
      () =>
        writeGitConflictResolution(git, {
          path: 'conflict.txt',
          content: stillConflicted,
          expectedSha256: sha256(before),
          stageAfterWrite: true,
        }),
      (error: unknown) => {
        assert.ok(error instanceof AppError);
        assert.equal(error.code, 'GIT_CONFLICT_MARKERS_REMAIN');
        assert.equal(error.status, 409);
        return true;
      },
    );
    assert.equal(await readFile(filePath, 'utf8'), before);
    const cachedDiff = await git.text(['diff', '--cached', '--name-only']);
    assert.equal(cachedDiff.trim(), '');
  });
});
