/**
 * @file 快捷命令与脚本库的磁盘安全读写、目录签名与路径规范化辅助模块。
 * @implementation 实施正则/符号链接/常规文件安全门禁（O_NOFOLLOW），供 QuickCommandsStore 及执行器复用。
 * @updated 2026-12-26T07:48:00-06:00
 */
import { randomUUID } from 'node:crypto';
import { closeSync, existsSync, fstatSync, lstatSync, readdirSync, readSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { AppError } from '#shared/errors.js';
import {
  QUICK_COMMAND_MAX_SCRIPT_BYTES,
  sanitizeScriptRelativePath,
  type QuickCommandMode,
  type QuickCommandParam,
  type ScriptInterpreter,
  type TerminalQuickCommandWithBody,
} from '#shared/terminal/quick-commands.js';
import { openReadOnlySync, readRegularFileNoFollow } from '#server/infra/platform/fs-safe.js';
import { canonicalPath, isPathInside } from '#server/infra/platform/path.js';

export const MANIFEST_FILENAME = 'manifest.json';

export interface CachedDir {
  signature: string;
  commands: TerminalQuickCommandWithBody[];
}

export interface QuickCommandsStoreOptions {
  readonly globalDir?: string;
}

export interface UpsertQuickCommandInput {
  readonly scope: 'project' | 'global';
  readonly projectRoot?: string | null;
  readonly id?: string;
  readonly label: string;
  readonly description?: string;
  readonly kind?: 'command' | 'script';
  readonly command?: string;
  readonly scriptPath?: string;
  readonly scriptBody?: string;
  readonly interpreter?: ScriptInterpreter;
  readonly cwd?: string;
  readonly params?: readonly QuickCommandParam[];
  readonly defaultMode?: QuickCommandMode;
  readonly aiCallable?: boolean;
  readonly confirmBeforeRun?: boolean;
  readonly hidden?: boolean;
}

export interface LegacyImportItem {
  readonly id: string;
  readonly label: string;
  readonly command: string;
  readonly scope?: 'global' | 'custom';
  readonly defaultMode?: QuickCommandMode;
}

export function defaultGlobalCommandsDir(): string {
  return join(homedir(), '.atelier', 'commands');
}

export function projectCommandsDirFor(projectRoot: string): string {
  return join(projectRoot, '.atelier', 'commands');
}

export function buildDirectorySignature(dirPath: string): string {
  if (!existsSync(dirPath)) return 'missing';
  const parts: string[] = [];
  const manifestPath = join(dirPath, MANIFEST_FILENAME);
  try {
    const st = lstatSync(manifestPath);
    parts.push(`m:${st.mtimeMs}:${st.size}`);
  } catch {
    parts.push('m:none');
  }
  const scriptsDir = join(dirPath, 'scripts');
  try {
    const dirSt = lstatSync(scriptsDir);
    parts.push(
      `sd:${dirSt.mtimeMs}:${dirSt.isSymbolicLink() ? 'L' : dirSt.isDirectory() ? 'D' : 'O'}`,
    );
    if (!dirSt.isSymbolicLink() && dirSt.isDirectory()) {
      const entries = readdirSync(scriptsDir).sort();
      for (const entry of entries) {
        try {
          const st = lstatSync(join(scriptsDir, entry));
          parts.push(`s:${entry}:${st.mtimeMs}:${st.size}:${st.isSymbolicLink() ? 'L' : 'F'}`);
        } catch {
          parts.push(`s:${entry}:err`);
        }
      }
    }
  } catch {
    /* scripts dir may not exist yet */
  }
  return parts.join('|');
}

const MAX_MANIFEST_BYTES = 256 * 1024;

export function readRegularManifestSync(manifestPath: string): string | null {
  let fd: number | undefined;
  try {
    if (process.platform === 'win32') {
      const lst = lstatSync(manifestPath);
      if (lst.isSymbolicLink() || !lst.isFile()) return null;
    }
    fd = openReadOnlySync(manifestPath, { noFollow: true, nonBlock: true });
    const st = fstatSync(fd);
    if (!st.isFile() || st.size > MAX_MANIFEST_BYTES) return null;
    const chunks: Buffer[] = [];
    const buf = Buffer.allocUnsafe(8192);
    let total = 0;
    for (;;) {
      const bytesRead = readSync(fd, buf, 0, buf.length, null);
      if (bytesRead <= 0) break;
      total += bytesRead;
      if (total > MAX_MANIFEST_BYTES) return null;
      chunks.push(Buffer.from(buf.subarray(0, bytesRead)));
    }
    return Buffer.concat(chunks, total).toString('utf8');
  } catch {
    return null;
  } finally {
    if (fd !== undefined) {
      try {
        closeSync(fd);
      } catch {
        /* ignore close errors */
      }
    }
  }
}

export function assertSafeRegularScriptPath(baseDir: string, relativeScriptPath: string): string {
  const safeRel = sanitizeScriptRelativePath(relativeScriptPath);
  const absPath = join(baseDir, safeRel);
  const canonicalBase = canonicalPath(baseDir);
  if (!existsSync(absPath)) {
    throw new AppError('QUICK_COMMAND_SCRIPT_NOT_FOUND', `脚本文件不存在：${safeRel}`, 404);
  }
  const lstat = lstatSync(absPath);
  if (lstat.isSymbolicLink() || !lstat.isFile()) {
    throw new AppError(
      'QUICK_COMMAND_UNSAFE_SCRIPT',
      `不允许执行符号链接或非普通文件脚本：${safeRel}`,
      403,
    );
  }
  const canonicalTarget = canonicalPath(absPath);
  if (!isPathInside(canonicalBase, canonicalTarget)) {
    throw new AppError('QUICK_COMMAND_UNSAFE_SCRIPT', `脚本路径越界：${safeRel}`, 403);
  }
  return canonicalTarget;
}

export async function readSafeScriptBody(
  baseDir: string,
  relativeScriptPath: string,
): Promise<{
  readonly resolvedPath: string;
  readonly body: string;
}> {
  const resolvedPath = assertSafeRegularScriptPath(baseDir, relativeScriptPath);
  const buffer = await readRegularFileNoFollow(resolvedPath, {
    maxBytes: QUICK_COMMAND_MAX_SCRIPT_BYTES,
  });
  return { resolvedPath, body: buffer.toString('utf8') };
}

export function slugifyLabel(label: string): string {
  const slug = label
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32);
  return slug || `cmd-${randomUUID().slice(0, 8)}`;
}

export function defaultExtensionFor(interpreter: ScriptInterpreter): string {
  switch (interpreter) {
    case 'python3':
      return 'py';
    case 'node':
      return 'mjs';
    default:
      return 'sh';
  }
}

export function canonicalDirKey(dirPath: string): string {
  if (existsSync(dirPath)) return canonicalPath(dirPath);
  const segments: string[] = [];
  let cursor = dirPath;
  while (!existsSync(cursor)) {
    const parent = dirname(cursor);
    if (parent === cursor) return canonicalPath(dirPath);
    segments.unshift(basename(cursor));
    cursor = parent;
  }
  return join(canonicalPath(cursor), ...segments);
}
