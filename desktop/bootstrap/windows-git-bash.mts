/**
 * @file 在 Windows 上自动探测 Git for Windows 的 bash.exe 并注入 CLAUDE_CODE_GIT_BASH_PATH。
 * @implementation 遵循 Claude Code 校验规则（仅接受 bash.exe/sh.exe，拒绝 git-bash.exe），依次检查环境变量、标准安装目录及 where.exe git 推导路径。
 * @updated 2026-12-04T20:05:00+08:00
 */
import { spawnSync } from 'node:child_process';
import { statSync } from 'node:fs';
import { win32 } from 'node:path';

const VALID_GIT_BASH_BASENAMES = new Set(['bash.exe', 'sh.exe', 'bash', 'sh']);

export function isValidGitBashExecutable(candidate: string): boolean {
  const trimmed = candidate.trim();
  if (!trimmed) return false;
  const name = win32.basename(trimmed.replace(/\//g, '\\')).toLowerCase();
  return VALID_GIT_BASH_BASENAMES.has(name);
}

function readEnvCaseInsensitive(env: NodeJS.ProcessEnv, key: string): string | undefined {
  const lower = key.toLowerCase();
  for (const [k, v] of Object.entries(env)) {
    if (k.toLowerCase() === lower && typeof v === 'string' && v.trim()) {
      return v.trim();
    }
  }
  return undefined;
}

function defaultFileExists(filePath: string): boolean {
  try {
    return statSync(filePath).isFile();
  } catch {
    return false;
  }
}

function deriveBashFromWhereGit(exists: (filePath: string) => boolean): string | undefined {
  try {
    const probe = spawnSync('where.exe', ['git'], {
      encoding: 'utf8',
      timeout: 2000,
      windowsHide: true,
    });
    if (probe.status !== 0 || !probe.stdout) return undefined;
    for (const line of probe.stdout.split(/\r?\n/u)) {
      const gitExe = line.trim();
      if (!gitExe) continue;
      // Typical layout: <GitRoot>\cmd\git.exe or <GitRoot>\bin\git.exe
      const gitRoot = win32.dirname(win32.dirname(gitExe));
      for (const candidate of [
        win32.join(gitRoot, 'bin', 'bash.exe'),
        win32.join(gitRoot, 'usr', 'bin', 'bash.exe'),
      ]) {
        if (exists(candidate)) return candidate;
      }
    }
  } catch {
    // where.exe unavailable or timed out.
  }
  return undefined;
}

export function detectWindowsGitBash(options?: {
  env?: NodeJS.ProcessEnv;
  exists?: (filePath: string) => boolean;
  probeWhereGit?: boolean;
}): string | undefined {
  const env = options?.env ?? process.env;
  const exists = options?.exists ?? defaultFileExists;

  const explicit = readEnvCaseInsensitive(env, 'CLAUDE_CODE_GIT_BASH_PATH');
  if (explicit && isValidGitBashExecutable(explicit) && exists(explicit)) {
    return explicit;
  }

  const programFiles = readEnvCaseInsensitive(env, 'ProgramFiles') ?? 'C:\\Program Files';
  const programFilesX86 =
    readEnvCaseInsensitive(env, 'ProgramFiles(x86)') ?? 'C:\\Program Files (x86)';
  const localAppData = readEnvCaseInsensitive(env, 'LocalAppData');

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
    if (exists(candidate)) return candidate;
  }

  if (options?.probeWhereGit ?? process.platform === 'win32') {
    return deriveBashFromWhereGit(exists);
  }
  return undefined;
}

export function hydrateWindowsGitBashEnv(env: NodeJS.ProcessEnv = process.env): string | undefined {
  if (process.platform !== 'win32') return undefined;
  const detected = detectWindowsGitBash({ env });
  if (detected) {
    env.CLAUDE_CODE_GIT_BASH_PATH = detected;
  }
  return detected;
}
