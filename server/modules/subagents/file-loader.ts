/**
 * @file 只读发现授权项目祖先和用户 agents 目录中的原生子代理 Markdown。
 * @implementation 逐段拒绝链接并在 Linux 固定目录句柄；按来源限制遍历和读取，复核路径及文件版本后才返回原文和相对位置。
 * @updated 2026-12-31T21:23:00+08:00
 */
import { isUtf8 } from 'node:buffer';
import { constants, type BigIntStats, type Dirent } from 'node:fs';
import { lstat, open, opendir, readlink, realpath, type FileHandle } from 'node:fs/promises';
import { isAbsolute, join, parse, sep } from 'node:path';
import { openReadOnly, readOnlyOpenFlags } from '#server/infra/platform/fs-safe.js';
import { isPathInside, normalizePath, toPosixRelative } from '#server/infra/platform/path.js';
import { catchIfErrorCode, closeQuietly, hasErrorCode } from '#shared/utils/async.js';

const MAX_BYTES = 64 * 1024;
const MAX_FILES = 64;
const MAX_DEPTH = 4;
// Count ignored names and empty directories too, across all ancestors of one source.
const MAX_ENTRIES = 512;
const MAX_ANCESTORS = 64;
const MAX_ROOT_COMPONENTS = 128;

type Source = 'project_file' | 'user_file';
type Code = 'SYMLINK_REJECTED' | 'FILE_TOO_LARGE' | 'SCAN_LIMIT' | 'UNREADABLE';
type Scan = {
  files: { source: Source; location: string; distance: number; text: string }[];
  issues: { source: Source; location: string; code: Code }[];
};
type Directory = { absolute: string; access: string };
type Budget = { entries: number; files: number; stopped: boolean };

class Rejected extends Error {
  constructor(readonly code: Code = 'UNREADABLE') {
    super(code);
  }
}

function safeName(name: string): boolean {
  return name !== '' && name !== '.' && name !== '..' && !/[\\/:\p{Cc}\uFFFD]/u.test(name);
}

function checkedPath(input: string): string {
  if (!isAbsolute(input) || input.includes('\0') || input.split(/[\\/]/).includes('..')) {
    throw new Rejected();
  }
  if (process.platform === 'win32' && !/^[a-z]:[\\/]/i.test(input)) throw new Rejected();
  const path = normalizePath(input);
  if (path === parse(path).root) throw new Rejected();
  return path;
}

function sameEntry(expected: BigIntStats, actual: BigIntStats): void {
  if (actual.isSymbolicLink()) throw new Rejected('SYMLINK_REJECTED');
  if (expected.dev !== actual.dev || expected.ino !== actual.ino) throw new Rejected();
}

// Keep the descriptor open until all descendants finish. A rename must invalidate
// the entire subtree, even if the replacement points back to the original inode.
async function withDirectory(
  parent: Directory,
  name: string,
  optional: boolean,
  visit: (directory: Directory) => Promise<void>,
): Promise<void> {
  if (!safeName(name)) throw new Rejected();
  const path = join(parent.access, name);
  const absolute = join(parent.absolute, name);
  const lookup = lstat(path, { bigint: true });
  const info = await (optional ? lookup.catch(catchIfErrorCode('ENOENT', undefined)) : lookup);
  if (!info) return;
  if (info.isSymbolicLink()) throw new Rejected('SYMLINK_REJECTED');
  if (!info.isDirectory()) throw new Rejected();
  let handle: FileHandle | undefined;
  try {
    let access = absolute;
    if (process.platform === 'linux') {
      handle = await open(path, readOnlyOpenFlags() | constants.O_DIRECTORY);
      sameEntry(info, await handle.stat({ bigint: true }));
      access = `/proc/self/fd/${handle.fd}`;
    }
    const verifyPath = async () => {
      const resolved = handle ? await readlink(access) : await realpath(absolute);
      if (resolved !== absolute) throw new Rejected('SYMLINK_REJECTED');
    };
    await verifyPath();
    await visit({ access, absolute });
    sameEntry(info, await lstat(path, { bigint: true }));
    await verifyPath();
  } finally {
    await closeQuietly(handle);
  }
}

function checkFile(info: BigIntStats): void {
  if (info.isSymbolicLink()) throw new Rejected('SYMLINK_REJECTED');
  if (!info.isFile() || info.nlink !== 1n) throw new Rejected();
  if (info.size > BigInt(MAX_BYTES)) throw new Rejected('FILE_TOO_LARGE');
}

function checkVersion(expected: BigIntStats, actual: BigIntStats): void {
  checkFile(actual);
  sameEntry(expected, actual);
  if (
    expected.size !== actual.size ||
    expected.ctimeNs !== actual.ctimeNs ||
    expected.mtimeNs !== actual.mtimeNs
  ) {
    throw new Rejected();
  }
}

