/**
 * @file 提供内置终端增强所需的纯函数命令构造、参数安全转义与 SSH 主机列表契约（前后端共用）。
 * @implementation 采用 POSIX 单引号转义与严格输入校验，避免路径、行号或 SSH 别名触发命令注入与选项注入；定义只读 SSH 主机响应的 Zod schema。
 * @updated 2026-12-24T15:50:00+08:00
 */
import { z } from 'zod';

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

export const sshHostEntrySchema = z.strictObject({
  alias: z.string().min(1).max(256),
  hostName: z.string().min(1).max(512).optional(),
  user: z.string().min(1).max(128).optional(),
  port: z.int().min(1).max(65535).optional(),
  proxyJump: z.string().min(1).max(512).optional(),
});
export type SshHostEntry = z.infer<typeof sshHostEntrySchema>;

export const sshHostsResponseSchema = z.strictObject({
  hosts: z.array(sshHostEntrySchema).max(512),
});
export type SshHostsResponse = z.infer<typeof sshHostsResponseSchema>;
