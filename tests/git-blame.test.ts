/**
 * @file 覆盖单行 Git Blame porcelain 解析与真实临时 Git 仓库查询回归测试。
 * @implementation 验证已提交行、未提交修改行、未跟踪文件与越界路径拦截。
 * @updated 2026-12-21T06:58:00-08:00
 */
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { promisify } from 'node:util';
import { LocalGit, parseGitBlamePorcelain, readGitLineBlame } from '#server/modules/git/index.js';

const execFileAsync = promisify(execFile);

test('parseGitBlamePorcelain parses committed and uncommitted porcelain entries', () => {
  const committed = parseGitBlamePorcelain(
    [
      'a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2 1 1 1',
      'author Alice Dev',
      'author-mail <alice@example.com>',
      'author-time 1700000000',
      'author-tz +0000',
      'summary feat: add inline blame',
      'filename src/index.ts',
      '\tconst x = 1;',
    ].join('\n'),
  );
  assert.ok(committed);
  assert.equal(committed.shortOid, 'a1b2c3d');
  assert.equal(committed.author, 'Alice Dev');
  assert.equal(committed.authorTimeMs, 1700000000 * 1000);
  assert.equal(committed.summary, 'feat: add inline blame');
  assert.equal(committed.uncommitted, false);

  const uncommitted = parseGitBlamePorcelain(
    [
      '0000000000000000000000000000000000000000 2 2 1',
      'author Not Committed Yet',
      'author-time 1700001000',
      'summary Version of src/index.ts from index',
      '\tconst y = 2;',
    ].join('\n'),
  );
  assert.ok(uncommitted);
  assert.equal(uncommitted.uncommitted, true);
  assert.equal(uncommitted.author, 'Not Committed Yet');
});

test('readGitLineBlame reads committed line, detects uncommitted edit, returns null for untracked, and rejects traversal', async () => {
  const root = await mkdtemp(join(tmpdir(), 'atelier-git-blame-'));
  try {
    await execFileAsync('git', ['init'], { cwd: root });
    await execFileAsync('git', ['config', 'user.name', 'Test Author'], { cwd: root });
    await execFileAsync('git', ['config', 'user.email', 'test@example.com'], { cwd: root });

    await writeFile(join(root, 'hello.ts'), 'export const a = 1;\n', 'utf8');
    await execFileAsync('git', ['add', 'hello.ts'], { cwd: root });
    await execFileAsync('git', ['commit', '-m', 'init commit'], { cwd: root });

    // Append uncommitted second line and add an untracked file.
    await writeFile(join(root, 'hello.ts'), 'export const a = 1;\nexport const b = 2;\n', 'utf8');
    await writeFile(join(root, 'untracked.ts'), 'export const c = 3;\n', 'utf8');

    const git = await LocalGit.open(root);
    const line1 = await readGitLineBlame(git, 'hello.ts', 1);
    assert.ok(line1);
    assert.equal(line1.uncommitted, false);
    assert.equal(line1.author, 'Test Author');
    assert.equal(line1.summary, 'init commit');

    const line2 = await readGitLineBlame(git, 'hello.ts', 2);
    assert.ok(line2);
    assert.equal(line2.uncommitted, true);

    const untracked = await readGitLineBlame(git, 'untracked.ts', 1);
    assert.equal(untracked, null);

    const outOfRange = await readGitLineBlame(git, 'hello.ts', 999);
    assert.equal(outOfRange, null);

    const outsideFile = join(tmpdir(), `atelier-blame-outside-${Date.now()}.ts`);
    await writeFile(outsideFile, 'export const secret = 1;\n', 'utf8');
    try {
      await symlink(outsideFile, join(root, 'link.ts'));
      await assert.rejects(() => readGitLineBlame(git, 'link.ts', 1));
    } finally {
      await rm(outsideFile, { force: true });
    }

    await assert.rejects(() => readGitLineBlame(git, '../escape.ts', 1));
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
