/**
 * @file 提供跨平台交互式 Shell 探测、Git Bash 解析与终端环境变量清洗原语。
 * @implementation 覆盖 Linux/macOS/Windows Shell 候选优先级、Windows PATH 大小写合并去重以及 Claude Code Git Bash 校验规则。
 * @updated 2026-12-04T19:40:00+08:00
 */
import { statSync } from 'node:fs';
import { userInfo } from 'node:os';
import { basename, isAbsolute, win32 } from 'node:path';
import { isExecutableFile } from './fs-safe.js';

export type ShellKind = 'posix' | 'powershell' | 'cmd' | 'git-bash';

export interface ResolvedShell {
  readonly shell: string;
  readonly args: readonly string[];
  readonly kind: ShellKind;
}

const VALID_GIT_BASH_NAMES = new Set(['bash.exe', 'sh.exe', 'bash', 'sh']);
const LOGIN_CAPABLE_POSIX_SHELLS = new Set(['zsh', 'bash', 'fish']);

export function isValidGitBashPath(candidate: string): boolean {
  const trimmed = candidate.trim();
  if (!trimmed) return false;
  const normalized = trimmed.replace(/\//g, '\\');
  const name = win32.basename(normalized).toLowerCase();
  return VALID_GIT_BASH_NAMES.has(name);
}

function defaultExists(candidate: string, platform: NodeJS.Platform): boolean {
  if (platform === 'win32') {
    try {
      return statSync(candidate).isFile();
    } catch {
      return false;
    }
  }
  return isAbsolute(candidate) && isExecutableFile(candidate, platform);
}

function inferWindowsShellKind(shellPath: string): ShellKind {
  const name = win32.basename(shellPath.replace(/\//g, '\\')).toLowerCase();
  if (
    name === 'pwsh.exe' ||
    name === 'pwsh' ||
    name === 'powershell.exe' ||
    name === 'powershell'
  ) {
    return 'powershell';
  }
  if (VALID_GIT_BASH_NAMES.has(name)) return 'git-bash';
  return 'cmd';
}

function defaultLoginShell(): string | null {
  try {
    return userInfo().shell ?? null;
  } catch {
    return null;
  }
}

function envValueCaseInsensitive(env: NodeJS.ProcessEnv, targetKey: string): string | undefined {
  const lower = targetKey.toLowerCase();
  for (const [key, value] of Object.entries(env)) {
    if (key.toLowerCase() === lower && typeof value === 'string' && value.trim()) {
      return value.trim();
    }
  }
  return undefined;
}

export function resolveInteractiveShell(options?: {
  preferredShell?: string;
  platform?: NodeJS.Platform;
  env?: NodeJS.ProcessEnv;
  loginShell?: string | null;
  exists?: (candidate: string) => boolean;
}): ResolvedShell | null {
  const platform = options?.platform ?? process.platform;
  const env = options?.env ?? process.env;
  const checkExists =
    options?.exists ?? ((candidate: string) => defaultExists(candidate, platform));

  if (platform === 'win32') {
    const programFiles = envValueCaseInsensitive(env, 'ProgramFiles') ?? 'C:\\Program Files';
    const systemRoot = envValueCaseInsensitive(env, 'SystemRoot') ?? 'C:\\Windows';
    const comspec = envValueCaseInsensitive(env, 'COMSPEC');
    const candidates = [
      options?.preferredShell,
      win32.join(programFiles, 'PowerShell', '7', 'pwsh.exe'),
      win32.join(systemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'),
      comspec,
      win32.join(systemRoot, 'System32', 'cmd.exe'),
    ];
    for (const candidate of candidates) {
      if (!candidate) continue;
      if (checkExists(candidate)) {
        return {
          shell: candidate,
          args: [],
          kind: inferWindowsShellKind(candidate),
        };
      }
    }
    return null;
  }

  const loginShell = options?.loginShell !== undefined ? options.loginShell : defaultLoginShell();
  const candidates =
    platform === 'darwin'
      ? [options?.preferredShell, loginShell, env.SHELL, '/bin/zsh', '/bin/bash', '/bin/sh']
      : [options?.preferredShell, loginShell, '/bin/bash', '/bin/sh'];

  for (const candidate of candidates) {
    if (!candidate) continue;
    if (checkExists(candidate)) {
      const name = basename(candidate).toLowerCase();
      const args =
        platform === 'darwin' && LOGIN_CAPABLE_POSIX_SHELLS.has(name) ? (['-l'] as const) : [];
      return {
        shell: candidate,
        args,
        kind: 'posix',
      };
    }
  }
  return null;
}

export function resolveBashExecutable(options?: {
  platform?: NodeJS.Platform;
  env?: NodeJS.ProcessEnv;
  exists?: (candidate: string) => boolean;
}): string | null {
  const platform = options?.platform ?? process.platform;
  const env = options?.env ?? process.env;
  const checkExists =
    options?.exists ?? ((candidate: string) => defaultExists(candidate, platform));

  if (platform !== 'win32') {
    for (const candidate of ['/bin/bash', '/usr/bin/bash', '/bin/sh']) {
      if (checkExists(candidate)) return candidate;
    }
    return null;
  }

  const explicit = envValueCaseInsensitive(env, 'CLAUDE_CODE_GIT_BASH_PATH');
  if (explicit && isValidGitBashPath(explicit) && checkExists(explicit)) {
    return explicit;
  }

  const programFiles = envValueCaseInsensitive(env, 'ProgramFiles') ?? 'C:\\Program Files';
  const programFilesX86 =
    envValueCaseInsensitive(env, 'ProgramFiles(x86)') ?? 'C:\\Program Files (x86)';
  const localAppData = envValueCaseInsensitive(env, 'LocalAppData');

  const candidates = [
    win32.join(programFiles, 'Git', 'bin', 'bash.exe'),
    win32.join(programFiles, 'Git', 'usr', 'bin', 'bash.exe'),
    win32.join(programFilesX86, 'Git', 'bin', 'bash.exe'),
    win32.join(programFilesX86, 'Git', 'usr', 'bin', 'bash.exe'),
    ...(localAppData
      ? [
          win32.join(localAppData, 'Programs', 'Git', 'bin', 'bash.exe'),
          win32.join(localAppData, 'Programs', 'Git', 'usr', 'bin', 'bash.exe'),
        ]
      : []),
  ];

  for (const candidate of candidates) {
    if (checkExists(candidate)) return candidate;
  }
  return null;
}

function isInternalSecretEnvKey(key: string): boolean {
  return (
    key.startsWith('ATELIER_') ||
    key.startsWith('CLAUDE_AGENT_') ||
    key === 'ANTHROPIC_API_KEY' ||
    key === 'ANTHROPIC_AUTH_TOKEN' ||
    key === 'ANTHROPIC_BASE_URL'
  );
}

export function sanitizeTerminalEnv(
  source: NodeJS.ProcessEnv,
  options?: { runtimeBin?: string; platform?: NodeJS.Platform },
): Record<string, string> {
  const platform = options?.platform ?? process.platform;
  const runtimeBin = options?.runtimeBin;
  const delimiter = platform === 'win32' ? ';' : ':';
  const env: Record<string, string> = {};
  const pathParts: string[] = [];

  for (const [key, value] of Object.entries(source)) {
    if (typeof value !== 'string') continue;
    if (isInternalSecretEnvKey(key)) continue;
    if (platform === 'win32' && key.toLowerCase() === 'path') {
      for (const part of value.split(delimiter)) {
        if (!part) continue;
        if (runtimeBin && part.toLowerCase() === runtimeBin.toLowerCase()) continue;
        if (!pathParts.some((existing) => existing.toLowerCase() === part.toLowerCase())) {
          pathParts.push(part);
        }
      }
      continue;
    }
    if (platform !== 'win32' && key === 'PATH' && runtimeBin) {
      env.PATH = value
        .split(delimiter)
        .filter((part) => part && part !== runtimeBin)
        .join(delimiter);
      continue;
    }
    env[key] = value;
  }

  if (platform === 'win32' && pathParts.length > 0) {
    env.Path = pathParts.join(delimiter);
  }

  env.TERM = 'xterm-256color';
  env.COLORTERM = 'truecolor';
  if (platform !== 'win32') {
    env.LANG ??= 'C.UTF-8';
  }
  return env;
}
