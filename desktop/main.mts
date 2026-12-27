/**
 * @file 管理桌面应用、内置网关及原生操作入口的生命周期。
 * @implementation 保留应用启动、窗口挂载、异常恢复、单实例锁与优雅退出主流程，兼容 macOS 原生菜单、Dock activate 窗口重建与关闭保活。
 * @updated 2026-12-27T05:23:00-08:00
 */
import { app, type BrowserWindow, type Event as ElectronEvent } from 'electron';
import { join } from 'node:path';
import { createDesktopChannelsStack } from './bootstrap/channels.mjs';
import { bootstrapDesktopEnvironment, resolveSystemProxyUrl } from './bootstrap/environment.mjs';
import { bindDesktopIpcAndTray, type DesktopRuntimeConnection } from './bootstrap/ipc-registry.mjs';
import { handleRuntimeBrowserCall } from './bootstrap/runtime-browser-bridge.mjs';
import { bindUpdateAndDevRestart } from './bootstrap/update-lifecycle.mjs';
import { createBrowserController } from './browser/controller.mjs';
import { createBrowserExtensions } from './browser/extensions.mjs';
import { createClipboardActions } from './host/clipboard/ipc.mjs';
import { createNativeFileActions } from './host/files/ipc.mjs';
import { asDesktopHostError, DesktopHostError, desktopI18n } from './host/i18n.mjs';
import { installPlatformApplicationMenu } from './host/lifecycle/app-menu.mjs';
import { ManagedShunt, type ManagedShuntConnection } from './host/lifecycle/managed-shunt.mjs';
import { importWorkspace } from './host/lifecycle/migration.mjs';
import { RuntimeSupervisor } from './host/lifecycle/runtime.mjs';
import type { DesktopTrayController } from './host/lifecycle/tray.mjs';
import {
  bindPairing,
  createWindow,
  focusWindow,
  loadWindow,
  retryRuntime,
} from './host/lifecycle/window.mjs';
import { DesktopUiLanguagePreferences } from './host/preferences/language.mjs';
import { DesktopUiNotificationsPreferences } from './host/preferences/notifications.mjs';
import { DesktopUiThemePreferences } from './host/preferences/theme.mjs';
import { createTrustedSenderPredicate } from './host/rpc/trusted-guard.mjs';
import { createDesktopShortcuts } from './shortcuts.mjs';

const env = bootstrapDesktopEnvironment(import.meta.url);

let origin: string | undefined;
let window: BrowserWindow | undefined;
let runtimeConnection: DesktopRuntimeConnection | undefined;
let stopping = false;
let unbindPairing: (() => void) | undefined;
let unbindShortcutWindow: (() => void) | undefined;
let recovery: Promise<void> | undefined;
let desktopTray: DesktopTrayController | undefined;
let quitting = false;

const windowHost = {
  getWindow: () => window,
  getOrigin: () => origin,
  isStopping: () => stopping,
};
const nativeFiles = createNativeFileActions(
  windowHost.getWindow,
  () => runtimeConnection,
  windowHost.isStopping,
  {
    onDirectoryPicked: async (dirPath) => {
      await supervisor.authorizeLocalPluginDirectory(dirPath);
    },
  },
);
const clipboardActions = createClipboardActions(
  windowHost.getWindow,
  () => runtimeConnection,
  windowHost.isStopping,
);
const desktopShortcuts = createDesktopShortcuts(windowHost);
const browserExtensions = createBrowserExtensions(
  join(env.regularProfile, 'browser-extensions'),
  windowHost.getOrigin,
);
const browser = createBrowserController({
  ...windowHost,
  isTrustedSender: createTrustedSenderPredicate(
    windowHost.getWindow,
    windowHost.getOrigin,
    windowHost.isStopping,
  ),
  onShortcutInput: desktopShortcuts.handleGuestInput,
  attachExtensions: (projectId, target) => browserExtensions.attach(projectId, target),
});

