/**
 * @file 绑定桌面端 Linux 打包态本地更新与开发态热重启生命周期。
 * @implementation 在窗口就绪且浏览器未占用时响应本地更新触发或开发启动器重启请求并优雅退出。
 * @updated 2026-12-26T10:10:00-06:00
 */
import { app, type BrowserWindow } from 'electron';
import {
  developmentRestartAccepted,
  developmentRestartRequest,
} from '#shared/desktop/development-restart.js';
import type { createBrowserController } from '../browser/controller.mjs';
import { bindLocalUpdate } from '../host/lifecycle/local-update.mjs';
import type { RuntimeSupervisor } from '../host/lifecycle/runtime.mjs';

export function bindUpdateAndDevRestart(params: {
  regularProfile: string;
  dataDir: string;
  migrationMode: boolean;
  developmentLauncher: boolean;
  getOrigin: () => string | undefined;
  getWindow: () => BrowserWindow | undefined;
  isStopping: () => boolean;
  isRecovering: () => boolean;
  supervisor: RuntimeSupervisor;
  browser: ReturnType<typeof createBrowserController>;
}): void {
  const {
    regularProfile,
    dataDir,
    migrationMode,
    developmentLauncher,
    getOrigin,
    getWindow,
    isStopping,
    isRecovering,
    supervisor,
    browser,
  } = params;

  if (app.isPackaged && process.platform === 'linux' && !migrationMode) {
    const closeUpdate = bindLocalUpdate({
      profile: regularProfile,
      data: dataDir,
      ready: () => {
        const win = getWindow();
        return Boolean(
          getOrigin() &&
          win &&
          !win.isDestroyed() &&
          !win.webContents.isLoadingMainFrame() &&
          supervisor.connected &&
          !isStopping() &&
          !isRecovering(),
        );
      },
      browserBusy: browser.blocksDevelopmentRestart,
      reserve: () => supervisor.prepareDevelopmentRestart(),
      quit: () => app.quit(),
    });
    app.once('will-quit', closeUpdate);
  }

  if (developmentLauncher && process.send) {
    let checking = false;
    process.on('message', (input: unknown) => {
      if (
        !developmentRestartRequest.safeParse(input).success ||
        !getOrigin() ||
        isStopping() ||
        checking ||
        browser.blocksDevelopmentRestart()
      ) {
        return;
      }
      checking = true;
      void supervisor.prepareDevelopmentRestart().then((ready) => {
        checking = false;
        const origin = getOrigin();
        if (!ready || !origin || isStopping()) return;
        const message = developmentRestartAccepted.parse({
          type: 'atelier-dev:restarting',
          port: Number(new URL(origin).port),
        });
        if (process.connected) process.send?.(message, () => app.quit());
        else app.quit();
      });
    });
  }
}
