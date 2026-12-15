/**
 * @file 解析桌面端运行根目录、数据目录、Chromium Profile 隔离路径、三端宿主环境补全及系统代理。
 * @implementation 负责开发态与打包态路径解析、macOS login-shell PATH 补全、Windows Git Bash 注入、Linux Wayland/Vulkan 与 GPU 光栅化避坑开关及 AppUserModelId 设置。
 * @updated 2026-12-15T22:59:00+08:00
 */
import { app, session } from 'electron';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, isAbsolute, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseElectronProxyString } from '#shared/providers/proxy-env.js';
import { hydrateWindowsGitBashEnv } from './windows-git-bash.mjs';

export interface DesktopEnvironment {
  readonly here: string;
  readonly root: string;
  readonly dataDir: string;
  readonly regularProfile: string;
  readonly migrationMode: boolean;
  readonly developmentLauncher: boolean;
  readonly shuntBinary?: string;
}

const MACOS_ENV_MARKER = '__ATELIER_LOGIN_ENV__';
const MACOS_ENV_ALLOWLIST = new Set([
  'PATH',
  'LANG',
  'LC_ALL',
  'HTTP_PROXY',
  'HTTPS_PROXY',
  'ALL_PROXY',
  'NO_PROXY',
  'http_proxy',
  'https_proxy',
  'all_proxy',
  'no_proxy',
]);

