/**
 * @file 实施授权项目根目录校验、敏感路径拦截与受控 Glob 检索参数校验。
 * @implementation 阻止凭证目录与越界符号链接访问，展开并校验受控搜索通配符与相对路径解析。
 * @updated 2026-12-26T20:08:00-08:00
 */
import { createHash } from 'node:crypto';
import { lstat, realpath, stat as fsStat } from 'node:fs/promises';
import { homedir } from 'node:os';
import { isAbsolute, relative, resolve, sep } from 'node:path';
import { AppError, isErrnoException } from '#shared/errors.js';
import { isPathInside, pathsEqual } from '#server/infra/platform/path.js';

export const fingerprint = (value: Buffer | string) =>
  createHash('sha256').update(value).digest('hex');
export const MAX_TEXT = 256 * 1024;
export const credentialNames = new Set([
  '.git',
  '.claude',
  '.codex',
  '.ssh',
  '.aws',
  '.config',
  '.data',
  '.local',
  '.npmrc',
  '.netrc',
  '.pypirc',
  '.gemini',
]);
export const readOnlyDependencyNames = new Set(['node_modules', 'dist', '.cache']);
export const blockedNames = new Set([...credentialNames, ...readOnlyDependencyNames]);
export function isReadOnlyDependencyParts(parts: readonly string[]): boolean {
  return parts.some((part) => readOnlyDependencyNames.has(part));
}
export function isReadOnlyDependencyPath(path: string): boolean {
  return isReadOnlyDependencyParts(path.split(/[\\/]/u).filter(Boolean));
}
export const isSensitiveCredentialName = (part: string) =>
  credentialNames.has(part) ||
  /^\.env(?:\.|$)/i.test(part) ||
  /^(id_rsa|id_ed25519)$|\.(pem|key|p12)$/i.test(part);
export const allowedClaudeSubdirs = new Set(['agents', 'commands', 'rules', 'skills']);
const sensitive = (part: string) => blockedNames.has(part) || isSensitiveCredentialName(part);
export function isSensitiveProjectParts(
  parts: readonly string[],
  options: { directory?: boolean } = {},
): boolean {
  if (parts.length === 0) return false;
  if (parts[0] === '.claude') {
    const subdir = parts[1];
    if (subdir === undefined) return !options.directory;
    if (!allowedClaudeSubdirs.has(subdir)) return true;
    return parts.slice(1).some(sensitive);
  }
  return parts.some(sensitive);
}
export const sensitiveProjectPath = (path: string) =>
  isSensitiveProjectParts(path.split(/[\\/]/u).filter(Boolean));
