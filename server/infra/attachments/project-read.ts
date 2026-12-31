/**
 * @file 提供授权项目内单个文本文件的目标解析与安全只读读取能力。
 * @implementation 共享项目路径、普通文件、链接和容量校验，文本读取在有界字节读取后检查编码。
 * @updated 2026-12-31T22:35:00+08:00
 */
import { realpath } from 'node:fs/promises';
import { relative, resolve, sep } from 'node:path';
import { AppError } from '#shared/errors.js';
import { openReadOnly } from '#server/infra/platform/fs-safe.js';
import {
  MAX_TEXT,
  inside,
  isReadOnlyDependencyPath,
  isSensitiveCredentialName,
  readOnlyDependencyNames,
  resolveProjectPath,
} from './path-policy.js';

export interface ResolvedProjectReadTarget {
  readonly logicalPath: string;
  readonly openPath: string;
  readonly normalizedRelative: string;
  readonly isReadOnlyDep: boolean;
}

export async function resolveProjectReadTarget(
  root: string,
  input: string,
  options: { anyType?: boolean; allowReadOnlyDependencies?: boolean } = {},
): Promise<ResolvedProjectReadTarget> {
  const logicalPath = await resolveProjectPath(root, input, {
    anyType: options.anyType,
    allowReadOnlyDependencies: options.allowReadOnlyDependencies,
  });
  const normalizedRelative = relative(root, logicalPath).replace(/\\/gu, '/');
  const isReadOnlyDep =
    Boolean(options.allowReadOnlyDependencies) && isReadOnlyDependencyPath(normalizedRelative);
  if (!isReadOnlyDep) {
    return { logicalPath, openPath: logicalPath, normalizedRelative, isReadOnlyDep: false };
  }
  const openPath = await realpath(logicalPath).catch(() => {
    throw new AppError('FILE_UNAVAILABLE', '文件不存在或不可访问。', 404);
  });
  const parts = relative(root, logicalPath).split(sep).filter(Boolean);
  const depIndex = parts.findIndex((segment) => readOnlyDependencyNames.has(segment));
  const depRootLogical = resolve(root, ...parts.slice(0, depIndex + 1));
  const realDepRoot = await realpath(depRootLogical).catch(() => {
    throw new AppError('FILE_UNAVAILABLE', '文件不存在或不可访问。', 404);
  });
  if (!inside(root, openPath) && !inside(realDepRoot, openPath)) {
    throw new AppError('PATH_DENIED', '依赖符号链接超出允许的依赖目录范围。', 403);
  }
  const relToBase = inside(root, openPath)
    ? relative(root, openPath)
    : relative(realDepRoot, openPath);
  if (relToBase.split(/[\\/]/u).filter(Boolean).some(isSensitiveCredentialName)) {
    throw new AppError('PATH_DENIED', '凭据或内部数据目录不向读取开放。', 403);
  }
  return { logicalPath, openPath, normalizedRelative, isReadOnlyDep: true };
}

export async function readProjectBytes(
  root: string,
  input: string,
  limit = MAX_TEXT,
  options: { allowReadOnlyDependencies?: boolean; signal?: AbortSignal } = {},
): Promise<Buffer> {
  options.signal?.throwIfAborted();
  const { openPath, isReadOnlyDep } = await resolveProjectReadTarget(root, input, {
    allowReadOnlyDependencies: options.allowReadOnlyDependencies,
  });
  const handle = await openReadOnly(openPath, { noFollow: true, nonBlock: false });
  try {
    const stat = await handle.stat();
    if (stat.size > limit)
      throw new AppError(
        'FILE_TOO_LARGE',
        `文件大小为 ${stat.size} 字节，超过 ${Math.round(limit / 1024)} KiB 文本限制。`,
        413,
        false,
        { actual: stat.size, limit },
      );
    if (!stat.isFile() || (!isReadOnlyDep && stat.nlink !== 1))
      throw new AppError('PATH_DENIED', '文件状态已改变。', 409);
    const data = await handle.readFile({ signal: options.signal });
    if (data.length > limit)
      throw new AppError(
        'FILE_TOO_LARGE',
        `文件大小为 ${data.length} 字节，超过 ${Math.round(limit / 1024)} KiB 文本限制。`,
        413,
        false,
        { actual: data.length, limit },
      );
    return data;
  } finally {
    await handle.close();
  }
}

export async function readProjectText(
  root: string,
  input: string,
  limit = MAX_TEXT,
  options: { allowReadOnlyDependencies?: boolean } = {},
): Promise<string> {
  const data = await readProjectBytes(root, input, limit, options);
  if (data.includes(0))
    throw new AppError(
      'BINARY_FILE',
      `二进制文件，大小 ${data.length} 字节。当前工具仅处理 UTF-8 文本。`,
    );
  try {
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(data);
  } catch {
    throw new AppError(
      'UNSUPPORTED_ENCODING',
      `文件大小 ${data.length} 字节，编码并非有效 UTF-8。`,
    );
  }
}
