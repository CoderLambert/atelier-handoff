/**
 * @file 探测本机可用的交互式 shell 与终端复用器，并提供安全的白名单 profile 解析。
 * @implementation 仅扫描受控白名单可执行文件（zsh/bash/fish/nu/sh、herdr/tmux/zellij/screen 与 Windows shells），杜绝任意命令注入。
 * @updated 2026-12-24T17:35:00+08:00
 */
import { statSync } from 'node:fs';
import { basename, isAbsolute, join, win32 } from 'node:path';
import { AppError } from '#shared/errors.js';
import type { TerminalProfile, TerminalProfileKind } from '#shared/terminal/profiles.js';
import { isExecutableFile } from '#server/infra/platform/fs-safe.js';
import { resolveBashExecutable, resolveInteractiveShell } from '#server/infra/platform/shell.js';

export interface DetectedTerminalProfile extends TerminalProfile {
  readonly executable: string;
  readonly args: readonly string[];
}

interface PosixProfileSpec {
  readonly id: string;
  readonly binary: string;
  readonly label: string;
  readonly kind: TerminalProfileKind;
  readonly loginFlagOnDarwin?: boolean;
}

const POSIX_SHELL_SPECS: readonly PosixProfileSpec[] = [
  { id: 'zsh', binary: 'zsh', label: 'zsh', kind: 'shell', loginFlagOnDarwin: true },
  { id: 'bash', binary: 'bash', label: 'bash', kind: 'shell', loginFlagOnDarwin: true },
  { id: 'fish', binary: 'fish', label: 'fish', kind: 'shell', loginFlagOnDarwin: true },
  { id: 'nu', binary: 'nu', label: 'Nushell', kind: 'shell' },
  { id: 'sh', binary: 'sh', label: 'sh', kind: 'shell' },
];

const POSIX_MULTIPLEXER_SPECS: readonly PosixProfileSpec[] = [
  { id: 'herdr', binary: 'herdr', label: 'herdr', kind: 'multiplexer' },
  { id: 'tmux', binary: 'tmux', label: 'tmux', kind: 'multiplexer' },
  { id: 'zellij', binary: 'zellij', label: 'zellij', kind: 'multiplexer' },
  { id: 'screen', binary: 'screen', label: 'screen', kind: 'multiplexer' },
];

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

function envValueCaseInsensitive(env: NodeJS.ProcessEnv, targetKey: string): string | undefined {
  const lower = targetKey.toLowerCase();
  for (const [key, value] of Object.entries(env)) {
    if (key.toLowerCase() === lower && typeof value === 'string' && value.trim()) {
      return value.trim();
    }
  }
  return undefined;
}

function sanitizeProfileId(raw: string): string {
  const cleaned = raw
    .toLowerCase()
    .replace(/[^a-z0-9-]+/gu, '-')
    .replace(/^-+|-+$/gu, '');
  return cleaned || 'shell';
}

function posixSearchDirs(env: NodeJS.ProcessEnv): readonly string[] {
  const dirs: string[] = [];
  const seen = new Set<string>();
  const addDir = (dir: string | undefined) => {
    if (!dir || !isAbsolute(dir) || seen.has(dir)) return;
    seen.add(dir);
    dirs.push(dir);
  };

  if (typeof env.PATH === 'string') {
    for (const part of env.PATH.split(':')) {
      addDir(part.trim());
    }
  }

  const home = typeof env.HOME === 'string' && isAbsolute(env.HOME) ? env.HOME : undefined;
  addDir('/opt/homebrew/bin');
  addDir('/usr/local/bin');
  if (home) {
    addDir(join(home, '.local', 'bin'));
    addDir(join(home, '.cargo', 'bin'));
  }
  addDir('/usr/bin');
  addDir('/bin');
  return dirs;
}

function findPosixBinary(
  binary: string,
  searchDirs: readonly string[],
  exists: (candidate: string) => boolean,
): string | null {
  for (const dir of searchDirs) {
    const candidate = join(dir, binary);
    if (exists(candidate)) return candidate;
  }
  return null;
}

