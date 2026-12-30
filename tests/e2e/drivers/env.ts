/**
 * @file 构造双模式 E2E 的纯净隔离环境信封、Chromium 探测与子进程优雅回收工具。
 * @implementation 在独立临时目录中派生 HOME、XDG_* 与 ATELIER_DATA_DIR，剥离宿主 shell 注入变量，并优先使用 Playwright 托管 Chromium / Headless Shell，缺失时回退系统 Chromium 二进制。
 * @updated 2026-12-30T15:25:00+08:00
 */
import type { ChildProcess } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

export const REPO_ROOT = fileURLToPath(new URL('../../../', import.meta.url));

const SYSTEM_CHROMIUM_CANDIDATES: readonly string[] = [
  '/usr/bin/chromium',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium-browser',
];

function hasPlaywrightManagedChromium(): boolean {
  try {
    const managedPath = chromium.executablePath();
    if (managedPath && existsSync(managedPath)) {
      return true;
    }
  } catch {
    // Ignore and inspect Playwright browser cache directly for headless shell.
  }

  const browsersRoot =
    process.env.PLAYWRIGHT_BROWSERS_PATH ?? join(homedir(), '.cache', 'ms-playwright');
  if (!existsSync(browsersRoot)) {
    return false;
  }

  try {
    const entries = readdirSync(browsersRoot);
    return entries.some(
      (entry) => entry.startsWith('chromium_headless_shell-') || entry.startsWith('chromium-'),
    );
  } catch {
    return false;
  }
}

export function resolveChromiumExecutable(): string | undefined {
  const explicitPath = process.env.CHROMIUM_PATH;
  if (explicitPath && existsSync(explicitPath)) {
    return explicitPath;
  }

  if (hasPlaywrightManagedChromium()) {
    return undefined;
  }

  for (const candidate of SYSTEM_CHROMIUM_CANDIDATES) {
    if (existsSync(candidate)) {
      return candidate;
    }
  }
  return undefined;
}

export interface IsolatedEnvResult {
  readonly dataDir: string;
  readonly homeDir: string;
  readonly env: NodeJS.ProcessEnv;
}

export async function createIsolatedRuntimeEnv(
  tmpRoot: string,
  mockGatewayOrigin: string,
): Promise<IsolatedEnvResult> {
  const dataDir = join(tmpRoot, 'data');
  const homeDir = join(tmpRoot, 'home');
  const xdgConfigHome = join(tmpRoot, 'xdg-config');
  const xdgDataHome = join(tmpRoot, 'xdg-data');
  const xdgCacheHome = join(tmpRoot, 'xdg-cache');

  await Promise.all([
    mkdir(dataDir, { recursive: true, mode: 0o700 }),
    mkdir(homeDir, { recursive: true, mode: 0o700 }),
    mkdir(xdgConfigHome, { recursive: true, mode: 0o700 }),
    mkdir(xdgDataHome, { recursive: true, mode: 0o700 }),
    mkdir(xdgCacheHome, { recursive: true, mode: 0o700 }),
  ]);

  if (process.platform !== 'win32') {
    await writeFile(join(homeDir, '.zshrc'), '', 'utf8');
  }

  const env: NodeJS.ProcessEnv = { ...process.env };
  delete env.BASH_ENV;
  delete env.ENV;
  delete env.ATELIER_DESKTOP_BROWSER;
  delete env.ATELIER_MANAGED_GATEWAY;
  delete env.ATELIER_MANAGED_GATEWAY_TOKEN;
  delete env.ATELIER_MANAGED_GATEWAY_ROUTE_ID;

  env.ATELIER_DATA_DIR = dataDir;
  env.ATELIER_PORT = '0';
  env.ATELIER_ENABLE_LOCAL_PLUGINS = '1';
  env.ATELIER_MODELS_DEV_DISABLED = '1';
  env.ATELIER_GATEWAY = mockGatewayOrigin;
  env.ATELIER_GATEWAY_TOKEN = 'e2e-fixture';
  env.ATELIER_NATIVE_EXECUTION = '0';

  if (process.platform !== 'win32') {
    env.HOME = homeDir;
    env.XDG_CONFIG_HOME = xdgConfigHome;
    env.XDG_DATA_HOME = xdgDataHome;
    env.XDG_CACHE_HOME = xdgCacheHome;
  }

  return { dataDir, homeDir, env };
}

export async function terminateChildProcess(child: ChildProcess, graceMs = 2_000): Promise<void> {
  if (child.exitCode !== null || child.signalCode !== null) return;
  child.kill('SIGTERM');
  await new Promise<void>((resolveExit) => {
    const killTimer = setTimeout(() => {
      if (child.exitCode === null && child.signalCode === null) {
        child.kill('SIGKILL');
      }
      resolveExit();
    }, graceMs);
    child.once('exit', () => {
      clearTimeout(killTimer);
      resolveExit();
    });
  });
}
