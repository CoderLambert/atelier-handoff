/**
 * @file 集中声明 Linux、macOS、Windows 三端运行时能力与平台判定。
 * @implementation 收口 OS 判定、进程组、IPC 传输类型、路径大小写与防 TOCTOU 保护级别，避免业务模块散落平台硬编码。
 * @updated 2026-12-04T19:40:00+08:00
 */

export type PlatformOs = 'linux' | 'darwin' | 'win32' | 'other';

export type SandboxBackendKind = 'linux-bwrap' | 'macos-seatbelt' | 'windows-wsl2' | 'unavailable';

export type IpcTransportKind = 'unix-socket' | 'named-pipe';

export type PathProtectionLevel = 'proc-self-fd' | 'stat-reverify';

export interface PlatformCapabilities {
  readonly os: PlatformOs;
  readonly arch: string;
  readonly isPosix: boolean;
  readonly isLinux: boolean;
  readonly isMacOs: boolean;
  readonly isWindows: boolean;
  readonly caseSensitiveFs: boolean;
  readonly supportsProcessGroups: boolean;
  readonly ipcTransport: IpcTransportKind;
  readonly pathProtection: PathProtectionLevel;
  readonly supportsTerminal: boolean;
  readonly commandSandboxBackend: SandboxBackendKind;
}

export function currentPlatformOs(platform: NodeJS.Platform = process.platform): PlatformOs {
  if (platform === 'linux') return 'linux';
  if (platform === 'darwin') return 'darwin';
  if (platform === 'win32') return 'win32';
  return 'other';
}

export function isLinux(platform: NodeJS.Platform = process.platform): boolean {
  return platform === 'linux';
}

export function isMacOs(platform: NodeJS.Platform = process.platform): boolean {
  return platform === 'darwin';
}

export function isWindows(platform: NodeJS.Platform = process.platform): boolean {
  return platform === 'win32';
}

function defaultSandboxBackend(os: PlatformOs): SandboxBackendKind {
  if (os === 'linux') return 'linux-bwrap';
  if (os === 'darwin') return 'macos-seatbelt';
  return 'unavailable';
}

function isSupportedTerminalTarget(os: PlatformOs, arch: string): boolean {
  if (os === 'linux') return arch === 'x64' || arch === 'arm64';
  if (os === 'darwin') return arch === 'arm64' || arch === 'x64';
  if (os === 'win32') return arch === 'x64' || arch === 'arm64';
  return false;
}

export function getPlatformCapabilities(options?: {
  platform?: NodeJS.Platform;
  arch?: string;
  commandSandboxBackend?: SandboxBackendKind;
}): PlatformCapabilities {
  const platform = options?.platform ?? process.platform;
  const arch = options?.arch ?? process.arch;
  const os = currentPlatformOs(platform);
  const windows = os === 'win32';
  const linux = os === 'linux';
  const macos = os === 'darwin';
  return {
    os,
    arch,
    isPosix: !windows,
    isLinux: linux,
    isMacOs: macos,
    isWindows: windows,
    caseSensitiveFs: linux,
    supportsProcessGroups: !windows,
    ipcTransport: windows ? 'named-pipe' : 'unix-socket',
    pathProtection: linux ? 'proc-self-fd' : 'stat-reverify',
    supportsTerminal: isSupportedTerminalTarget(os, arch),
    commandSandboxBackend: options?.commandSandboxBackend ?? defaultSandboxBackend(os),
  };
}
