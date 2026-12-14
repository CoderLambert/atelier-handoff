/**
 * @file 提供跨平台路径规范化、大小写安全比对与包含关系判断原语。
 * @implementation 统一处理 Windows 盘符大小写、反斜杠与 UNC 前缀，以及 macOS APFS 大小写不敏感与 `/private/tmp` 真实路径映射。
 * @updated 2026-12-05T15:55:00+08:00
 */
import { realpathSync } from 'node:fs';
import { realpath } from 'node:fs/promises';
import { posix, win32 } from 'node:path';

function stripWindowsExtendedPrefix(value: string): string {
  if (value.startsWith('\\\\?\\UNC\\') || value.startsWith('\\\\?\\unc\\')) {
    return `\\\\${value.slice(8)}`;
  }
  if (value.startsWith('\\\\?\\')) {
    return value.slice(4);
  }
  return value;
}

function normalizeWindowsDrive(value: string): string {
  if (/^[a-z]:/.test(value)) {
    return `${value.charAt(0).toUpperCase()}${value.slice(1)}`;
  }
  return value;
}

function trimTrailingSeparator(value: string, sep: '/' | '\\'): string {
  if (sep === '/') {
    return value.length > 1 ? value.replace(/\/+$/, '') || '/' : value;
  }
  // Keep Windows drive root like C:\ or UNC share root intact.
  if (/^[A-Za-z]:\\$/.test(value)) return value;
  return value.replace(/\\+$/, '');
}

export function normalizePath(input: string, platform: NodeJS.Platform = process.platform): string {
  if (platform === 'win32') {
    const cleaned = stripWindowsExtendedPrefix(input).replace(/\//g, '\\');
    const resolved = win32.resolve(cleaned);
    return trimTrailingSeparator(normalizeWindowsDrive(resolved), '\\');
  }
  const resolved = posix.resolve(input);
  return trimTrailingSeparator(resolved, '/');
}

export function canonicalPath(input: string, platform: NodeJS.Platform = process.platform): string {
  const normalized = normalizePath(input, platform);
  if (platform !== process.platform) return normalized;
  try {
    return normalizePath(realpathSync.native(normalized), platform);
  } catch {
    return normalized;
  }
}

export async function canonicalPathAsync(
  input: string,
  platform: NodeJS.Platform = process.platform,
): Promise<string> {
  const normalized = normalizePath(input, platform);
  if (platform !== process.platform) return normalized;
  try {
    return normalizePath(await realpath(normalized), platform);
  } catch {
    return normalized;
  }
}

function comparisonKey(value: string, platform: NodeJS.Platform): string {
  const normalized = normalizePath(value, platform);
  return platform === 'linux' ? normalized : normalized.toLowerCase();
}

export function pathsEqual(
  left: string,
  right: string,
  platform: NodeJS.Platform = process.platform,
): boolean {
  return comparisonKey(left, platform) === comparisonKey(right, platform);
}

export function isPathInside(
  parent: string,
  child: string,
  platform: NodeJS.Platform = process.platform,
): boolean {
  const parentKey = comparisonKey(parent, platform);
  const childKey = comparisonKey(child, platform);
  if (parentKey === childKey) return true;
  const sep = platform === 'win32' ? '\\' : '/';
  const prefix = parentKey.endsWith(sep) ? parentKey : `${parentKey}${sep}`;
  return childKey.startsWith(prefix);
}

export function toPosixRelative(
  parent: string,
  child: string,
  platform: NodeJS.Platform = process.platform,
): string {
  const normalizedParent = normalizePath(parent, platform);
  const normalizedChild = normalizePath(child, platform);
  if (platform === 'win32') {
    return win32.relative(normalizedParent, normalizedChild).replace(/\\/g, '/');
  }
  return posix.relative(normalizedParent, normalizedChild);
}

/**
 * Git 可访问的空设备路径。Windows 上 os.devNull 是 `\\.\nul`，Git 无法将其作为
 * 配置文件或钩子路径访问（fatal: unable to access '\\.\nul'），必须用设备名 `NUL`。
 */
export const gitNullDevice = process.platform === 'win32' ? 'NUL' : '/dev/null';
