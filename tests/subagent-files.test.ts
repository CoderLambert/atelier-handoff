/**
 * @file 验证项目和用户子代理 Markdown 的只读发现边界。
 * @implementation 用隔离 HOME、嵌套工作目录和真实文件系统夹具覆盖扫描预算、链接拒绝与打开后的路径替换。
 * @updated 2026-12-31T21:19:00+08:00
 */
import assert from 'node:assert/strict';
import {
  appendFile,
  link,
  lstat,
  mkdir,
  mkdtemp,
  open,
  realpath,
  rename,
  rm,
  symlink,
  utimes,
  writeFile,
  type FileHandle,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test, { type TestContext } from 'node:test';
import { scanSubagentFiles } from '#server/modules/subagents/file-loader.js';

const agents = '.claude/agents';
const posix = { skip: process.platform === 'win32' };

async function fixture(t: TestContext) {
  const base = await realpath(await mkdtemp(join(tmpdir(), 'atelier-subagent-files-')));
  const home = join(base, 'home');
  const root = join(base, 'project');
  const previous = process.env.HOME;
  process.env.HOME = home;
  t.after(async () => {
    if (previous === undefined) delete process.env.HOME;
    else process.env.HOME = previous;
    await rm(base, { recursive: true, force: true });
  });
  await mkdir(root);
  await mkdir(home);
  const user = join(home, agents);
  const project = join(root, agents);
  return {
    base,
    home,
    root,
    user,
    project,
    scan: (cwd = root) => scanSubagentFiles(root, cwd, user),
  };
}

async function put(path: string, text: string | Buffer = 'raw') {
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, text);
}

test('absent agents directories are neither created nor diagnosed', async (t) => {
  const { root, home, scan } = await fixture(t);
  assert.deepEqual(await scan(), { files: [], issues: [] });
  for (const dir of [root, home])
    await assert.rejects(lstat(join(dir, '.claude')), { code: 'ENOENT' });
});

test('reads only cwd ancestors through the project root, then the supplied user agents directory', async (t) => {
  const { base, root, project, user, scan } = await fixture(t);
  const cwd = join(root, 'packages', 'app');
  const text = '\ufeff---\r\nname: [invalid\r\n---\r\n  中文  \r\n';
  await put(join(cwd, agents, 'team', 'a.md'), text);
  await put(join(cwd, agents, 'notes.txt'));
  await put(join(project, 'root.md'), 'root');
  await put(join(user, '个人', 'a.md'), 'user');
  await put(join(root, 'other', agents, 'sibling.md'));
  await put(join(base, agents, 'outside.md'));
  assert.deepEqual(await scan(cwd), {
    files: [
      { source: 'project_file', location: `packages/app/${agents}/team/a.md`, distance: 0, text },
      { source: 'project_file', location: `${agents}/root.md`, distance: 2, text: 'root' },
      { source: 'user_file', location: '个人/a.md', distance: 0, text: 'user' },
    ],
    issues: [],
  });
});

test('rejects escaped, ambiguous or invalid input paths without exposing roots or consulting HOME', async (t) => {
  const { base, root, user, project, scan } = await fixture(t);
  const sibling = join(base, 'project-other');
  await put(join(sibling, agents, 'secret.md'));
  await put(join(project, 'here.md'));
  await put(join(user, 'user.md'));
  for (const cwd of [sibling, `${root}/../project-other`, `${root}/bad\0dir`]) {
    const { files, issues } = await scan(cwd);
    assert.deepEqual(
      files.map((file) => file.location),
      ['user.md'],
    );
    assert.deepEqual(issues, [{ source: 'project_file', location: '.', code: 'UNREADABLE' }]);
  }
  for (const unsafe of ['relative', `${user}/../../..`, '']) {
    const { files, issues } = await scanSubagentFiles(root, root, unsafe);
    assert.deepEqual(
      files.map((file) => file.location),
      [`${agents}/here.md`],
    );
    assert.deepEqual(issues, [{ source: 'user_file', location: '.', code: 'UNREADABLE' }]);
  }
});

