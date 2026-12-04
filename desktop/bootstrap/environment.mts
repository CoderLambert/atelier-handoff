/**
 * @file 解析桌面端运行根目录、数据目录、Chromium Profile 隔离路径、内嵌工具资源及系统代理。
 * @implementation 负责开发态与打包态路径解析、迁移模式临时 Profile 创建与清理注册，以及 Electron 默认会话代理探测。
 * @updated 2026-12-04T15:10:00+08:00
 */
import { app, session } from 'electron';
import { existsSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, isAbsolute, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { rtkRelease } from '#shared/rtk/builtin-rtk.js';
import { parseElectronProxyString } from '#shared/providers/proxy-env.js';

export interface DesktopEnvironment {
  readonly here: string;
  readonly root: string;
  readonly dataDir: string;
  readonly regularProfile: string;
  readonly migrationMode: boolean;
  readonly developmentLauncher: boolean;
  readonly shuntBinary?: string;
  readonly rtkBinary?: string;
}

export function requireAbsolutePath(value: string, name: string): string {
  if (!isAbsolute(value)) throw new Error(`${name} must be an absolute path.`);
  return value;
}

export function bootstrapDesktopEnvironment(entryMetaUrl: string): DesktopEnvironment {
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
    : join(root, 'dist', 'linux', 'atelier', 'resources');
  const shuntCandidate = join(resources, 'shunt', 'shunt');
  const shuntBinary =
    process.platform === 'linux' && !process.env.ATELIER_GATEWAY && existsSync(shuntCandidate)
      ? shuntCandidate
      : undefined;
  // Only the application resource layout selects RTK. Runtime verifies the pinned
  // executable and launcher before enabling the capability; no host PATH fallback.
  const rtkBinary =
    process.platform === rtkRelease.platform && process.arch === rtkRelease.arch
      ? join(resources, rtkRelease.resourcePath)
      : undefined;

  return {
    here,
    root,
    dataDir,
    regularProfile,
    migrationMode,
    developmentLauncher,
    shuntBinary,
    rtkBinary,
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
