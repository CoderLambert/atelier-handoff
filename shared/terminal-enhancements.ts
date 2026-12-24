/**
 * @file 提供内置终端增强所需的纯函数命令构造与参数安全转义（前后端共用）。
 * @implementation 采用 POSIX 单引号转义与严格输入校验，避免路径、行号或 SSH 别名触发命令注入与选项注入。
 * @updated 2026-12-24T15:42:00+08:00
 */

const SAFE_SSH_ALIAS_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._@:-]*$/;

function assertSingleLineSafe(value: string, label: string): string {
  const trimmed = value.trim();
  if (!trimmed) {
    throw new Error(`${label} must be a non-empty string.`);
  }
  if (/[\r\n\0]/.test(trimmed)) {
    throw new Error(`${label} must not contain newlines or NUL bytes.`);
  }
  return trimmed;
}

export function quotePosixShellArg(value: string): string {
  return `'${value.replace(/'/g, "'\\''")}'`;
}

export interface NvimOpenCommandOptions {
  readonly path: string;
  readonly line?: number;
  readonly column?: number;
  readonly serverSocket?: string;
}

export function buildNvimOpenCommand(options: NvimOpenCommandOptions): string {
  const safePath = assertSingleLineSafe(options.path, 'path');
  const args: string[] = ['nvim'];

  if (options.serverSocket !== undefined) {
    const safeSocket = assertSingleLineSafe(options.serverSocket, 'serverSocket');
    args.push('--server', quotePosixShellArg(safeSocket), '--remote');
  }

  if (options.line !== undefined) {
    if (!Number.isInteger(options.line) || options.line < 1) {
      throw new Error('line must be a positive integer.');
    }
    if (options.column !== undefined) {
      if (!Number.isInteger(options.column) || options.column < 1) {
        throw new Error('column must be a positive integer.');
      }
      args.push(quotePosixShellArg(`+call cursor(${options.line},${options.column})`));
    } else {
      args.push(`+${options.line}`);
    }
  }

  args.push('--', quotePosixShellArg(safePath));
  return args.join(' ');
}

export function buildSshConnectCommand(alias: string): string {
  const safeAlias = assertSingleLineSafe(alias, 'SSH alias');
  if (!SAFE_SSH_ALIAS_PATTERN.test(safeAlias)) {
    throw new Error('SSH alias contains invalid characters or leading dash.');
  }
  return `ssh -- ${quotePosixShellArg(safeAlias)}`;
}
