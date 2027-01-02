/**
 * @file 验证 Git 工作树图片预览。
 * @implementation 用真实临时仓库比对三个版本的原始字节，覆盖容量、格式和受保护路径。
 * @updated 2027-01-01T11:02:00-08:00
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, rm, symlink, truncate, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { LocalGit } from '#server/modules/git/git-cli.js';
import { readGitFileImage } from '#server/modules/git/git-file-image.js';
import { readGitFileContent } from '#server/modules/git/git-file-content.js';

const png = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=',
  'base64',
);

async function fixture(t: TestContext) {
  const root = await mkdtemp(join(tmpdir(), 'atelier-git-image-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const git = (...args: string[]) => execFileSync('git', args, { cwd: root });
  git('init', '-b', 'main');
  git('config', 'user.name', 'Test');
  git('config', 'user.email', 'test@example.com');
  return { root, git, local: await LocalGit.open(root) };
}

test('image reads keep untracked, HEAD, index and worktree bytes distinct', async (t) => {
  const { root, git, local } = await fixture(t);
  const path = '[day].PNG';
  const file = join(root, path);
  const head = Buffer.concat([png, Buffer.alloc(630442 - png.length)]);
  await writeFile(file, head);
  const preview = await readGitFileImage(local, path, 'worktree');
  assert.equal(preview.mime, 'image/png');
  assert.deepEqual(preview.bytes, head);
  await assert.rejects(readGitFileContent(local, path, 'worktree'), { code: 'FILE_TOO_LARGE' });
  git('add', '.');
  git('commit', '-m', 'base');
  const staged = Buffer.concat([png, Buffer.from('staged')]);
  await writeFile(file, staged);
  git('add', '.');
  await writeFile(file, png);
  assert.deepEqual((await readGitFileImage(local, path, 'head')).bytes, head);
  assert.deepEqual((await readGitFileImage(local, path, 'index')).bytes, staged);
  assert.deepEqual((await readGitFileImage(local, path, 'worktree')).bytes, png);
  git('rm', '-f', '--', path);
  assert.deepEqual((await readGitFileImage(local, path, 'head')).bytes, head);
  await assert.rejects(readGitFileImage(local, path, 'index'), { code: 'FILE_UNAVAILABLE' });
});

test('image limits apply before browser decoding and before Git blob transfer', async (t) => {
  const { root, git, local } = await fixture(t);
  const file = join(root, 'large.png');
  const huge = Buffer.from(png);
  huge.writeUInt32BE(8001, 16);
  huge.writeUInt32BE(4000, 20);
  await writeFile(file, huge);
  await assert.rejects(readGitFileImage(local, 'large.png', 'worktree'), {
    code: 'GIT_IMAGE_TOO_LARGE',
    details: { unit: 'pixels', actual: 32004000, limit: 32000000 },
  });
  await truncate(file, 20 * 1024 * 1024 + 1);
  git('add', '.');
  for (const source of ['worktree', 'index'] as const) {
    await assert.rejects(readGitFileImage(local, 'large.png', source), {
      code: 'GIT_IMAGE_TOO_LARGE',
      details: { unit: 'bytes', actual: 20971521, limit: 20971520 },
    });
  }
});

test('protected paths, links, unexpected bytes and aborted requests cannot return a preview', async (t) => {
  const { root, local } = await fixture(t);
  await writeFile(join(root, 'fake.png'), '<svg onload="alert(1)"/>');
  await symlink('fake.png', join(root, 'link.png'));
  await assert.rejects(readGitFileImage(local, 'fake.png', 'worktree'), {
    code: 'GIT_IMAGE_INVALID',
  });
  await assert.rejects(readGitFileImage(local, 'link.png', 'worktree'));
  await assert.rejects(readGitFileImage(local, '.git/private.png', 'head'), {
    code: 'PATH_DENIED',
  });
  await assert.rejects(readGitFileImage(local, 'fake.png', 'worktree', AbortSignal.abort()), {
    name: 'AbortError',
  });
});
