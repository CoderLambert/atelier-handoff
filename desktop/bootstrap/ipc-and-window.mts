/**
 * @file 装配桌面端 IPC 通道注册、系统托盘、本地更新监听、开发热重启及运行时浏览器调用桥。
 * @implementation 将主进程偏好、Git、快捷键、浏览器控制器、扩展与消息通道 IPC 统一绑定并返回集中卸载闭包，保持 desktop/main.mts 专注生命周期编排。
 * @updated 2026-12-17T15:10:00+08:00
 */
import { app, powerMonitor, type BrowserWindow } from 'electron';
import type { ChildProcess } from 'node:child_process';
import {
  desktopBrowserCallSchema,
  desktopBrowserCancelSchema,
  desktopBrowserDisposeSchema,
  desktopBrowserPluginPolicySchema,
  desktopBrowserErrorCodeSchema,
  desktopBrowserProtocolVersion,
  desktopBrowserResultSchema,
  type DesktopBrowserResult,
} from '#shared/desktop/browser.js';
import {
  developmentRestartAccepted,
  developmentRestartRequest,
} from '#shared/desktop/development-restart.js';
import { AppError } from '#shared/errors.js';
import type { createBrowserController } from '../browser/controller.mjs';
import type { createBrowserExtensions } from '../browser/extensions.mjs';
import { bindChannelsIpc } from '../channels/channels-ipc.mjs';
import { bindDesktopGit } from '../host/git/ipc.mjs';
import { bindLocalUpdate } from '../host/lifecycle/local-update.mjs';
import type { RuntimeSupervisor } from '../host/lifecycle/runtime.mjs';
import { DesktopTrayController } from '../host/lifecycle/tray.mjs';
import { focusWindow } from '../host/lifecycle/window.mjs';
import type { DesktopUiLanguagePreferences } from '../host/preferences/language.mjs';
import { bindUiLanguage } from '../host/preferences/language-ipc.mjs';
import type { DesktopUiNotificationsPreferences } from '../host/preferences/notifications.mjs';
import { bindUiNotifications } from '../host/preferences/notifications-ipc.mjs';
import type { DesktopUiThemePreferences } from '../host/preferences/theme.mjs';
import { bindUiTheme } from '../host/preferences/theme-ipc.mjs';
import { createTrustedRpcBinder } from '../host/rpc/registry.mjs';
import type { createDesktopShortcuts } from '../shortcuts.mjs';
import type { DesktopChannelsStack } from './channels.mjs';

export type DesktopRuntimeConnection = Awaited<ReturnType<RuntimeSupervisor['start']>>;

export async function handleRuntimeBrowserCall(params: {
  child: ChildProcess;
  value: unknown;
  supervisor: RuntimeSupervisor;
  browser: ReturnType<typeof createBrowserController>;
  isStopping: () => boolean;
}): Promise<void> {
  const { child, value, supervisor, browser, isStopping } = params;
  if (!supervisor.owns(child) || isStopping()) return;
  const cancel = desktopBrowserCancelSchema.safeParse(value);
  if (cancel.success) {
    browser.cancel(cancel.data.id);
    return;
  }
  const policy = desktopBrowserPluginPolicySchema.safeParse(value);
  if (policy.success) {
    browser.setPluginPolicy({
      globalEnabled: policy.data.globalEnabled,
      byProject: policy.data.byProject,
    });
    return;
  }
  const dispose = desktopBrowserDisposeSchema.safeParse(value);
  if (dispose.success) {
    browser.disposeByScope({
      projectId: dispose.data.projectId,
      excludeProjectIds: dispose.data.excludeProjectIds,
    });
    return;
  }
  const request = desktopBrowserCallSchema.safeParse(value);
  if (!request.success) return;
  let result: DesktopBrowserResult;
  const header = {
    type: 'desktop-browser-result',
    protocolVersion: desktopBrowserProtocolVersion,
    id: request.data.id,
  } as const;
  try {
    result = desktopBrowserResultSchema.parse({
      ...header,
      ...(await browser.runTool(request.data)),
    });
  } catch (error) {
    result = desktopBrowserResultSchema.parse({
      ...header,
      error: error instanceof Error ? error.message : '浏览器操作失败。',
      errorCode: desktopBrowserErrorCodeSchema.safeParse(error instanceof AppError && error.code)
        .data,
    });
  }
  if (supervisor.owns(child) && child.connected && !isStopping()) {
    child.send(result, (error) => {
      if (error && !isStopping()) console.error('浏览器响应发送失败。');
    });
  }
}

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

