/**
 * @file 提供跨平台安全文件打开、权限收敛、可执行检测与 Windows 句柄锁重试原语。
 * @implementation 屏蔽 Windows 缺失的 POSIX open flags 与 chmod 位语义，并提供 EBUSY/EPERM 重试与防符号链接读取。
 * @updated 2027-01-01T03:05:03+08:00
 */
import { atomicPublishNewFile } from './link.js';
import { accessSync, chmodSync, constants, createReadStream, openSync, statSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import {
  chmod,
  lstat,
  mkdtemp,
  open,
  realpath,
  rename,
  rm,
  rmdir,
  unlink,
  type FileHandle,
} from 'node:fs/promises';
import { dirname, extname, join } from 'node:path';
import { isErrnoException } from '#shared/errors.js';
import { catchMissingFile, closeQuietly } from '#shared/utils/async.js';

const DEFAULT_RETRY_DELAYS_MS = [30, 80, 200, 500] as const;
const WINDOWS_RETRYABLE_CODES = new Set(['EBUSY', 'EPERM', 'EACCES']);
const WINDOWS_EXECUTABLE_EXTS = new Set(['.exe', '.cmd', '.bat', '.com', '.ps1']);

export interface OpenReadOnlyOptions {
  readonly noFollow?: boolean;
  readonly nonBlock?: boolean;
  readonly platform?: NodeJS.Platform;
}

export function readOnlyOpenFlags(options?: OpenReadOnlyOptions): number {
  const platform = options?.platform ?? process.platform;
  const noFollow = options?.noFollow ?? true;
  const nonBlock = options?.nonBlock ?? true;
  let flags = constants.O_RDONLY;
  if (noFollow && typeof constants.O_NOFOLLOW === 'number') {
    flags |= constants.O_NOFOLLOW;
  }
  if (platform !== 'win32' && nonBlock && typeof constants.O_NONBLOCK === 'number') {
    flags |= constants.O_NONBLOCK;
  }
  return flags;
}

export async function openReadOnly(
  filePath: string,
  options?: OpenReadOnlyOptions,
): Promise<FileHandle> {
  const platform = options?.platform ?? process.platform;
  if (platform === 'win32' && (options?.noFollow ?? true)) {
    const info = await lstat(filePath);
    if (info.isSymbolicLink()) {
      const error: NodeJS.ErrnoException = new Error(
        `Refusing to follow symbolic link: ${filePath}`,
      );
      error.code = 'ELOOP';
      throw error;
    }
  }
  return open(filePath, readOnlyOpenFlags(options));
}

export function openReadOnlySync(filePath: string, options?: OpenReadOnlyOptions): number {
  return openSync(filePath, readOnlyOpenFlags(options));
}

export async function ensurePrivateMode(
  targetPath: string,
  mode = 0o600,
  platform: NodeJS.Platform = process.platform,
): Promise<void> {
  if (platform === 'win32') return;
  await chmod(targetPath, mode);
}

export function ensurePrivateModeSync(
  targetPath: string,
  mode = 0o600,
  platform: NodeJS.Platform = process.platform,
): void {
  if (platform === 'win32') return;
  chmodSync(targetPath, mode);
}

export function isExecutableFile(
  filePath: string,
  platform: NodeJS.Platform = process.platform,
): boolean {
  try {
    const stat = statSync(filePath);
    if (!stat.isFile()) return false;
    if (platform === 'win32') {
      const ext = extname(filePath).toLowerCase();
      return ext.length === 0 || WINDOWS_EXECUTABLE_EXTS.has(ext);
    }
    accessSync(filePath, constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

function delay(ms: number): Promise<void> {
  return new Promise<void>((resolve) => {
    setTimeout(resolve, ms);
  });
}

function isWindowsLockError(error: unknown): boolean {
  const code = isErrnoException(error) ? error.code : undefined;
  return typeof code === 'string' && WINDOWS_RETRYABLE_CODES.has(code);
}

export async function renameWithRetry(
  source: string,
  target: string,
  options?: { platform?: NodeJS.Platform; delaysMs?: readonly number[] },
): Promise<void> {
  const platform = options?.platform ?? process.platform;
  if (platform !== 'win32') {
    await rename(source, target);
    return;
  }
  const delays = options?.delaysMs ?? DEFAULT_RETRY_DELAYS_MS;
  for (let attempt = 0; ; attempt++) {
    try {
      await rename(source, target);
      return;
    } catch (error) {
      const waitMs = delays[attempt];
      if (!isWindowsLockError(error) || waitMs === undefined) throw error;
      await delay(waitMs);
    }
  }
}

export async function rmWithRetry(
  target: string,
  options?: {
    recursive?: boolean;
    force?: boolean;
    platform?: NodeJS.Platform;
    delaysMs?: readonly number[];
  },
): Promise<void> {
  const platform = options?.platform ?? process.platform;
  const rmOptions = { recursive: options?.recursive ?? false, force: options?.force ?? false };
  if (platform !== 'win32') {
    await rm(target, rmOptions);
    return;
  }
  const delays = options?.delaysMs ?? DEFAULT_RETRY_DELAYS_MS;
  for (let attempt = 0; ; attempt++) {
    try {
      await rm(target, rmOptions);
      return;
    } catch (error) {
      const waitMs = delays[attempt];
      if (!isWindowsLockError(error) || waitMs === undefined) throw error;
      await delay(waitMs);
    }
  }
}

export async function rmdirWithRetry(
  target: string,
  options?: {
    platform?: NodeJS.Platform;
    delaysMs?: readonly number[];
  },
): Promise<void> {
  const platform = options?.platform ?? process.platform;
  if (platform !== 'win32') {
    await rmdir(target);
    return;
  }
  const delays = options?.delaysMs ?? DEFAULT_RETRY_DELAYS_MS;
  for (let attempt = 0; ; attempt++) {
    try {
      await rmdir(target);
      return;
    } catch (error) {
      const waitMs = delays[attempt];
      if (!isWindowsLockError(error) || waitMs === undefined) throw error;
      await delay(waitMs);
    }
  }
}

export async function readRegularFileNoFollowWithMode(
  filePath: string,
  options: { maxBytes?: number; includeContent: boolean; platform?: NodeJS.Platform },
): Promise<Buffer | undefined> {
  const handle = await openReadOnly(filePath, {
    noFollow: true,
    nonBlock: true,
    platform: options.platform,
  });
  try {
    const stat = await handle.stat({ bigint: true });
    if (!stat.isFile()) {
      const error: NodeJS.ErrnoException = new Error(`Not a regular file: ${filePath}`);
      error.code = 'EINVAL';
      throw error;
    }
    if (options.maxBytes !== undefined && stat.size > BigInt(options.maxBytes)) {
      const error: NodeJS.ErrnoException = new Error(
        `File exceeds maxBytes (${options.maxBytes}): ${filePath}`,
      );
      error.code = 'EFBIG';
      throw error;
    }
    if (!options.includeContent) {
      return undefined;
    }
    const content = await handle.readFile();
    if (options.maxBytes !== undefined && content.byteLength > options.maxBytes) {
      const error: NodeJS.ErrnoException = new Error(
        `File exceeds maxBytes (${options.maxBytes}): ${filePath}`,
      );
      error.code = 'EFBIG';
      throw error;
    }
    return content;
  } finally {
    await closeQuietly(handle);
  }
}

export async function readRegularFileNoFollow(
  filePath: string,
  options?: { maxBytes?: number; platform?: NodeJS.Platform },
): Promise<Buffer> {
  const content = await readRegularFileNoFollowWithMode(filePath, {
    maxBytes: options?.maxBytes,
    includeContent: true,
    platform: options?.platform,
  });
  return content ?? Buffer.alloc(0);
}

export async function resolveRealPath(targetPath: string): Promise<string> {
  return realpath(targetPath);
}

export async function resolveRealPathOrOriginal(targetPath: string): Promise<string> {
  return realpath(targetPath).catch(() => targetPath);
}

export async function createTempDirectory(prefix: string): Promise<string> {
  return mkdtemp(prefix);
}

export async function statFileEntry(targetPath: string) {
  return lstat(targetPath);
}

export function openFileReadStream(targetPath: string) {
  return createReadStream(targetPath);
}

export interface AtomicWriteOptions {
  readonly createOnly?: boolean;
  readonly mode?: number;
  readonly tempPrefix?: string;
  readonly platform?: NodeJS.Platform;
}

/**
 * Atomically writes a regular file using O_CREAT | O_EXCL | O_WRONLY | O_NOFOLLOW
 * on a sibling temp file, then renames over targetPath without following symlinks.
 */
export async function atomicWriteRegularFileNoFollow(
  targetPath: string,
  payload: Buffer,
  options?: AtomicWriteOptions,
): Promise<void> {
  const mode = options?.mode ?? 0o600;
  const prefix = options?.tempPrefix ?? '.atelier-tmp';
  const platform = options?.platform ?? process.platform;
  const dir = dirname(targetPath);
  const tmpPath = join(dir, `${prefix}-${process.pid}-${randomUUID()}`);
  const flags =
    constants.O_CREAT |
    constants.O_EXCL |
    constants.O_WRONLY |
    (typeof constants.O_NOFOLLOW === 'number' ? constants.O_NOFOLLOW : 0);
  const handle = await open(tmpPath, flags, mode);
  try {
    await handle.writeFile(payload);
    await handle.close();
    if (platform !== 'win32') {
      await chmod(tmpPath, mode).catch(() => undefined);
    }
    if (options?.createOnly) {
      await atomicPublishNewFile(tmpPath, targetPath, { platform });
      await unlink(tmpPath);
    } else await renameWithRetry(tmpPath, targetPath, { platform });
  } catch (error) {
    await closeQuietly(handle);
    await unlink(tmpPath).catch(catchMissingFile(undefined));
    throw error;
  }
}
