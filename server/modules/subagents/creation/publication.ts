/**
 * @file 仅在 Linux 已授权项目的固定目录句柄下排他发布原生定义。
 * @implementation 逐层固定目录并用 O_TMPFILE 匿名写入，最终授权后同步复核个人目录重叠、目录身份与真实位置、文件字节，再启动排他硬链接。
 * @updated 2027-01-01T00:34:00+08:00
 */
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import {
  constants,
  fstatSync,
  lstatSync,
  readlinkSync,
  readSync,
  realpathSync,
  type BigIntStats,
} from 'node:fs';
import { mkdir, open } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import { homedir } from 'node:os';
import { authorizeRoot, isSensitiveCredentialName } from '#server/infra/attachments/path-policy.js';
import { isPathInside } from '#server/infra/platform/path.js';
import { AppError } from '#shared/errors.js';
import { closeQuietly, hasErrorCode } from '#shared/utils/async.js';
import { draftRequestSchema } from '#shared/subagents/draft.js';
import { withDirectory, withRootDirectory, type Directory } from '../file-loader.js';

const conflict = () => new AppError('SUBAGENT_CONFLICT', '项目目录或目标已变化，请重新预览。', 409);
const components = ['.claude', 'agents'];

function checkOwner(info: BigIntStats) {
  if (info.uid !== BigInt(process.geteuid?.() ?? -1) || (info.mode & 0o022n) !== 0n)
    throw conflict();
}
function identity(info: BigIntStats) {
  checkOwner(info);
  return `${info.dev}:${info.ino}:${info.birthtimeNs}`;
}

// Resolve the existing prefix, not just the full path: agents may not exist yet.
// A dangling symlink is not a missing component we can safely append verbatim.
function prospectivePath(path: string) {
  const missing: string[] = [];
  let current = path;
  for (;;) {
    try {
      return join(realpathSync.native(current), ...missing.reverse());
    } catch (error) {
      if (!hasErrorCode(error, 'ENOENT') || lstatSync(current, { throwIfNoEntry: false }))
        throw conflict();
      const parent = dirname(current);
      if (parent === current) throw conflict();
      missing.push(basename(current));
      current = parent;
    }
  }
}

function checkPersonalOverlap(target: string) {
  const overlaps = (path: string) => isPathInside(path, target) || isPathInside(target, path);
  const config = process.env.CLAUDE_CONFIG_DIR || join(homedir(), '.claude');
  // The agents child can itself be a symlink, independently of the discovery override.
  for (const path of [config, join(config, 'agents'), process.env.ATELIER_USER_CLAUDE_AGENTS_DIR]) {
    if (path && (overlaps(path) || overlaps(prospectivePath(path)))) throw conflict();
  }
}

async function withProject(root: string, visit: (dir: Directory) => Promise<void>) {
  if (
    process.platform !== 'linux' ||
    (process.arch !== 'x64' && process.arch !== 'arm64') ||
    root.split('/').some(isSensitiveCredentialName) ||
    isPathInside(root, homedir()) ||
    (await authorizeRoot(root)) !== root
  )
    throw conflict();
  checkPersonalOverlap(join(root, ...components));
  await withRootDirectory(root, false, visit);
}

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

function directoryFd(dir: Directory) {
  const match = /^\/proc\/self\/fd\/(\d+)$/.exec(dir.access);
  if (!match) throw conflict();
  return Number(match[1]); // withDirectory keeps this descriptor open throughout stage.
}

// An open fd pins an inode, not its location. Check each pinned directory after
// the last callback, without yielding before mkdir or starting ln. This is not
// atomic with linkat against another process that can rename the directory.
function verifyPinned(directories: readonly Directory[]) {
  for (const dir of directories) {
    const expected = identity(dir.info);
    if (
      identity(fstatSync(directoryFd(dir), { bigint: true })) !== expected ||
      identity(lstatSync(dir.absolute, { bigint: true })) !== expected ||
      readlinkSync(dir.access) !== dir.absolute
    )
      throw conflict();
  }
}

async function stage(
  dir: Directory,
  file: string,
  markdown: string,
  guard: () => void,
  revalidate: () => Promise<void>,
  committed: () => void,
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
      if ((await handle.stat()).nlink > 0) committed();
      throw conflict();
    }
    committed();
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
      await stage(dir, file, markdown, checkedGuard, options.revalidate, () => {
        published = true;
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
