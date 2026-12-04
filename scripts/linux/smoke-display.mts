/**
 * @file 解析与校验 Linux 烟测脚本的显示后端选择（Xvfb / Wayland）。
 * @implementation 支持 --display=auto|xvfb|wayland 与独立 runtime 目录下的 Wayland socket 隔离链接，供安装烟测与浏览器回归复用。
 * @updated 2026-11-30T22:15:00+08:00
 */
import { constants } from 'node:fs';
import { access, chmod, lstat, mkdir, realpath, rm, symlink } from 'node:fs/promises';
import { basename, isAbsolute, join, resolve } from 'node:path';

export type SmokeDisplayRequest = 'auto' | 'xvfb' | 'wayland';
export type SmokeDisplayMode = 'xvfb' | 'wayland';

export type ResolvedSmokeDisplay =
  | {
      requested: SmokeDisplayRequest;
      mode: 'xvfb';
      xvfbPath: string;
    }
  | {
      requested: SmokeDisplayRequest;
      mode: 'wayland';
      waylandDisplay: string;
      socketPath: string;
      runtimeDir: string;
    };

export interface SmokeDisplayDeps {
  access?: (path: string, mode: number) => Promise<void>;
  lstat?: (path: string) => Promise<{ isSocket(): boolean }>;
  realpath?: (path: string) => Promise<string>;
  getuid?: () => number | undefined;
}

const VALID_REQUESTS = new Set<SmokeDisplayRequest>(['auto', 'xvfb', 'wayland']);
const SAFE_SOCKET_NAME = /^[A-Za-z0-9._-]+$/u;

export function parseDisplayRequest(value: string, flag = '--display'): SmokeDisplayRequest {
  if (VALID_REQUESTS.has(value as SmokeDisplayRequest)) return value as SmokeDisplayRequest;
  throw new Error(`Invalid ${flag} value "${value}": expected auto, xvfb, or wayland`);
}

export function splitOptionValue(arg: string, flag: string): string | undefined {
  const prefix = `${flag}=`;
  return arg.startsWith(prefix) ? arg.slice(prefix.length) : undefined;
}

export function xvfbMissingMessage(xvfbPath: string): string {
  return (
    `Xvfb executable not found or not executable at ${xvfbPath}. ` +
    'Install Xvfb (Arch: pacman -S xorg-server-xvfb; Debian/Ubuntu: apt-get install xvfb), ' +
    'pass --xvfb /path/to/Xvfb, or use --display=wayland on an active Wayland session.'
  );
}

export function waylandMissingMessage(detail: string): string {
  return (
    `Wayland display is unavailable (${detail}). ` +
    'Run inside an active Wayland session with WAYLAND_DISPLAY and a readable/writable socket under XDG_RUNTIME_DIR, ' +
    'or use --display=xvfb with Xvfb installed.'
  );
}

export function validateWaylandDisplayName(raw: string | undefined): {
  socketName: string;
  isAbsolutePath: boolean;
  rawPath: string;
} {
  const value = raw?.trim() ?? '';
  if (!value) throw new Error(waylandMissingMessage('WAYLAND_DISPLAY is not set'));
  if (value.includes('\0') || value.includes('\\')) {
    throw new Error(waylandMissingMessage(`invalid WAYLAND_DISPLAY "${value}"`));
  }
  if (isAbsolute(value)) {
    const segments = value.split('/').filter(Boolean);
    const name = basename(value);
    if (!segments.length || segments.includes('..') || !SAFE_SOCKET_NAME.test(name)) {
      throw new Error(waylandMissingMessage(`invalid WAYLAND_DISPLAY path "${value}"`));
    }
    return { socketName: name, isAbsolutePath: true, rawPath: value };
  }
  if (value === '.' || value === '..' || value.includes('/') || !SAFE_SOCKET_NAME.test(value)) {
    throw new Error(waylandMissingMessage(`invalid WAYLAND_DISPLAY "${value}"`));
  }
  return { socketName: value, isAbsolutePath: false, rawPath: value };
}

async function resolveXvfb(
  xvfbPath: string,
  deps: Required<Pick<SmokeDisplayDeps, 'access' | 'realpath'>>,
): Promise<string> {
  try {
    const target = await deps.realpath(resolve(xvfbPath));
    await deps.access(target, constants.X_OK);
    return target;
  } catch {
    throw new Error(xvfbMissingMessage(xvfbPath));
  }
}