test('does not cross symlinked cwd, project or user root components', posix, async (t) => {
  const { base, root, home, user, scan } = await fixture(t);
  const outside = join(base, 'outside');
  await put(join(outside, agents, 'secret.md'));
  await symlink(outside, join(root, 'alias'));
  await symlink(join(outside, '.claude'), join(home, '.claude'));
  await symlink(outside, join(base, 'linked-root'));
  for (const result of [
    await scan(join(root, 'alias')),
    await scanSubagentFiles(join(base, 'linked-root'), join(base, 'linked-root'), user),
  ]) {
    assert.deepEqual(result.files, []);
    assert.deepEqual(
      result.issues.map(({ source, code }) => [source, code]),
      [
        ['project_file', 'SYMLINK_REJECTED'],
        ['user_file', 'SYMLINK_REJECTED'],
      ],
    );
    assert.ok(!JSON.stringify(result.issues).includes(base));
  }
});

test(
  'rejects .claude and agents symlinks even if the target stays inside the project',
  posix,
  async (t) => {
    const { root, user, scan } = await fixture(t);
    await put(join(root, 'data/agents/private.md'));
    await symlink(join(root, 'data'), join(root, '.claude'));
    await mkdir(dirname(user), { recursive: true });
    await symlink(join(root, 'data/agents'), user);
    const result = await scan();
    assert.deepEqual(result.files, []);
    assert.deepEqual(
      result.issues.map((issue) => issue.code),
      ['SYMLINK_REJECTED', 'SYMLINK_REJECTED'],
    );
  },
);

test(
  'isolates nested, dangling and hard links, unsafe filenames and non-UTF-8 content',
  posix,
  async (t) => {
    const { base, project, scan } = await fixture(t);
    const outside = join(base, 'private.md');
    await put(outside);
    await put(join(project, 'safe.md'));
    await symlink(base, join(project, 'nested'));
    await symlink(outside, join(project, 'soft.md'));
    await symlink(join(base, 'missing'), join(project, 'dangling.md'));
    await link(outside, join(project, 'hard.md'));
    await put(join(project, '..\\evil.md'));
    await put(join(project, 'invalid.md'), Buffer.from([0xff]));
    const { files, issues } = await scan();
    assert.deepEqual(
      files.map((file) => file.location),
      [`${agents}/safe.md`],
    );
    assert.equal(issues.length, 6);
    assert.equal(issues.filter((issue) => issue.code === 'SYMLINK_REJECTED').length, 3);
    assert.ok(
      issues.some((issue) => issue.location === `${agents}/hard.md` && issue.code === 'UNREADABLE'),
    );
    assert.ok(
      issues.every((issue) => !issue.location.includes('\\') && !issue.location.includes(base)),
    );
  },
);

test('reports a non-directory where agents was expected and continues with the other source', async (t) => {
  const { project, user, scan } = await fixture(t);
  await put(project);
  await put(join(user, 'ok.md'));
  const { files, issues } = await scan();
  assert.deepEqual(
    files.map((file) => file.location),
    ['ok.md'],
  );
  assert.deepEqual(issues, [{ source: 'project_file', location: agents, code: 'UNREADABLE' }]);
});

test('allows exactly 64 KiB and four subdirectories, diagnosing each overrun without truncation', async (t) => {
  const { user, scan } = await fixture(t);
  const text = 'é'.repeat(32768);
  await put(join(user, 'a/b/c/d/exact.md'), text);
  await put(join(user, 'a/b/c/d/e/deep.md'));
  await put(join(user, 'large.md'), `${text}!`);
  const { files, issues } = await scan();
  assert.deepEqual(files, [
    { source: 'user_file', location: 'a/b/c/d/exact.md', distance: 0, text },
  ]);
  assert.deepEqual(issues, [
    { source: 'user_file', location: 'a/b/c/d/e', code: 'SCAN_LIMIT' },
    { source: 'user_file', location: 'large.md', code: 'FILE_TOO_LARGE' },
  ]);
});

