/**
 * @file 管理授权项目内的文件读写、差异生成与文件名/MIME 工具。
 * @implementation 组合 path-policy 安全边界与 project-search 检索能力，提供文本安全读取、原子写入与 unified diff 生成。
 * @updated 2026-12-26T20:08:00-08:00
 */
import { randomUUID } from 'node:crypto';
import { lstat, mkdir, open, unlink } from 'node:fs/promises';
import { basename, dirname, extname, join } from 'node:path';
import { createTwoFilesPatch } from 'diff';
import { AppError, isErrnoException } from '#shared/errors.js';
import { renameWithRetry } from '#server/infra/platform/fs-safe.js';
import { atomicPublishNewFile } from '#server/infra/platform/link.js';
import {
  MAX_TEXT,
  allowedClaudeSubdirs,
  authorizeRoot,
  blockedNames,
  credentialNames,
  fingerprint,
  inside,
  isReadOnlyDependencyParts,
  isReadOnlyDependencyPath,
  isSensitiveCredentialName,
  isSensitiveProjectParts,
  readOnlyDependencyNames,
  resolveProjectPath,
  sensitiveProjectPath,
  validateControlledSearchArgs,
} from './path-policy.js';
import {
  readProjectText,
  resolveProjectReadTarget,
  type ResolvedProjectReadTarget,
} from './project-read.js';
import { findProjectFiles, listProjectFiles, searchProject } from './project-search.js';
import { closeQuietly, catchMissingFile } from '#shared/utils/async.js';

export {
  MAX_TEXT,
  allowedClaudeSubdirs,
  authorizeRoot,
  blockedNames,
  credentialNames,
  findProjectFiles,
  fingerprint,
  inside,
  isReadOnlyDependencyParts,
  isReadOnlyDependencyPath,
  isSensitiveCredentialName,
  isSensitiveProjectParts,
  listProjectFiles,
  readOnlyDependencyNames,
  readProjectText,
  resolveProjectReadTarget,
  resolveProjectPath,
  searchProject,
  sensitiveProjectPath,
  validateControlledSearchArgs,
};
export type { ResolvedProjectReadTarget };

export async function applyText(
  root: string,
  path: string,
  before: string | null,
  after: string | null,
  signal: AbortSignal,
  beforeApply?: () => void,
): Promise<string | null> {
  signal.throwIfAborted();
  const target = await resolveProjectPath(root, path, { create: before === null });
  let current: string | null;
  try {
    current = await readProjectText(root, path);
  } catch (error) {
    if (error instanceof AppError && error.code === 'FILE_UNAVAILABLE') current = null;
    else throw error;
  }
  if (current !== before)
    throw new AppError('OPERATION_CHANGED', '文件已在等待审批期间变化，请重新生成修改。', 409);
  signal.throwIfAborted();
  if (after === null) {
    beforeApply?.();
    await unlink(target);
    return null;
  }
  beforeApply?.();
  await mkdir(dirname(target), { recursive: true });
  await resolveProjectPath(root, path, { create: true });
  signal.throwIfAborted();
  beforeApply?.();
  const temporary = join(dirname(target), `.atelier-${randomUUID()}.tmp`);
  const handle = await open(temporary, 'wx', 0o600);
  try {
    if (current !== null && process.platform !== 'win32')
      await handle.chmod((await lstat(target)).mode & 0o777);
    await handle.writeFile(after, 'utf8');
    await handle.sync();
    await handle.close();
    const latest =
      current === null
        ? await lstat(target).then(
            () => 'exists',
            () => null,
          )
        : await readProjectText(root, path);
    if (latest !== before)
      throw new AppError('OPERATION_CHANGED', '文件基线已变化，没有应用修改。', 409);
    signal.throwIfAborted();
    beforeApply?.();
    if (before === null) {
      try {
        await atomicPublishNewFile(temporary, target);
      } catch (error) {
        if ((isErrnoException(error) ? error.code : undefined) === 'EEXIST')
          throw new AppError('OPERATION_CHANGED', '目标已存在，请重新审批。', 409);
        throw error;
      }
    } else await renameWithRetry(temporary, target);
    return fingerprint(after);
  } finally {
    await closeQuietly(handle);
    await unlink(temporary).catch(catchMissingFile(undefined));
  }
}
export function textDiff(path: string, before: string | null, after: string | null): string {
  const oldPath = before === null ? '/dev/null' : path;
  const newPath = after === null ? '/dev/null' : path;
  const patch = createTwoFilesPatch(
    oldPath,
    newPath,
    before ?? '',
    after ?? '',
    undefined,
    undefined,
    { context: 3, maxEditLength: 4000, timeout: 100 },
  );
  return (
    patch ??
    `--- ${oldPath}\n+++ ${newPath}\n差异规模超过预览限制。原文件 ${Buffer.byteLength(before ?? '')} 字节，操作后 ${Buffer.byteLength(after ?? '')} 字节。`
  );
}
export const textExtensions = new Set([
  '.txt',
  '.md',
  '.json',
  '.csv',
  '.js',
  '.ts',
  '.jsx',
  '.tsx',
  '.css',
  '.html',
  '.yaml',
  '.yml',
  '.log',
  '.py',
]);
export function safeName(name: string): string {
  return (
    basename(name.replaceAll('\\', '/'))
      .replace(/[\x00-\x1f]/g, '')
      .slice(0, 160) || 'file.txt'
  );
}
export function mimeFor(name: string): string {
  return extname(name) === '.md'
    ? 'text/markdown'
    : extname(name) === '.json'
      ? 'application/json'
      : 'text/plain';
}
