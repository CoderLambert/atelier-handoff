/**
 * @file 宿主插件文件系统适配器的系统文件管理器定位与目录安全校验辅助函数。
 * @implementation 封装跨平台系统文件管理器打开命令构造与子进程启动、应用数据目录边界双向守卫（assertNotInDataDir / assertTargetDoesNotContainDataDir）以及递归删除前子树安全预扫描。
 * @updated 2026-12-26T02:15:00-06:00
 */
import { spawn } from 'node:child_process';
import { lstat, readdir } from 'node:fs/promises';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { AppError } from '#shared/errors.js';
import { isSensitiveProjectParts } from '#server/infra/attachments/files.js';
import { canonicalPathAsync, isPathInside } from '#server/infra/platform/path.js';

export const MAX_PLUGIN_FS_READ_BYTES = 2 * 1024 * 1024;
export const MAX_PLUGIN_FS_RM_ENTRIES = 10_000;
export const MAX_PLUGIN_FS_RM_DEPTH = 64;
export const MAX_PLUGIN_WATCHERS_PER_PLUGIN = 16;

export interface FileManagerRevealCommand {
  readonly command: string;
  readonly args: readonly string[];
}

export function buildFileManagerRevealCommand(
  platform: NodeJS.Platform,
  targetPath: string,
  isDirectory: boolean,
): FileManagerRevealCommand {
  if (platform === 'darwin') {
    return isDirectory
      ? { command: 'open', args: [targetPath] }
      : { command: 'open', args: ['-R', targetPath] };
  }
  if (platform === 'win32') {
    return isDirectory
      ? { command: 'explorer.exe', args: [targetPath] }
      : { command: 'explorer.exe', args: [`/select,${targetPath}`] };
  }
  return {
    command: 'xdg-open',
    args: [isDirectory ? targetPath : dirname(targetPath)],
  };
}

export function launchFileManagerReveal(targetPath: string, isDirectory: boolean): Promise<void> {
  const spec = buildFileManagerRevealCommand(process.platform, targetPath, isDirectory);
  return new Promise<void>((resolveLaunch, rejectLaunch) => {
    let child;
    try {
      child = spawn(spec.command, [...spec.args], {
        detached: true,
        stdio: 'ignore',
        shell: false,
      });
    } catch (err) {
      rejectLaunch(
        new AppError(
          'FILE_UNAVAILABLE',
          err instanceof Error ? err.message : '无法打开系统文件管理器。',
          500,
        ),
      );
      return;
    }
    child.once('error', (err) => {
      rejectLaunch(
        new AppError(
          'FILE_UNAVAILABLE',
          err instanceof Error ? err.message : '无法打开系统文件管理器。',
          500,
        ),
      );
    });
    child.once('spawn', () => {
      child.unref();
      resolveLaunch();
    });
  });
}

export function createDataDirGuards(dataDir: string): {
  assertNotInDataDir(targetPath: string): Promise<void>;
  assertTargetDoesNotContainDataDir(targetPath: string): Promise<void>;
} {
  const resolvedDataDir = resolve(dataDir);

  async function assertNotInDataDir(targetPath: string): Promise<void> {
    const [canonicalDataDir, canonicalTarget] = await Promise.all([
      canonicalPathAsync(dataDir),
      canonicalPathAsync(targetPath),
    ]);
    if (
      isPathInside(resolvedDataDir, targetPath) ||
      isPathInside(canonicalDataDir, targetPath) ||
      isPathInside(resolvedDataDir, canonicalTarget) ||
      isPathInside(canonicalDataDir, canonicalTarget)
    ) {
      throw new AppError('PATH_DENIED', '禁止插件写入应用内部数据目录。', 403);
    }
  }

  async function assertTargetDoesNotContainDataDir(targetPath: string): Promise<void> {
    const [canonicalDataDir, canonicalTarget] = await Promise.all([
      canonicalPathAsync(dataDir),
      canonicalPathAsync(targetPath),
    ]);
    if (
      isPathInside(targetPath, resolvedDataDir) ||
      isPathInside(targetPath, canonicalDataDir) ||
      isPathInside(canonicalTarget, resolvedDataDir) ||
      isPathInside(canonicalTarget, canonicalDataDir)
    ) {
      throw new AppError('PATH_DENIED', '目标目录包含应用内部数据目录，已拒绝删除。', 403);
    }
  }

  return { assertNotInDataDir, assertTargetDoesNotContainDataDir };
}

export async function assertSafeRecursiveDeleteTree(
  root: string,
  targetDir: string,
): Promise<void> {
  const stack: Array<{ dir: string; depth: number }> = [{ dir: targetDir, depth: 0 }];
  let visited = 0;
  while (stack.length > 0) {
    const current = stack.pop();
    if (!current) continue;
    if (current.depth > MAX_PLUGIN_FS_RM_DEPTH) {
      throw new AppError('INVALID_INPUT', '待删除目录层级过深，超过安全递归上限。', 400);
    }
    const entries = await readdir(current.dir, { withFileTypes: true });
    for (const entry of entries) {
      visited += 1;
      if (visited > MAX_PLUGIN_FS_RM_ENTRIES) {
        throw new AppError('INVALID_INPUT', '待删除目录包含过多条目，超过单次递归删除上限。', 400);
      }
      const childPath = join(current.dir, entry.name);
      if (!isPathInside(root, childPath)) {
        throw new AppError('PATH_DENIED', '待删除子树路径超出授权项目范围。', 403);
      }
      const info = await lstat(childPath);
      if (info.isSymbolicLink()) {
        throw new AppError('PATH_DENIED', '禁止递归删除包含符号链接的目录。', 403);
      }
      if (info.isFile() && info.nlink !== 1) {
        throw new AppError('PATH_DENIED', '禁止删除包含多硬链接文件的目录。', 403);
      }
      if (!info.isFile() && !info.isDirectory()) {
        throw new AppError('PATH_DENIED', '禁止删除包含特殊文件的目录。', 403);
      }
      const childRel = relative(root, childPath);
      const childParts = childRel.split(sep).filter(Boolean);
      if (isSensitiveProjectParts(childParts, { directory: info.isDirectory() })) {
        throw new AppError(
          'PATH_DENIED',
          '目录内包含凭据、内部数据或受保护子目录，已拒绝删除。',
          403,
        );
      }
      if (info.isDirectory()) {
        stack.push({ dir: childPath, depth: current.depth + 1 });
      }
    }
  }
}