test('shares the 64-file project budget across ancestors, independently of the user budget', async (t) => {
  const { root, project, user, scan } = await fixture(t);
  const cwd = join(root, 'child');
  for (let i = 63; i >= 0; i--) await put(join(cwd, agents, `${String(i).padStart(2, '0')}.md`));
  await put(join(project, 'far.md'));
  await put(join(user, 'mine.md'));
  const { files, issues } = await scan(cwd);
  assert.equal(files.length, 65);
  assert.ok(files.every((file) => file.distance === 0));
  assert.equal(files[0]?.location, `child/${agents}/00.md`);
  assert.equal(files.at(-1)?.location, 'mine.md');
  assert.deepEqual(
    issues.map(({ source, code }) => [source, code]),
    [['project_file', 'SCAN_LIMIT']],
  );
});

test('bounds non-Markdown traversal and cwd depth even without any candidate files', async (t) => {
  const { user, root, scan } = await fixture(t);
  await mkdir(user, { recursive: true });
  for (let i = 0; i < 513; i++) await writeFile(join(user, `${i}.txt`), '');
  const cwd = join(root, 'x/'.repeat(100));
  await mkdir(cwd, { recursive: true });
  const { issues, files } = await scan(cwd);
  assert.deepEqual(files, []);
  assert.deepEqual(
    issues.map(({ source, code }) => [source, code]),
    [
      ['project_file', 'SCAN_LIMIT'],
      ['user_file', 'SCAN_LIMIT'],
    ],
  );
});

test('re-reads content after same-size replacement with an identical mtime', async (t) => {
  const { project, scan } = await fixture(t);
  const path = join(project, 'agent.md');
  const replacement = join(project, 'replacement');
  await put(path, 'one');
  await utimes(path, 100, 100);
  assert.equal((await scan()).files[0]?.text, 'one');
  await put(replacement, 'two');
  await utimes(replacement, 100, 100);
  await rename(replacement, path);
  assert.equal((await scan()).files[0]?.text, 'two');
});

test(
  'discards a file hard-linked after its first read, keeping unrelated files',
  posix,
  async (t) => {
    const { base, project, scan } = await fixture(t);
    const target = join(project, 'a.md');
    await put(target);
    await put(join(project, 'b.md'));
    const probe = await open(target);
    const prototype = Object.getPrototypeOf(probe) as Pick<FileHandle, 'read'>;
    await probe.close();
    const read = prototype.read;
    let linked = false;
    t.mock.method(prototype, 'read', async function (this: FileHandle, ...args: unknown[]) {
      const result: unknown = await Reflect.apply(read, this, args);
      if (!linked) {
        await link(target, join(base, 'alias'));
        linked = true;
      }
      return result;
    });
    const { files, issues } = await scan();
    assert.equal(linked, true);
    assert.deepEqual(
      files.map((file) => file.location),
      [`${agents}/b.md`],
    );
    assert.deepEqual(issues, [
      { source: 'project_file', location: `${agents}/a.md`, code: 'UNREADABLE' },
    ]);
  },
);

for (const race of ['grow', 'replace', 'swap-directory'] as const) {
  test(`rejects ${race} after opening a file but before reading it`, posix, async (t) => {
    const { base, project, scan } = await fixture(t);
    const target = join(project, 'agent.md');
    await put(target);
    const probe = await open(target);
    const prototype = Object.getPrototypeOf(probe) as Pick<FileHandle, 'stat'>;
    const { ino, dev } = await probe.stat({ bigint: true });
    await probe.close();
    const stat = prototype.stat;
    let changed = false;
    t.mock.method(prototype, 'stat', async function (this: FileHandle) {
      const info = await stat.call(this, { bigint: true });
      assert.ok(info);
      if (!changed && info.ino === ino && info.dev === dev) {
        changed = true;
        if (race === 'grow') await appendFile(target, 'x'.repeat(65536));
        if (race === 'replace') {
          await put(join(base, 'new'), 'new');
          await rename(join(base, 'new'), target);
        }
        if (race === 'swap-directory') {
          await rename(project, join(base, 'moved'));
          await symlink(join(base, 'moved'), project);
        }
      }
      return info;
    });
    const { files, issues } = await scan();
    assert.equal(changed, true);
    assert.deepEqual(files, []);
    assert.ok(issues.some((issue) => issue.source === 'project_file'));
  });
}
