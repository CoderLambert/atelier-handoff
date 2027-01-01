/**
 * @file 仅在 Linux 已授权项目的固定目录句柄下排他发布原生定义。
 * @implementation 逐层固定目录并用 O_TMPFILE 匿名写入，最终授权后同步复核个人目录重叠、目录身份与真实位置、文件字节，再启动排他硬链接。
 * @updated 2027-01-02T13:00:00+08:00
 */
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { constants, fstatSync, readSync, type BigIntStats } from 'node:fs';
import { mkdir, open } from 'node:fs/promises';
import { join } from 'node:path';
import { AppError } from '#shared/errors.js';
import { closeQuietly } from '#shared/utils/async.js';
import { draftRequestSchema } from '#shared/subagents/draft.js';
import { withDirectory, type Directory } from '../file-loader.js';
import {
  checkPersonalOverlap,
  components,
  conflict,
  directoryFd,
  identity,
  verifyPinned,
  withProject,
} from './destination.js';

/** Only capture metadata. Preview must not create even an empty directory. */
export async function inspectDestination(root: string) {
  const baseline: string[] = [];
  async function inspect(dir: Directory): Promise<void> {
    const next = components[baseline.length];
    baseline.push(identity(dir.info));
    if (next) await withDirectory(dir, next, true, inspect);
  }
  await withProject(root, inspect);
  return baseline;
}

// Linux UAPI asm-generic/fcntl.h (x64/arm64). Node does not export O_TMPFILE.
// O_EXCL here would prohibit even the intended linkat(2) of this anonymous inode.
const anonymousFile = 0o20000000 | constants.O_DIRECTORY | constants.O_RDWR;

async function stage(
  dir: Directory,
  file: string,
  markdown: string,
  guard: () => void,
  revalidate: () => Promise<void>,
  committed: (info: BigIntStats) => void,
) {
  const parentFd = directoryFd(dir);
  const name = draftRequestSchema.shape.file.parse(file);
  const handle = await open(dir.access, anonymousFile, 0o600);
  try {
    const bytes = Buffer.from(markdown);
    await handle.writeFile(bytes);
    await handle.sync();
    await revalidate();
    await dir.verify();
    guard();
    // The draft is bounded to 64 KiB. Do not yield to another JS callback between
    // the last byte comparison and starting the exclusive link operation.
    const content = Buffer.alloc(bytes.length + 1);
    const info = fstatSync(handle.fd, { bigint: true });
    const bytesRead = readSync(handle.fd, content, 0, content.length, 0);
    if (
      !info.isFile() ||
      info.nlink !== 0n ||
      bytesRead !== bytes.length ||
      !content.subarray(0, bytesRead).equals(bytes)
    )
      throw conflict();
    // open(2), O_TMPFILE: linkat(..., AT_SYMLINK_FOLLOW) via /proc/self/fd.
    // Node's link(2) cannot follow the source fd. GNU ln -L follows it; -T
    // forbids targeting a directory's contents. Never force, copy or retry.
    const child = spawn(
      '/usr/bin/ln',
      ['-LT', '--', '/proc/self/fd/3', `/proc/self/fd/4/${name}`],
      {
        cwd: '/',
        env: { LC_ALL: 'C' },
        stdio: ['ignore', 'ignore', 'ignore', handle.fd, parentFd],
      },
    );
    await once(child, 'close');
    if (child.exitCode !== 0) {
      // The helper could be interrupted after linkat succeeded.
      const linked = fstatSync(handle.fd, { bigint: true });
      if (linked.nlink > 0n) committed(linked);
      throw conflict();
    }
    committed(fstatSync(handle.fd, { bigint: true }));
  } finally {
    await closeQuietly(handle);
  }
}

export async function publishDefinition(options: {
  root: string;
  baseline: readonly string[];
  file: string;
  markdown: string;
  guard: () => void;
  revalidate: () => Promise<void>;
  record?: (directories: readonly Directory[], info: BigIntStats) => void;
}) {
  const { root, baseline, file, markdown, guard } = options;
  let published = false;
  const pinned: Directory[] = [];
  function checkedGuard() {
    guard();
    checkPersonalOverlap(join(root, ...components));
    verifyPinned(pinned);
  }
  async function descend(dir: Directory, depth: number): Promise<void> {
    const expected = baseline[depth];
    const id = identity(dir.info);
    if (expected && id !== expected) throw conflict();
    pinned.push(dir);
    const next = components[depth];
    if (!next) {
      await dir.verify();
      checkedGuard();
      await stage(dir, file, markdown, checkedGuard, options.revalidate, (info) => {
        published = true;
        options.record?.(pinned, info);
      });
      return;
    }
    if (!baseline[depth + 1]) {
      await dir.verify();
      checkedGuard();
      await mkdir(join(dir.access, next), { mode: 0o700 });
    }
    await withDirectory(dir, next, false, (child) => descend(child, depth + 1));
  }
  try {
    await withProject(root, (dir) => descend(dir, 0));
    return true;
  } catch (error) {
    // Failed cleanup or path recheck after publication must not invite a second write.
    if (published) return false;
    if (error instanceof AppError) throw error;
    throw conflict();
  }
}