export function hydrateMacOsLoginShellEnv(
  env: NodeJS.ProcessEnv = process.env,
  packaged: boolean = app.isPackaged,
): void {
  if (process.platform !== 'darwin') return;
  const currentPath = env.PATH ?? '';
  const hasUserBins =
    currentPath.includes('/opt/homebrew/bin') || currentPath.includes('/usr/local/bin');
  if (!packaged && hasUserBins) return;

  const shell = env.SHELL && isAbsolute(env.SHELL) ? env.SHELL : '/bin/zsh';
  try {
    const result = spawnSync(shell, ['-ilc', `printf "${MACOS_ENV_MARKER}"; env -0`], {
      encoding: 'utf8',
      timeout: 3000,
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    if (result.status === 0 && typeof result.stdout === 'string') {
      const markerIdx = result.stdout.indexOf(MACOS_ENV_MARKER);
      if (markerIdx >= 0) {
        const payload = result.stdout.slice(markerIdx + MACOS_ENV_MARKER.length);
        for (const entry of payload.split('\0')) {
          const eq = entry.indexOf('=');
          if (eq <= 0) continue;
          const key = entry.slice(0, eq);
          const value = entry.slice(eq + 1);
          if (MACOS_ENV_ALLOWLIST.has(key) && value) {
            env[key] = value;
          }
        }
        return;
      }
    }
  } catch {
    // Fall back to standard Homebrew/local paths without blocking startup.
  }
  const fallback = ['/opt/homebrew/bin', '/usr/local/bin', currentPath].filter(Boolean);
  env.PATH = [...new Set(fallback.join(':').split(':').filter(Boolean))].join(':');
}

function appendDisabledFeatures(features: readonly string[]): void {
  const existing = app.commandLine
    .getSwitchValue('disable-features')
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
  const merged = [...new Set([...existing, ...features])];
  if (merged.length > 0) {
    app.commandLine.appendSwitch('disable-features', merged.join(','));
  }
}

export function configureDesktopRenderingWorkarounds(
  env: NodeJS.ProcessEnv = process.env,
  platform: NodeJS.Platform = process.platform,
): void {
  if (env.ATELIER_DISABLE_HARDWARE_ACCELERATION === '1') {
    app.disableHardwareAcceleration();
    return;
  }
  if (platform !== 'linux') return;

  // On Linux Wayland, Chromium's WaylandSurfaceFactory rejects Vulkan (wayland_surface_factory.cc),
  // causing startup errors and unstable GPU surface initialization. Explicitly disable Vulkan
  // features and route WebGPU to OpenGL ES so Wayland stays on the stable ANGLE/OpenGL path.
  const onWayland =
    app.commandLine.getSwitchValue('ozone-platform') === 'wayland' || Boolean(env.WAYLAND_DISPLAY);
  if (onWayland && env.ATELIER_ENABLE_VULKAN !== '1') {
    appendDisabledFeatures(['Vulkan', 'DefaultANGLEVulkan', 'VulkanFromANGLE']);
    if (!app.commandLine.hasSwitch('use-webgpu-adapter')) {
      app.commandLine.appendSwitch('use-webgpu-adapter', 'opengles');
    }
  }

  // Linux Electron/Chromium GPU tile rasterization frequently drops tiles on scroll containers
  // with sticky layers during view switches; falling back to CPU Skia rasterization keeps GPU
  // compositing intact while eliminating blank-tile artifacts. See docs/electron-pitfalls.md.
  if (env.ATELIER_ENABLE_GPU_RASTERIZATION !== '1') {
    app.commandLine.appendSwitch('disable-gpu-rasterization');
  }
}

export function requireAbsolutePath(value: string, name: string): string {
  if (!isAbsolute(value)) throw new Error(`${name} must be an absolute path.`);
  return value;
}

export function bootstrapDesktopEnvironment(entryMetaUrl: string): DesktopEnvironment {
  configureDesktopRenderingWorkarounds();

  if (process.platform === 'darwin') {
    hydrateMacOsLoginShellEnv(process.env, app.isPackaged);
  } else if (process.platform === 'win32') {
    app.setAppUserModelId('app.atelier.desktop');
    hydrateWindowsGitBashEnv(process.env);
  }

  const here = dirname(fileURLToPath(entryMetaUrl));
  const developmentLauncher = !app.isPackaged && process.env.ATELIER_DEV_LAUNCH === '1';
  // The development bundle lives in dist/desktop; source execution lives in desktop.
  const root = app.isPackaged
    ? join(process.resourcesPath, 'runtime')
    : fileURLToPath(new URL(entryMetaUrl.endsWith('.mts') ? '../' : '../../', entryMetaUrl));
  const dataHome = process.env.XDG_DATA_HOME;
  const packagedData = join(
    process.platform === 'linux'
      ? dataHome && isAbsolute(dataHome)
        ? dataHome
        : join(homedir(), '.local/share')
      : app.getPath('appData'),
    'atelier',
  );
  const dataDir = process.env.ATELIER_DATA_DIR
    ? requireAbsolutePath(process.env.ATELIER_DATA_DIR, 'ATELIER_DATA_DIR')
    : app.isPackaged
      ? packagedData
      : join(root, '.data');

  app.setName('atelier');
  // Set the profile before taking the lock: packaged and development instances must
  // not share Chromium partitions, and disposable smoke profiles must stay isolated.
  const requestedProfile = app.commandLine.getSwitchValue('user-data-dir');
  const migrationMode = app.commandLine.hasSwitch('import-data');
  // The wizard reads the destination profile's language without opening its Chromium data.
  const regularProfile = requestedProfile
    ? requireAbsolutePath(requestedProfile, '--user-data-dir')
    : app.isPackaged || process.env.ATELIER_DATA_DIR
      ? join(dataDir, 'desktop-profile')
      : app.getPath('userData');
  const temporaryProfile = migrationMode
    ? mkdtempSync(join(app.getPath('temp'), 'atelier-migration-profile-'))
    : undefined;
  if (temporaryProfile || requestedProfile || app.isPackaged || process.env.ATELIER_DATA_DIR) {
    const profile = temporaryProfile ?? regularProfile;
    mkdirSync(profile, { recursive: true, mode: 0o700 });
    app.setPath('userData', profile);
    app.setPath('sessionData', profile);
  }
  if (temporaryProfile) {
    app.once('will-quit', () => rmSync(temporaryProfile, { recursive: true, force: true }));
  }

  const resources = app.isPackaged
    ? process.resourcesPath
    : join(root, 'dist', process.platform, 'atelier', 'resources');
  const shuntCandidate = join(resources, 'shunt', 'shunt');
  const shuntBinary =
    process.platform === 'linux' && !process.env.ATELIER_GATEWAY && existsSync(shuntCandidate)
      ? shuntCandidate
      : undefined;

  return {
    here,
    root,
    dataDir,
    regularProfile,
    migrationMode,
    developmentLauncher,
    shuntBinary,
  };
}

export async function resolveSystemProxyUrl(): Promise<string | undefined> {
  if (
    process.env.HTTPS_PROXY?.trim() ||
    process.env.https_proxy?.trim() ||
    process.env.HTTP_PROXY?.trim() ||
    process.env.http_proxy?.trim() ||
    process.env.ALL_PROXY?.trim() ||
    process.env.all_proxy?.trim()
  ) {
    return undefined;
  }
  try {
    const resolved = await Promise.race([
      session.defaultSession.resolveProxy('https://generativelanguage.googleapis.com'),
      new Promise<string>((resolve) => setTimeout(() => resolve('DIRECT'), 1000)),
    ]);
    return parseElectronProxyString(resolved);
  } catch {
    return undefined;
  }
}
