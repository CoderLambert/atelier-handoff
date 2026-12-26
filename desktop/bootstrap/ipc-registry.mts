/**
 * @file 注册桌面端主进程 IPC 通道、系统托盘与唤醒监听并返回集中卸载闭包。
 * @implementation 统一装配语言/主题/通知偏好、Git、快捷键、浏览器控制器、扩展与消息通道 IPC。
 * @updated 2026-12-26T10:10:00-06:00
 */
import { app, powerMonitor, type BrowserWindow } from 'electron';
import type { createBrowserController } from '../browser/controller.mjs';
import type { createBrowserExtensions } from '../browser/extensions.mjs';
import { bindChannelsIpc } from '../channels/channels-ipc.mjs';
import { bindDesktopGit } from '../host/git/ipc.mjs';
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