export function detectTerminalProfiles(options?: {
  readonly platform?: NodeJS.Platform;
  readonly env?: NodeJS.ProcessEnv;
  readonly loginShell?: string | null;
  readonly exists?: (candidate: string) => boolean;
}): DetectedTerminalProfile[] {
  const platform = options?.platform ?? process.platform;
  const env = options?.env ?? process.env;
  const checkExists =
    options?.exists ?? ((candidate: string) => defaultExists(candidate, platform));

  const resolvedDefault = resolveInteractiveShell({
    platform,
    env,
    loginShell: options?.loginShell,
    exists: checkExists,
  });

  if (platform === 'win32') {
    const programFiles = envValueCaseInsensitive(env, 'ProgramFiles') ?? 'C:\\Program Files';
    const systemRoot = envValueCaseInsensitive(env, 'SystemRoot') ?? 'C:\\Windows';
    const comspec = envValueCaseInsensitive(env, 'COMSPEC');
    const gitBash = resolveBashExecutable({ platform, env, exists: checkExists });

    const candidates: Array<{
      id: string;
      label: string;
      shellName: string;
      executable: string | null | undefined;
    }> = [
      {
        id: 'pwsh',
        label: 'PowerShell 7',
        shellName: 'pwsh.exe',
        executable: win32.join(programFiles, 'PowerShell', '7', 'pwsh.exe'),
      },
      {
        id: 'powershell',
        label: 'Windows PowerShell',
        shellName: 'powershell.exe',
        executable: win32.join(
          systemRoot,
          'System32',
          'WindowsPowerShell',
          'v1.0',
          'powershell.exe',
        ),
      },
      {
        id: 'git-bash',
        label: 'Git Bash',
        shellName: 'bash.exe',
        executable: gitBash,
      },
      {
        id: 'cmd',
        label: 'Command Prompt',
        shellName: 'cmd.exe',
        executable: comspec ?? win32.join(systemRoot, 'System32', 'cmd.exe'),
      },
    ];

    const detected: DetectedTerminalProfile[] = [];
    const seenPaths = new Set<string>();
    const defaultPathLower = resolvedDefault?.shell.toLowerCase();

    for (const candidate of candidates) {
      if (!candidate.executable) continue;
      const lower = candidate.executable.toLowerCase();
      if (seenPaths.has(lower) || !checkExists(candidate.executable)) continue;
      seenPaths.add(lower);
      detected.push({
        id: candidate.id,
        label: candidate.label,
        shellName: candidate.shellName,
        kind: 'shell',
        isDefault: defaultPathLower === lower,
        executable: candidate.executable,
        args: [],
      });
    }

    if (detected.length > 0 && !detected.some((item) => item.isDefault)) {
      const first = detected[0];
      if (first) detected[0] = { ...first, isDefault: true };
    }
    return detected.sort((a, b) => Number(b.isDefault) - Number(a.isDefault));
  }

  const searchDirs = posixSearchDirs(env);
  const detected: DetectedTerminalProfile[] = [];
  const seenIds = new Set<string>();
  const seenPaths = new Set<string>();

  if (resolvedDefault) {
    const base = basename(resolvedDefault.shell);
    const matchedSpec = POSIX_SHELL_SPECS.find((spec) => spec.binary === base.toLowerCase());
    const id = matchedSpec?.id ?? sanitizeProfileId(base);
    seenIds.add(id);
    seenPaths.add(resolvedDefault.shell);
    detected.push({
      id,
      label: matchedSpec?.label ?? base,
      shellName: base,
      kind: 'shell',
      isDefault: true,
      executable: resolvedDefault.shell,
      args: [...resolvedDefault.args],
    });
  }

  for (const spec of [...POSIX_SHELL_SPECS, ...POSIX_MULTIPLEXER_SPECS]) {
    if (seenIds.has(spec.id)) continue;
    const executable = findPosixBinary(spec.binary, searchDirs, checkExists);
    if (!executable || seenPaths.has(executable)) continue;
    seenIds.add(spec.id);
    seenPaths.add(executable);
    detected.push({
      id: spec.id,
      label: spec.label,
      shellName: spec.binary,
      kind: spec.kind,
      isDefault: detected.length === 0,
      executable,
      args: platform === 'darwin' && spec.loginFlagOnDarwin ? ['-l'] : [],
    });
  }

  return detected;
}

export function toPublicTerminalProfile(profile: DetectedTerminalProfile): TerminalProfile {
  return {
    id: profile.id,
    label: profile.label,
    shellName: profile.shellName,
    kind: profile.kind,
    isDefault: profile.isDefault,
  };
}

export function resolveTerminalProfile(
  profiles: readonly DetectedTerminalProfile[],
  profileId?: string,
): DetectedTerminalProfile | undefined {
  if (profileId === undefined) return undefined;
  const matched = profiles.find((profile) => profile.id === profileId);
  if (!matched) {
    throw new AppError('TERMINAL_PROFILE_NOT_FOUND', `未找到可用的本地终端配置：${profileId}`, 400);
  }
  return matched;
}

export function resolveProfileSpawnArgs(
  profile: DetectedTerminalProfile,
  context: {
    readonly terminalId: string;
    readonly activeCountForProfile: number;
  },
): readonly string[] {
  // Herdr defaults to attaching to the single "default" session, which mirrors all panes.
  // Keep the 1st pane attached to "default" and give subsequent panes isolated named sessions.
  if (profile.id === 'herdr' && context.activeCountForProfile > 0) {
    const shortId = context.terminalId.replace(/[^a-zA-Z0-9]/gu, '').slice(0, 8) || 'pane';
    return ['--session', `atelier-${shortId}`];
  }
  return profile.args;
}