async function readMarkdown(directory: Directory, name: string): Promise<string> {
  const path = join(directory.access, name);
  const absolute = join(directory.absolute, name);
  const before = await lstat(path, { bigint: true });
  checkFile(before);
  const handle = await openReadOnly(path);
  try {
    const verify = async () => {
      checkVersion(before, await handle.stat({ bigint: true }));
      const resolved =
        process.platform === 'linux'
          ? await readlink(`/proc/self/fd/${handle.fd}`)
          : await realpath(path);
      if (resolved !== absolute) throw new Rejected();
      checkVersion(before, await lstat(path, { bigint: true }));
    };
    await verify();
    // A concurrent append must not turn a small stat into an unbounded readFile.
    const bytes = Buffer.alloc(Number(before.size) + 1);
    let used = 0;
    while (used < bytes.length) {
      const { bytesRead } = await handle.read(bytes, used, bytes.length - used, null);
      if (bytesRead === 0) break;
      used += bytesRead;
    }
    await verify();
    if (BigInt(used) !== before.size) throw new Rejected();
    const content = bytes.subarray(0, used);
    if (!isUtf8(content)) throw new Rejected();
    return content.toString('utf8');
  } finally {
    await closeQuietly(handle);
  }
}

async function scanSource(
  result: Scan,
  source: Source,
  rootPath: string,
  cwd?: string,
): Promise<void> {
  const budget: Budget = { entries: 0, files: 0, stopped: false };
  const issue = (location: string, code: Code) => result.issues.push({ source, location, code });

  async function isolate(location: string, work: () => Promise<void>) {
    const start = result.files.length;
    try {
      await work();
    } catch (error) {
      result.files.length = start;
      if (error instanceof Rejected) issue(location, error.code);
      else if (hasErrorCode(error, 'ELOOP')) issue(location, 'SYMLINK_REJECTED');
      else if (error instanceof Error && 'code' in error) issue(location, 'UNREADABLE');
      else throw error;
    }
  }

  async function walk(directory: Directory, location: string, distance: number, depth = 0) {
    const entries: Dirent[] = [];
    let overflow = false;
    for await (const entry of await opendir(directory.access)) {
      if (budget.entries >= MAX_ENTRIES) {
        overflow = true;
        break;
      }
      budget.entries++;
      entries.push(entry);
    }
    entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    for (const entry of entries) {
      if (budget.stopped) return;
      if (!safeName(entry.name)) {
        issue(location, 'UNREADABLE');
        continue;
      }
      const child = location === '.' ? entry.name : `${location}/${entry.name}`;
      if (entry.isSymbolicLink()) {
        issue(child, 'SYMLINK_REJECTED');
      } else if (entry.isDirectory()) {
        if (depth === MAX_DEPTH) issue(child, 'SCAN_LIMIT');
        else
          await isolate(child, () =>
            withDirectory(directory, entry.name, false, (nested) =>
              walk(nested, child, distance, depth + 1),
            ),
          );
      } else if (entry.name.endsWith('.md')) {
        if (budget.files >= MAX_FILES) {
          budget.stopped = true;
          issue(child, 'SCAN_LIMIT');
          return;
        }
        budget.files++;
        await isolate(child, async () => {
          const text = await readMarkdown(directory, entry.name);
          result.files.push({ source, location: child, distance, text });
        });
      }
    }
    if (overflow && !budget.stopped) {
      budget.stopped = true;
      issue(location, 'SCAN_LIMIT');
    }
  }

  await isolate('.', async () => {
    const root = checkedPath(rootPath);
    const volume = parse(root).root;
    const parts = root.slice(volume.length).split(sep);
    if (parts.length > MAX_ROOT_COMPONENTS) throw new Rejected('SCAN_LIMIT');
    const working = source === 'project_file' ? checkedPath(cwd ?? '') : root;
    if (!isPathInside(root, working)) throw new Rejected();
    const relative = toPosixRelative(root, working);
    const levels = relative ? relative.split('/') : [];
    if (levels.length > MAX_ANCESTORS) throw new Rejected('SCAN_LIMIT');
    if (!levels.every(safeName)) throw new Rejected();

    // Descend only along the trusted cwd, then scan on unwind so nearer files
    // consume the shared project budget first. No lookup above projectRoot.
    async function visitProject(directory: Directory, level: number): Promise<void> {
      const next = levels[level];
      if (next !== undefined) {
        await withDirectory(directory, next, false, (nested) => visitProject(nested, level + 1));
      }
      if (budget.stopped) return;
      const claude = [...levels.slice(0, level), '.claude'].join('/');
      const location = `${claude}/agents`;
      await isolate(claude, () =>
        withDirectory(directory, '.claude', true, (config) =>
          isolate(location, () =>
            withDirectory(config, 'agents', true, (agents) =>
              walk(agents, location, levels.length - level),
            ),
          ),
        ),
      );
    }

    async function descend(directory: Directory, index: number): Promise<void> {
      const next = parts[index];
      if (next !== undefined) {
        return withDirectory(directory, next, source === 'user_file', (nested) =>
          descend(nested, index + 1),
        );
      }
      if (source === 'user_file') return walk(directory, '.', 0);
      return visitProject(directory, 0);
    }
    await descend({ access: volume, absolute: volume }, 0);
  });
}

export async function scanSubagentFiles(
  projectRoot: string,
  workingDirectory: string,
  userAgentsDir: string,
): Promise<Scan> {
  const result: Scan = { files: [], issues: [] };
  await scanSource(result, 'project_file', projectRoot, workingDirectory);
  await scanSource(result, 'user_file', userAgentsDir);
  return result;
}