export function inside(root: string, target: string): boolean {
  return isPathInside(root, target);
}
export async function authorizeRoot(input: string): Promise<string> {
  if (!isAbsolute(input) || input.includes('\0'))
    throw new AppError('INVALID_INPUT', '请选择本机项目的绝对目录。');
  let root: string;
  try {
    root = await realpath(input);
    if (!(await lstat(root)).isDirectory()) throw new Error();
  } catch {
    throw new AppError('PROJECT_UNAVAILABLE', '目录不存在或无法访问。');
  }
  if (root === '/' || root === homedir())
    throw new AppError('INVALID_INPUT', '请选择具体项目目录，不要选择根目录或整个用户目录。');
  return root;
}
export async function resolveProjectPath(
  root: string,
  input: string,
  options: {
    directory?: boolean;
    create?: boolean;
    anyType?: boolean;
    allowReadOnlyDependencies?: boolean;
  } = {},
): Promise<string> {
  if (input.includes('\0') || input.startsWith('~') || input.split(/[\\/]/).includes('..'))
    throw new AppError('PATH_DENIED', '路径包含不允许的跳转。', 403);
  const target = resolve(root, input || '.');
  const part = relative(root, target);
  if (!inside(root, target) || (!part && !options.directory && !options.anyType))
    throw new AppError('PATH_DENIED', '路径超出授权项目。', 403);
  const parts = part.split(sep).filter(Boolean);
  const readOnlyDepRequested =
    Boolean(options.allowReadOnlyDependencies) &&
    !options.create &&
    isReadOnlyDependencyParts(parts);

  if (readOnlyDepRequested) {
    if (parts.some(isSensitiveCredentialName)) {
      throw new AppError('PATH_DENIED', '凭据或内部数据目录不向读取开放。', 403);
    }
  } else if (isSensitiveProjectParts(parts, { directory: options.directory || options.anyType })) {
    throw new AppError('PATH_DENIED', '凭据、内部数据或依赖目录不向 Agent 开放。', 403);
  }

  try {
    if (!pathsEqual(await realpath(root), root) || !(await lstat(root)).isDirectory())
      throw new Error();
  } catch {
    throw new AppError('PROJECT_UNAVAILABLE', '授权项目已移动或不可用。', 409);
  }

  if (readOnlyDepRequested) {
    const depIndex = parts.findIndex((segment) => readOnlyDependencyNames.has(segment));
    // Verify prefix segments before the dependency directory still satisfy strict non-symlink checks.
    let prefix = root;
    for (let i = 0; i < depIndex; i += 1) {
      const seg = parts[i];
      if (!seg) continue;
      prefix = resolve(prefix, seg);
      let prefixStat;
      try {
        prefixStat = await lstat(prefix);
      } catch {
        throw new AppError('FILE_UNAVAILABLE', '文件不存在或不可访问。', 404);
      }
      if (prefixStat.isSymbolicLink() || !prefixStat.isDirectory()) {
        throw new AppError('PATH_DENIED', '父路径不是有效目录。', 403);
      }
    }
    const depRootLogical = resolve(root, ...parts.slice(0, depIndex + 1));
    let realDepRoot: string;
    let realTarget: string;
    try {
      [realDepRoot, realTarget] = await Promise.all([realpath(depRootLogical), realpath(target)]);
    } catch {
      throw new AppError('FILE_UNAVAILABLE', '文件不存在或不可访问。', 404);
    }
    if (!inside(root, realTarget) && !inside(realDepRoot, realTarget)) {
      throw new AppError('PATH_DENIED', '依赖符号链接超出允许的依赖目录范围。', 403);
    }
    const relToBase = inside(root, realTarget)
      ? relative(root, realTarget)
      : relative(realDepRoot, realTarget);
    const realSegments = relToBase.split(/[\\/]/u).filter(Boolean);
    if (realSegments.some(isSensitiveCredentialName)) {
      throw new AppError('PATH_DENIED', '凭据或内部数据目录不向读取开放。', 403);
    }
    let targetStat;
    try {
      targetStat = await fsStat(realTarget);
    } catch {
      throw new AppError('FILE_UNAVAILABLE', '文件不存在或不可访问。', 404);
    }
    if (!targetStat.isFile() && !targetStat.isDirectory()) {
      throw new AppError('PATH_DENIED', '不支持特殊文件。', 403);
    }
    if (
      !options.anyType &&
      (options.directory ? !targetStat.isDirectory() : !targetStat.isFile())
    ) {
      throw new AppError('INVALID_INPUT', options.directory ? '请选择目录。' : '请选择普通文件。');
    }
    return target;
  }

  let current = root;
  for (const [index, segment] of parts.entries()) {
    current = resolve(current, segment);
    let stat;
    try {
      stat = await lstat(current);
    } catch (error) {
      if (options.create && (isErrnoException(error) ? error.code : undefined) === 'ENOENT')
        continue;
      throw new AppError('FILE_UNAVAILABLE', '文件不存在或不可访问。', 404);
    }
    if (stat.isSymbolicLink()) throw new AppError('PATH_DENIED', '首版不访问符号链接。', 403);
    if (index < parts.length - 1 && !stat.isDirectory())
      throw new AppError('PATH_DENIED', '父路径不是目录。', 403);
    if (stat.isFile() && stat.nlink !== 1)
      throw new AppError('PATH_DENIED', '首版不访问多硬链接文件。', 403);
    if (!stat.isFile() && !stat.isDirectory())
      throw new AppError('PATH_DENIED', '不支持特殊文件。', 403);
    if (
      index === parts.length - 1 &&
      !options.anyType &&
      (options.directory ? !stat.isDirectory() : !stat.isFile())
    )
      throw new AppError('INVALID_INPUT', options.directory ? '请选择目录。' : '请选择普通文件。');
  }
  return target;
}

