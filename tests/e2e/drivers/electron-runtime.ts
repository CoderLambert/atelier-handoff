/**
 * @file 实现方式 B（Electron 45 Ozone 无头桌面壳）可用性探测与隔离启动驱动。
 * @implementation 检测本地 Electron 二进制与 dist/desktop 产物，默认在 Linux 下以 --ozone-platform=headless 静默启动，支持在独立目录内启动前播种与单独设置迁移等待上限，销毁时回收 Electron 应用、mock 网关与临时目录。
 * @updated 2027-01-01T16:58:00+08:00
 */
import { existsSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { _electron } from '@playwright/test';
import type { ElectronAvailability, RuntimeHandle } from '#e2e/contracts/runtime.js';
import { createIsolatedRuntimeEnv, REPO_ROOT } from '#e2e/drivers/env.js';
import { startMockGateway } from '#e2e/drivers/mock-gateway.js';

const DESKTOP_MAIN_ENTRY = join(REPO_ROOT, 'dist', 'desktop', 'main.mjs');
const DESKTOP_PRELOAD_ENTRY = join(REPO_ROOT, 'dist', 'desktop', 'preload.cjs');
const WINDOW_READY_TIMEOUT_MS = 25_000;

function resolveElectronBinaryPath(): string {
  if (process.platform === 'darwin') {
    return join(
      REPO_ROOT,
      'node_modules',
      'electron',
      'dist',
      'Electron.app',
      'Contents',
      'MacOS',
      'Electron',
    );
  }
  if (process.platform === 'win32') {
    return join(REPO_ROOT, 'node_modules', 'electron', 'dist', 'electron.exe');
  }
  return join(REPO_ROOT, 'node_modules', 'electron', 'dist', 'electron');
}

export function probeElectronAvailability(): ElectronAvailability {
  const executablePath = resolveElectronBinaryPath();
  if (!existsSync(executablePath)) {
    return {
      available: false,
      reason: `Electron binary not found at ${executablePath} (sandbox or headless environment without desktop Electron runtime).`,
    };
  }
  if (!existsSync(DESKTOP_MAIN_ENTRY) || !existsSync(DESKTOP_PRELOAD_ENTRY)) {
    return {
      available: false,
      reason:
        'Desktop bundle missing (dist/desktop/main.mjs or preload.cjs); run "npm run build:desktop" first.',
    };
  }
  return { available: true, executablePath };
}

export async function startElectronRuntime(
  seed?: (paths: { dataDir: string; tmpRoot: string }) => Promise<void>,
  firstWindowTimeoutMs = WINDOW_READY_TIMEOUT_MS,
): Promise<RuntimeHandle> {
  const probe = probeElectronAvailability();
  if (!probe.available || !probe.executablePath) {
    throw new Error(probe.reason ?? 'Electron runtime is unavailable.');
  }

  const tmpRoot = await mkdtemp(join(tmpdir(), 'atelier-e2e-desktop-'));
  const mockGateway = await startMockGateway();

  try {
    const { dataDir, env } = await createIsolatedRuntimeEnv(tmpRoot, mockGateway.origin);
    await seed?.({ dataDir, tmpRoot });
    const launchArgs: string[] = [DESKTOP_MAIN_ENTRY];

    if (process.platform === 'linux' && process.env.ATELIER_E2E_DISPLAY !== 'headed') {
      launchArgs.push(
        '--ozone-platform=headless',
        '--ozone-override-screen-size=1440,900',
        '--disable-gpu',
        '--no-sandbox',
      );
    }

    const electronApp = await _electron.launch({
      executablePath: probe.executablePath,
      args: launchArgs,
      cwd: REPO_ROOT,
      env: Object.fromEntries(
        Object.entries(env).filter(
          (entry): entry is [string, string] => typeof entry[1] === 'string',
        ),
      ),
    });

    try {
      const initialPage = await electronApp.firstWindow({ timeout: firstWindowTimeoutMs });
      await initialPage.waitForURL(/^http:\/\/127\.0\.0\.1:\d+/, {
        timeout: WINDOW_READY_TIMEOUT_MS,
      });
      const origin = new URL(initialPage.url()).origin;

      let closed = false;
      return {
        mode: 'desktop',
        origin,
        dataDir,
        tmpRoot,
        mockGateway,
        electronApp,
        initialPage,
        async close() {
          if (closed) return;
          closed = true;
          try {
            await electronApp.close();
          } finally {
            await mockGateway.close();
            await rm(tmpRoot, { recursive: true, force: true });
          }
        },
      };
    } catch (error) {
      await electronApp.close();
      throw error;
    }
  } catch (error) {
    await mockGateway.close();
    await rm(tmpRoot, { recursive: true, force: true });
    throw error;
  }
}