const lifecycle = new AbortController();
const managedShunt = env.shuntBinary ? new ManagedShunt(env.shuntBinary, env.dataDir) : undefined;
const supervisor = new RuntimeSupervisor(
  { packaged: app.isPackaged, root: env.root, dataDir: env.dataDir },
  (child, value) => {
    void handleRuntimeBrowserCall({
      child,
      value,
      supervisor,
      browser,
      isStopping: () => stopping,
    }).catch(() => console.error('浏览器操作失败。'));
  },
  (reason) => {
    void recover(reason);
  },
);

const uiLanguage = new DesktopUiLanguagePreferences(env.regularProfile, (locale) => {
  void desktopI18n.changeLanguage(locale).then(() => desktopTray?.refreshMenu());
});
const uiTheme = new DesktopUiThemePreferences(env.regularProfile);
const uiNotifications = new DesktopUiNotificationsPreferences(env.regularProfile);
const channels = createDesktopChannelsStack({
  root: env.root,
  dataDir: env.dataDir,
  regularProfile: env.regularProfile,
  developmentLauncher: env.developmentLauncher,
  getOrigin: () => origin,
  getRuntimeConnection: () => runtimeConnection,
});

function handleWindowClose(event: ElectronEvent): void {
  if (!desktopTray?.shouldHideOnClose(stopping, quitting)) return;
  event.preventDefault();
  if (window && !window.isDestroyed()) window.hide();
}

function clearRuntimeWindow(): void {
  origin = undefined;
  runtimeConnection = undefined;
  nativeFiles.reset();
  unbindPairing?.();
  unbindPairing = undefined;
  unbindShortcutWindow?.();
  unbindShortcutWindow = undefined;
  browser.reset();
  if (window && !window.isDestroyed()) window.hide();
}

async function attachAndLoadMainWindow(connection: DesktopRuntimeConnection): Promise<void> {
  const owner =
    window && !window.isDestroyed()
      ? window
      : createWindow(
          join(env.here, 'preload.cjs'),
          () => origin,
          uiTheme.get(),
          env.developmentLauncher,
        );
  window = owner;
  owner.removeListener('close', handleWindowClose);
  owner.on('close', handleWindowClose);
  owner.webContents.removeListener('render-process-gone', rendererGone);
  owner.webContents.on('render-process-gone', rendererGone);
  unbindPairing?.();
  unbindPairing = bindPairing(owner, connection.origin, connection.pairing);
  unbindShortcutWindow?.();
  unbindShortcutWindow = desktopShortcuts.attachWindow(owner);
  await loadWindow(owner, connection.origin);
  if (!supervisor.connected || stopping) throw new DesktopHostError('host.failure.disconnected');
  focusWindow(owner);
}

async function start(): Promise<void> {
  if (stopping) return;
  let gateway: ManagedShuntConnection | undefined;
  try {
    gateway = await managedShunt?.start(lifecycle.signal);
  } catch {
    if (!stopping) console.error('内置 Shunt 启动失败。');
  }
  if (stopping) return;
  const systemProxyUrl = await resolveSystemProxyUrl();
  if (stopping) return;
  const connection = await supervisor.start(gateway, systemProxyUrl);
  if (stopping) return;
  runtimeConnection = connection;
  origin = connection.origin;
  await attachAndLoadMainWindow(connection);
  void channels.channelManager.restoreEnabledChannels().catch(() => {
    console.error('[channels] Could not restore enabled channels.');
  });
}

function rendererGone(): void {
  void recover(new DesktopHostError('host.failure.rendererGone'));
}

function recover(reason: DesktopHostError): Promise<void> {
  if (stopping) return Promise.resolve();
  return (recovery ??= (async () => {
    while (!stopping) {
      clearRuntimeWindow();
      await channels.channelManager.stopAll();
      await supervisor.stop();
      if (stopping) return;
      if (!(await retryRuntime(reason, lifecycle.signal))) {
        app.quit();
        return;
      }
      try {
        await start();
        if (origin || stopping) return;
        reason = new DesktopHostError('host.failure.disconnected');
      } catch (error) {
        reason = asDesktopHostError(error);
      }
    }
  })()
    .catch(() => app.quit())
    .finally(() => {
      recovery = undefined;
    }));
}