function expandGlobSegmentCandidates(segment: string): string[] {
  const unbracketed = segment.replace(/\[([^\]]+)\]/gu, '$1').replace(/[*?]/gu, '');
  const braceMatch = /\{([^{}]+)\}/u.exec(unbracketed);
  if (!braceMatch) return [segment, unbracketed];
  const prefix = unbracketed.slice(0, braceMatch.index);
  const suffix = unbracketed.slice(braceMatch.index + braceMatch[0].length);
  return [
    segment,
    unbracketed,
    ...(braceMatch[1] ?? '').split(',').map((item) => `${prefix}${item.trim()}${suffix}`),
  ];
}

function hasNestedBraces(expr: string): boolean {
  let depth = 0;
  for (const ch of expr) {
    if (ch === '{') {
      if (++depth > 1) return true;
    } else if (ch === '}') {
      if (--depth < 0) return true;
    }
  }
  return depth !== 0;
}

function assertSafeGlobExpression(expr: string): void {
  if (
    expr.includes('\0') ||
    hasNestedBraces(expr) ||
    expr.startsWith('/') ||
    expr.startsWith('\\') ||
    expr.startsWith('~') ||
    /^[a-zA-Z]:/u.test(expr)
  )
    throw new AppError('PATH_DENIED', '匹配模式包含不允许的路径跳转或绝对路径。', 403);
  const segments = expr.split(/[\\/]/u).filter(Boolean);
  if (segments.includes('..'))
    throw new AppError('PATH_DENIED', '匹配模式包含不允许的路径跳转或绝对路径。', 403);
  const stripped = segments.map((segment) => segment.replace(/[*?]/gu, ''));
  if (
    isSensitiveProjectParts(segments, { directory: false }) ||
    isSensitiveProjectParts(stripped, { directory: false })
  )
    throw new AppError('PATH_DENIED', '凭据、内部数据或依赖目录不向 Agent 开放。', 403);
  for (const [index, segment] of segments.entries()) {
    for (const candidate of expandGlobSegmentCandidates(segment)) {
      const probe = [...stripped];
      probe[index] = candidate;
      if (isSensitiveProjectParts(probe, { directory: false }))
        throw new AppError('PATH_DENIED', '凭据、内部数据或依赖目录不向 Agent 开放。', 403);
    }
  }
}

export async function validateControlledSearchArgs(
  root: string,
  toolName: 'Glob' | 'Grep',
  args: Record<string, unknown>,
): Promise<void> {
  if (typeof args.pattern !== 'string' || !args.pattern.trim())
    throw new AppError('INVALID_INPUT', '缺少有效的匹配模式。');
  if (toolName === 'Glob') assertSafeGlobExpression(args.pattern);
  if (toolName === 'Grep' && args.glob !== undefined) {
    if (typeof args.glob !== 'string')
      throw new AppError('INVALID_INPUT', 'glob 参数必须为字符串。');
    if (args.glob.trim()) assertSafeGlobExpression(args.glob);
  }
  if (args.path !== undefined) {
    if (typeof args.path !== 'string')
      throw new AppError('INVALID_INPUT', 'path 参数必须为字符串。');
    const resolved = await resolveProjectPath(
      root,
      args.path,
      toolName === 'Glob' ? { directory: true } : { anyType: true },
    );
    const parts = relative(root, resolved).split(sep).filter(Boolean);
    // Recursive Glob/Grep on bare `.claude` would descend into `.claude/settings.json`.
    if (parts.length === 1 && parts[0] === '.claude')
      throw new AppError('PATH_DENIED', '凭据、内部数据或依赖目录不向 Agent 开放。', 403);
  } else {
    await resolveProjectPath(root, '', { directory: true });
  }
}
