/**
 * @file 回归 Linux 项目子代理的匿名暂存和排他发布。
 * @implementation 检查个人目录别名，在最终授权时模拟目录外移、等长改写、抢占与取消，核对发布 inode 和失败清理。
 * @updated 2027-01-01T00:34:00+08:00
 */
import assert from 'node:assert/strict';
import { mkdirSync, readdirSync, renameSync, symlinkSync, writeFileSync } from 'node:fs';
import {
  mkdir,
  mkdtemp,
  open,
  readFile,
  readdir,
  readlink,
  rm,
  stat,
  type FileHandle,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';
import {
  inspectDestination,
  publishDefinition,
} from '#server/modules/subagents/creation/publication.js';

const linux = { skip: process.platform !== 'linux' };
const file = 'reviewer.md';
const markdown = '\uFEFF---\r\nname: reviewer\r\n---\r\n核对。';
const other = '.atelier-00000000-0000-4000-8000-000000000000.tmp';

async function fixture(t: TestContext) {
  const sandbox = await mkdtemp(join(tmpdir(), 'atelier-publication-'));
  t.after(() => rm(sandbox, { recursive: true, force: true }));
  const root = join(sandbox, 'project');
  const dir = join(root, '.claude', 'agents');
  const target = join(dir, file);
  await mkdir(dir, { recursive: true, mode: 0o700 });
  const baseline = await inspectDestination(root);
  let staged = false;
  const publish = (atCommit: () => void) =>
    publishDefinition({
      root,
      baseline,
      file,
      markdown,
      async revalidate() {
        staged = true;
      },
      guard() {
        if (staged) atCommit();
      },
    });
  return { root, sandbox, dir, target, publish };
}

test('moving agents outside the project at the final guard publishes nowhere', linux, async (t) => {
  const { sandbox, dir, publish } = await fixture(t);
  const moved = join(sandbox, 'moved');
  const outcome = await publish(() => {
    renameSync(dir, moved);
    symlinkSync(moved, dir);
  }).catch((error: unknown) => error);
  assert.equal(await readlink(dir), moved);
  assert.deepEqual(await readdir(moved), []);
  assert.ok(outcome instanceof Error && 'code' in outcome);
  assert.equal(outcome.code, 'SUBAGENT_CONFLICT');
});

for (const key of ['CLAUDE_CONFIG_DIR', 'ATELIER_USER_CLAUDE_AGENTS_DIR'] as const) {
  test(`${key} alias cannot overlap project agents even before they exist`, linux, async (t) => {
    const { root, sandbox, dir } = await fixture(t);
    const previous = process.env[key];
    t.after(() => {
      if (previous === undefined) delete process.env[key];
      else process.env[key] = previous;
    });
    const alias = join(sandbox, 'alias');
    symlinkSync(join(root, '.claude'), alias);
    process.env[key] = key === 'CLAUDE_CONFIG_DIR' ? alias : join(alias, 'agents');
    await assert.rejects(inspectDestination(root), { code: 'SUBAGENT_CONFLICT' });
    await rm(dir, { recursive: true });
    await assert.rejects(inspectDestination(root), { code: 'SUBAGENT_CONFLICT' });
    assert.deepEqual(await readdir(join(root, '.claude')), []);
  });
}

test(
  'a redirected personal agents child is blocked even with a separate discovery directory',
  linux,
  async (t) => {
    const { root, sandbox, dir, publish } = await fixture(t);
    const config = join(sandbox, 'config');
    await mkdir(config);
    const oldConfig = process.env.CLAUDE_CONFIG_DIR;
    const oldPersonal = process.env.ATELIER_USER_CLAUDE_AGENTS_DIR;
    t.after(() => {
      if (oldConfig === undefined) delete process.env.CLAUDE_CONFIG_DIR;
      else process.env.CLAUDE_CONFIG_DIR = oldConfig;
      if (oldPersonal === undefined) delete process.env.ATELIER_USER_CLAUDE_AGENTS_DIR;
      else process.env.ATELIER_USER_CLAUDE_AGENTS_DIR = oldPersonal;
    });
    process.env.CLAUDE_CONFIG_DIR = config;
    process.env.ATELIER_USER_CLAUDE_AGENTS_DIR = join(sandbox, 'elsewhere');
    symlinkSync(dir, join(config, 'agents'));
    await assert.rejects(inspectDestination(root), { code: 'SUBAGENT_CONFLICT' });
    await assert.rejects(
      publish(() => {}),
      { code: 'SUBAGENT_CONFLICT' },
    );
    assert.deepEqual(await readdir(dir), []);
  },
);

test('only the synced anonymous inode is published, independent of PATH', linux, async (t) => {
  const { dir, target, publish } = await fixture(t);
  const probe = await open(dir);
  const prototype = Object.getPrototypeOf(probe) as Pick<FileHandle, 'sync'>;
  await probe.close();
  const sync = prototype.sync;
  let inode: bigint | undefined;
  t.mock.method(prototype, 'sync', async function (this: FileHandle) {
    await sync.call(this);
    const staged = await this.stat({ bigint: true });
    assert.equal(staged.nlink, 0n);
    inode = staged.ino;
  });
  const original = process.env.PATH;
  t.after(() => {
    if (original === undefined) delete process.env.PATH;
    else process.env.PATH = original;
  });
  process.env.PATH = dir;
  const verified = await publish(() => {
    assert.deepEqual(readdirSync(dir), []);
    writeFileSync(join(dir, other), 'keep');
  });
  assert.equal(verified, true);
  const saved = await stat(target, { bigint: true });
  assert.equal(saved.ino, inode);
  assert.equal(saved.nlink, 1n);
  assert.equal(saved.mode & 0o777n, 0o600n);
  assert.equal(await readFile(target, 'utf8'), markdown);
  assert.equal(await readFile(join(dir, other), 'utf8'), 'keep');
});

for (const kind of ['file', 'directory', 'symlink']) {
  test(`exclusive commit preserves a competing ${kind} at the final guard`, linux, async (t) => {
    const { dir, target, publish } = await fixture(t);
    await assert.rejects(
      publish(() => {
        if (kind === 'file') writeFileSync(target, 'keep');
        if (kind === 'directory') mkdirSync(target);
        if (kind === 'symlink') symlinkSync('.', target);
      }),
      { code: 'SUBAGENT_CONFLICT' },
    );
    assert.deepEqual(await readdir(dir), [file]);
    if (kind === 'file') assert.equal(await readFile(target, 'utf8'), 'keep');
    if (kind === 'directory') assert.deepEqual(await readdir(target), []);
    if (kind === 'symlink') assert.equal(await readlink(target), '.');
  });
}

test(
  'same-length mutation at the final guard cannot publish unconfirmed bytes',
  linux,
  async (t) => {
    const { dir, publish } = await fixture(t);
    const probe = await open(dir);
    const prototype = Object.getPrototypeOf(probe) as Pick<FileHandle, 'sync'>;
    await probe.close();
    const sync = prototype.sync;
    let fd: number | undefined;
    t.mock.method(prototype, 'sync', async function (this: FileHandle) {
      await sync.call(this);
      fd = this.fd;
    });
    let mutated = false;
    await assert.rejects(
      publish(() => {
        assert.ok(fd !== undefined);
        writeFileSync(`/proc/self/fd/${fd}`, markdown.replace('reviewer', 'attacker'), {
          flag: 'r+',
        });
        mutated = true;
      }),
      { code: 'SUBAGENT_CONFLICT' },
    );
    assert.ok(mutated);
    assert.deepEqual(await readdir(dir), []);
  },
);

test('aborting at the last guard never unlinks project entries', linux, async (t) => {
  const { dir, publish } = await fixture(t);
  let beforeAbort: string[] | undefined;
  await assert.rejects(
    publish(() => {
      beforeAbort = readdirSync(dir);
      writeFileSync(join(dir, other), 'keep');
      throw new Error('abort');
    }),
    { code: 'SUBAGENT_CONFLICT' },
  );
  assert.deepEqual(beforeAbort, []);
  assert.deepEqual(await readdir(dir), [other]);
  assert.equal(await readFile(join(dir, other), 'utf8'), 'keep');
});