if (!app.requestSingleInstanceLock()) {
  if (env.developmentLauncher)
    console.warn(
      '[desktop] An Atelier instance is already running. To load this build, quit it completely and run npm run desktop again.',
    );
  app.quit();
} else {
  bindUpdateAndDevRestart({
    regularProfile: env.regularProfile,
    dataDir: env.dataDir,
    migrationMode: env.migrationMode,
    developmentLauncher: env.developmentLauncher,
    getOrigin: () => origin,
    getWindow: () => window,
    isStopping: () => stopping,
    isRecovering: () => Boolean(recovery),
    supervisor,
    browser,
  });
  app.on('second-instance', () => {
    if (origin && window && !window.isDestroyed()) focusWindow(window);
  });
  app.on('activate', () => {
    if (stopping || !origin || !runtimeConnection) return;
    if (window && !window.isDestroyed()) {
      focusWindow(window);
      return;
    }
    void attachAndLoadMainWindow(runtimeConnection).catch((error: unknown) => {
      void recover(asDesktopHostError(error));
    });
  });
  void app
    .whenReady()
    .then(async () => {
      installPlatformApplicationMenu('Atelier');
      await Promise.all([
        uiLanguage.load(),
        uiTheme.load(),
        uiNotifications.load(),
        channels.channelConfigs.load(),
      ]);
      if (!env.migrationMode) {
        await browserExtensions.initialize();
        const unbindAll = bindDesktopIpcAndTray({
          developmentLauncher: env.developmentLauncher,
          getWindow: windowHost.getWindow,
          getOrigin: windowHost.getOrigin,
          getRuntimeConnection: () => runtimeConnection,
          isStopping: windowHost.isStopping,
          uiLanguage,
          uiTheme,
          uiNotifications,
          desktopShortcuts,
          browser,
          browserExtensions,
          channels,
          supervisor,
          setDesktopTray: (tray) => {
            desktopTray = tray;
          },
          getDesktopTray: () => desktopTray,
        });
        app.once('will-quit', unbindAll);
        await start();
        return;
      }
      if (
        await importWorkspace({
          runtimeRoot: env.root,
          dataDir: env.dataDir,
          packaged: app.isPackaged,
          signal: lifecycle.signal,
        })
      ) {
        app.relaunch({ args: process.argv.slice(1).filter((arg) => arg !== '--import-data') });
      }
      app.quit();
    })
    .catch((error: unknown) => {
      if (env.migrationMode) {
        console.error('无法打开工作台迁入向导。');
        app.quit();
        return;
      }
      void recover(asDesktopHostError(error));
    });
}

app.on('window-all-closed', () => {
  if (process.platform === 'darwin' && !stopping && !quitting) return;
  if (desktopTray?.shouldKeepAliveOnAllClosed(stopping, quitting)) return;
  app.quit();
});

app.on('before-quit', (event) => {
  if (quitting) return;
  event.preventDefault();
  if (stopping) return;
  stopping = true;
  clipboardActions.unregister();
  nativeFiles.unbind();
  desktopTray?.destroy();
  desktopTray = undefined;
  lifecycle.abort();
  if (env.developmentLauncher && window && !window.isDestroyed())
    window.webContents.session.flushStorageData();
  clearRuntimeWindow();
  void channels.channelManager
    .stopAll()
    .catch((error: unknown) => {
      console.error('[channels] Failed to stop channels cleanly:', error);
    })
    .finally(() => supervisor.stop())
    .finally(() => managedShunt?.stop())
    .finally(() => {
      quitting = true;
      app.quit();
    });
});