export function bindDesktopIpcAndTray(params: {
  developmentLauncher: boolean;
  getWindow: () => BrowserWindow | undefined;
  getOrigin: () => string | undefined;
  getRuntimeConnection: () => DesktopRuntimeConnection | undefined;
  isStopping: () => boolean;
  uiLanguage: DesktopUiLanguagePreferences;
  uiTheme: DesktopUiThemePreferences;
  uiNotifications: DesktopUiNotificationsPreferences;
  desktopShortcuts: ReturnType<typeof createDesktopShortcuts>;
  browser: ReturnType<typeof createBrowserController>;
  browserExtensions: ReturnType<typeof createBrowserExtensions>;
  channels: DesktopChannelsStack;
  supervisor: RuntimeSupervisor;
  setDesktopTray: (tray: DesktopTrayController | undefined) => void;
  getDesktopTray: () => DesktopTrayController | undefined;
}): () => void {
  const {
    developmentLauncher,
    getWindow,
    getOrigin,
    getRuntimeConnection,
    isStopping,
    uiLanguage,
    uiTheme,
    uiNotifications,
    desktopShortcuts,
    browser,
    browserExtensions,
    channels,
    supervisor,
    setDesktopTray,
    getDesktopTray,
  } = params;

  if (!developmentLauncher) {
    setDesktopTray(
      new DesktopTrayController({
        isMinimizeToTrayEnabled: () => uiNotifications.get().minimizeToTrayOnClose,
        onToggleMinimizeToTray: (enabled) => {
          void uiNotifications
            .set({ ...uiNotifications.get(), minimizeToTrayOnClose: enabled })
            .then(() => getDesktopTray()?.refreshMenu())
            .catch(() => getDesktopTray()?.refreshMenu());
        },
        onShowWindow: () => {
          const win = getWindow();
          if (getOrigin() && win && !win.isDestroyed()) focusWindow(win);
        },
        onQuit: () => app.quit(),
      }),
    );
  }

  const unbindUiLanguage = bindUiLanguage(uiLanguage, getWindow, getRuntimeConnection, isStopping);
  const unbindUiTheme = bindUiTheme(uiTheme, getWindow, getRuntimeConnection, isStopping);
  const unbindUiNotifications = bindUiNotifications(
    uiNotifications,
    getWindow,
    getRuntimeConnection,
    isStopping,
    () => getDesktopTray()?.refreshMenu(),
  );
  const unbindDesktopGit = bindDesktopGit(getWindow, getRuntimeConnection, isStopping);
  const unbindDesktopShortcutIpc = desktopShortcuts.bindIpc();
  const unbindBrowserIpc = browser.bindIpc();
  const bindHostRpc = createTrustedRpcBinder({
    getWindow,
    getConnection: getRuntimeConnection,
    isStopping,
  });
  const unbindBrowserExtensions = browserExtensions.bindIpc(bindHostRpc);
  const unbindSchedulePush = channels.subscribeChannelEvents();
  const unbindChannelsIpc = bindChannelsIpc(channels.channelManager, {
    getWindow,
    isStopping,
    bindRpc: bindHostRpc,
  });
  const onSystemResume = () => supervisor.notifySystemResume();
  powerMonitor.on('resume', onSystemResume);

  return () => {
    getDesktopTray()?.destroy();
    setDesktopTray(undefined);
    powerMonitor.off('resume', onSystemResume);
    unbindUiLanguage();
    unbindUiTheme();
    unbindUiNotifications();
    unbindDesktopGit();
    unbindDesktopShortcutIpc();
    unbindBrowserIpc();
    unbindBrowserExtensions();
    unbindSchedulePush();
    unbindChannelsIpc();
  };
}
