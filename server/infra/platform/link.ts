/**
 * @file 提供跨平台符号链接降级与原子新文件发布原语。
 * @implementation POSIX 保持原生 symlink/link 语义，Windows 目录优先免提权 junction 并在 EPERM/EXDEV 时降级复制。
 * @updated 2026-12-04T19:40:00+08:00
 */
import { constants } from 'node:fs';
import { copyFile, cp, link, symlink } from 'node:fs/promises';
import { isErrnoException } from '#shared/errors.js';

export type LinkFallbackResult = 'symlink' | 'junction' | 'copy';

const FALLBACK_ERROR_CODES = new Set(['EPERM', 'EXDEV', 'ENOTSUP', 'EACCES']);

function isFallbackError(error: unknown): boolean {
  const code = isErrnoException(error) ? error.code : undefined;
  return typeof code === 'string' && FALLBACK_ERROR_CODES.has(code);
}

export async function linkOrCopy(
  source: string,
  target: string,
  kind: 'file' | 'dir',
  options?: { platform?: NodeJS.Platform },
): Promise<LinkFallbackResult> {
  const platform = options?.platform ?? process.platform;
  if (platform !== 'win32') {
    await symlink(source, target);
    return 'symlink';
  }
  if (kind === 'dir') {
    try {
      await symlink(source, target, 'junction');
      return 'junction';
    } catch (error) {
      if (!isFallbackError(error)) throw error;
      await cp(source, target, { recursive: true });
      return 'copy';
    }
  }
  try {
    await symlink(source, target, 'file');
    return 'symlink';
  } catch (error) {
    if (!isFallbackError(error)) throw error;
    await copyFile(source, target);
    return 'copy';
  }
}

export async function atomicPublishNewFile(
  temporaryPath: string,
  targetPath: string,
  options?: { platform?: NodeJS.Platform },
): Promise<void> {
  const platform = options?.platform ?? process.platform;
  try {
    await link(temporaryPath, targetPath);
  } catch (error) {
    if (platform !== 'win32' || !isFallbackError(error)) throw error;
    await copyFile(temporaryPath, targetPath, constants.COPYFILE_EXCL);
  }
}