async function resolveWayland(
  env: NodeJS.ProcessEnv,
  deps: Required<SmokeDisplayDeps>,
): Promise<{ waylandDisplay: string; socketPath: string; runtimeDir: string }> {
  const parsed = validateWaylandDisplayName(env.WAYLAND_DISPLAY);
  const uid = deps.getuid();
  const runtimeDir = env.XDG_RUNTIME_DIR?.trim() || (uid !== undefined ? `/run/user/${uid}` : '');
  let candidate: string;
  if (parsed.isAbsolutePath) {
    candidate = parsed.rawPath;
  } else {
    if (!runtimeDir) {
      throw new Error(
        waylandMissingMessage('XDG_RUNTIME_DIR is not set and current UID could not be resolved'),
      );
    }
    candidate = join(runtimeDir, parsed.socketName);
  }
  let resolvedSocket: string;
  try {
    resolvedSocket = await deps.realpath(candidate);
    const stat = await deps.lstat(resolvedSocket);
    if (!stat.isSocket()) {
      throw new Error(waylandMissingMessage(`${resolvedSocket} is not a Unix socket`));
    }
    await deps.access(resolvedSocket, constants.R_OK | constants.W_OK);
  } catch (error) {
    if (error instanceof Error && error.message.startsWith('Wayland display is unavailable')) {
      throw error;
    }
    throw new Error(waylandMissingMessage(`cannot access socket ${candidate}`));
  }
  return {
    waylandDisplay: parsed.socketName,
    socketPath: resolvedSocket,
    runtimeDir: parsed.isAbsolutePath ? resolve(resolvedSocket, '..') : runtimeDir,
  };
}

export async function resolveLinuxSmokeDisplay(options: {
  requested: SmokeDisplayRequest;
  xvfbPath?: string;
  env?: NodeJS.ProcessEnv;
  deps?: SmokeDisplayDeps;
}): Promise<ResolvedSmokeDisplay> {
  const requested = options.requested;
  const xvfbPath = options.xvfbPath ?? '/usr/bin/Xvfb';
  const env = options.env ?? process.env;
  const deps: Required<SmokeDisplayDeps> = {
    access: options.deps?.access ?? access,
    lstat: options.deps?.lstat ?? lstat,
    realpath: options.deps?.realpath ?? realpath,
    getuid:
      options.deps?.getuid ??
      (() => (typeof process.getuid === 'function' ? process.getuid() : undefined)),
  };

  if (requested === 'xvfb') {
    return {
      requested,
      mode: 'xvfb',
      xvfbPath: await resolveXvfb(xvfbPath, deps),
    };
  }
  if (requested === 'wayland') {
    const wayland = await resolveWayland(env, deps);
    return { requested, mode: 'wayland', ...wayland };
  }

  let xvfbError: Error | undefined;
  try {
    return {
      requested,
      mode: 'xvfb',
      xvfbPath: await resolveXvfb(xvfbPath, deps),
    };
  } catch (error) {
    xvfbError = error instanceof Error ? error : new Error(String(error));
  }

  try {
    const wayland = await resolveWayland(env, deps);
    return { requested, mode: 'wayland', ...wayland };
  } catch (waylandError) {
    const waylandDetail =
      waylandError instanceof Error ? waylandError.message : String(waylandError);
    throw new Error(
      `No usable Linux display backend found (display=auto). ` +
        `Xvfb check failed: ${xvfbError.message} ` +
        `Wayland fallback failed: ${waylandDetail}`,
    );
  }
}

export function smokeElectronDisplayArgs(
  mode: SmokeDisplayMode,
  options?: { explicitX11?: boolean },
): string[] {
  if (mode === 'wayland') return ['--ozone-platform=wayland'];
  return options?.explicitX11 ? ['--ozone-platform=x11'] : [];
}

export function smokeElectronDisplayEnv(
  display: { mode: 'xvfb'; xDisplay: string } | { mode: 'wayland'; waylandDisplay: string },
  runtimeDir: string,
): Record<string, string> {
  if (display.mode === 'wayland') {
    return {
      WAYLAND_DISPLAY: display.waylandDisplay,
      XDG_RUNTIME_DIR: runtimeDir,
    };
  }
  return {
    DISPLAY: display.xDisplay,
    XDG_RUNTIME_DIR: runtimeDir,
  };
}

export async function prepareWaylandRuntimeLink(
  runtimeDir: string,
  socketPath: string,
  waylandDisplay: string,
): Promise<string> {
  const socketName = basename(waylandDisplay);
  await mkdir(runtimeDir, { recursive: true, mode: 0o700 });
  await chmod(runtimeDir, 0o700);
  const linkPath = join(runtimeDir, socketName);
  await rm(linkPath, { force: true });
  await symlink(socketPath, linkPath);
  return socketName;
}
