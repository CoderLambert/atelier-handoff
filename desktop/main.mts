/**
 * @file 管理桌面应用、内置网关及原生操作入口的生命周期。
 * @implementation 装配可信窗口、运行时、网关与消息通道，将通道凭证和 Telegram 传输交给桌面服务。
 * @updated 2026-12-02T22:45:00-06:00
 */
import {
  app,
  net,
  powerMonitor,
  safeStorage,
  session,
  type BrowserWindow,
  type Event as ElectronEvent,
} from 'electron';
import type { ChildProcess } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { importWorkspace } from './host/lifecycle/migration.mjs';
import { createNativeFileActions } from './host/files/ipc.mjs';
import { createClipboardActions } from './host/clipboard/ipc.mjs';
import { fileURLToPath } from 'node:url';
import { dirname, isAbsolute, join } from 'node:path';
import { RuntimeSupervisor } from './host/lifecycle/runtime.mjs';
import { rtkRelease } from '../shared/builtin-rtk.js';
import { parseElectronProxyString } from '../shared/proxy-env.js';
import { ManagedShunt, type ManagedShuntConnection } from './host/lifecycle/managed-shunt.mjs';
import {
  bindPairing,
  createWindow,
  focusWindow,
  loadWindow,
  retryRuntime,
} from './host/lifecycle/window.mjs';
import { homedir } from 'node:os';
import { createBrowserController } from './browser/controller.mjs';
import { createBrowserExtensions } from './browser/extensions.mjs';
import { createDesktopShortcuts } from './shortcuts.mjs';
import {
  desktopBrowserCallSchema,
  desktopBrowserCancelSchema,
  desktopBrowserErrorCodeSchema,
  desktopBrowserProtocolVersion,
  desktopBrowserResultSchema,
  type DesktopBrowserResult,
} from '../shared/desktop-browser.js';
import { AppError } from '../shared/errors.js';
import { DesktopUiLanguagePreferences } from './host/preferences/language.mjs';
import { bindUiLanguage } from './host/preferences/language-ipc.mjs';
import { DesktopUiThemePreferences } from './host/preferences/theme.mjs';
import { bindUiTheme } from './host/preferences/theme-ipc.mjs';
import { DesktopUiNotificationsPreferences } from './host/preferences/notifications.mjs';
import { bindUiNotifications } from './host/preferences/notifications-ipc.mjs';
import { bindDesktopGit } from './host/git/ipc.mjs';
import { createTrustedSenderPredicate } from './host/rpc/trusted-guard.mjs';
import { createTrustedRpcBinder } from './host/rpc/registry.mjs';
import { asDesktopHostError, DesktopHostError, desktopI18n, desktopT } from './host/i18n.mjs';
import {
  developmentRestartAccepted,
  developmentRestartRequest,
} from '../shared/desktop-development-restart.js';
import { DesktopTrayController } from './host/lifecycle/tray.mjs';
import { bindLocalUpdate } from './host/lifecycle/local-update.mjs';
import { ChannelSecretStore } from './channels/secret-store.mjs';
import { createDesktopCredentialStore } from './host/credential-store.mjs';
import { ChannelConfigStore } from './channels/config-store.mjs';
import { ChannelManager } from './channels/channel-manager.mjs';
import { buildAlertActionButtons } from './channels/telegram/schedule-commands.mjs';
import { TelegramAdapter } from './channels/telegram/adapter.mjs';
import { bindChannelsIpc } from './channels/channels-ipc.mjs';
import { ChannelServerClient } from './channels/server-client.mjs';
import { PairingGuard } from './channels/pairing-guard.mjs';
import { SessionRouter } from './channels/session-router.mjs';
import { TelegramMobileApprovals } from './channels/telegram/mobile-approvals.mjs';
import { createRemoteRebuildController, isAtelierSourceDir } from './channels/remote-rebuild.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const developmentLauncher = !app.isPackaged && process.env.ATELIER_DEV_LAUNCH === '1';
// The development bundle lives in dist/desktop; source execution lives in desktop.
const root = app.isPackaged
  ? join(process.resourcesPath, 'runtime')
  : fileURLToPath(new URL(import.meta.url.endsWith('.mts') ? '../' : '../../', import.meta.url));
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

let origin: string | undefined;
let window: BrowserWindow | undefined;
let runtimeConnection: Awaited<ReturnType<RuntimeSupervisor['start']>> | undefined;
let stopping = false;
const windowHost = {
  getWindow: () => window,
  getOrigin: () => origin,
  isStopping: () => stopping,
};
const nativeFiles = createNativeFileActions(
  windowHost.getWindow,
  () => runtimeConnection,
  windowHost.isStopping,
);
const clipboardActions = createClipboardActions(
  windowHost.getWindow,
  () => runtimeConnection,
  windowHost.isStopping,
);
const desktopShortcuts = createDesktopShortcuts(windowHost);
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

function requireAbsolutePath(value: string, name: string): string {
  if (!isAbsolute(value)) throw new Error(`${name} must be an absolute path.`);
  return value;
}

async function handleBrowserCall(child: ChildProcess, value: unknown): Promise<void> {
  if (!supervisor.owns(child) || stopping) return;
  const cancel = desktopBrowserCancelSchema.safeParse(value);
  if (cancel.success) {
    browser.cancel(cancel.data.id);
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
  if (supervisor.owns(child) && child.connected && !stopping)
    child.send(result, (error) => {
      if (error && !stopping) console.error('浏览器响应发送失败。');
    });
}

const lifecycle = new AbortController();
const resources = app.isPackaged
  ? process.resourcesPath
  : join(root, 'dist', 'linux', 'atelier', 'resources');
const shuntBinary = join(resources, 'shunt', 'shunt');
// Only the application resource layout selects RTK. Runtime verifies the pinned
// executable and launcher before enabling the capability; no host PATH fallback.
const rtkBinary =
  process.platform === rtkRelease.platform && process.arch === rtkRelease.arch
    ? join(resources, rtkRelease.resourcePath)
    : undefined;
const managedShunt =
  process.platform === 'linux' && !process.env.ATELIER_GATEWAY && existsSync(shuntBinary)
    ? new ManagedShunt(shuntBinary, dataDir)
    : undefined;
let unbindPairing: (() => void) | undefined;
let unbindShortcutWindow: (() => void) | undefined;
let recovery: Promise<void> | undefined;
let desktopTray: DesktopTrayController | undefined;
let quitting = false;
const supervisor = new RuntimeSupervisor(
  { packaged: app.isPackaged, root, dataDir, rtkBinary },
  (child, value) => {
    void handleBrowserCall(child, value).catch(() => console.error('浏览器操作失败。'));
  },
  (reason) => {
    void recover(reason);
  },
);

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

async function resolveSystemProxyUrl(): Promise<string | undefined> {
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
  const owner =
    window && !window.isDestroyed()
      ? window
      : createWindow(join(here, 'preload.cjs'), () => origin, uiTheme.get(), developmentLauncher);
  window = owner;
  owner.removeListener('close', handleWindowClose);
  owner.on('close', handleWindowClose);
  owner.webContents.removeListener('render-process-gone', rendererGone);
  owner.webContents.on('render-process-gone', rendererGone);
  unbindPairing = bindPairing(owner, origin, connection.pairing);
  unbindShortcutWindow = desktopShortcuts.attachWindow(owner);
  await loadWindow(owner, origin);
  if (!supervisor.connected || stopping) throw new DesktopHostError('host.failure.disconnected');
  focusWindow(owner);
  void channelManager.restoreEnabledChannels().catch(() => {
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
      await channelManager.stopAll();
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
if (temporaryProfile)
  app.once('will-quit', () => rmSync(temporaryProfile, { recursive: true, force: true }));
const browserExtensions = createBrowserExtensions(
  join(regularProfile, 'browser-extensions'),
  windowHost.getOrigin,
);
const uiLanguage = new DesktopUiLanguagePreferences(regularProfile, (locale) => {
  void desktopI18n.changeLanguage(locale).then(() => desktopTray?.refreshMenu());
});
const uiTheme = new DesktopUiThemePreferences(regularProfile);
const uiNotifications = new DesktopUiNotificationsPreferences(regularProfile);
const channelSecrets = new ChannelSecretStore(
  regularProfile,
  createDesktopCredentialStore(root, regularProfile),
  async (ciphertext) => (await safeStorage.decryptStringAsync(ciphertext)).result,
);
const channelConfigs = new ChannelConfigStore(regularProfile);
const channelServerClient = new ChannelServerClient(
  () => runtimeConnection,
  () => desktopI18n.resolvedLanguage,
);
const channelPairingGuard = new PairingGuard(channelServerClient);
const channelSessionRouter = new SessionRouter(channelServerClient, desktopT);
const channelMobileApprovals = new TelegramMobileApprovals(channelServerClient, desktopT);
const telegramAdapter = new TelegramAdapter({
  lifecycle: channelServerClient,
  showApprovals: async (identity, signal) => {
    for (const { sourceId, ...request } of await channelServerClient.listTelegramApprovals(
      identity,
    )) {
      if (signal.aborted) return;
      await channelMobileApprovals
        .showRequest(
          request,
          telegramAdapter,
          () => channelServerClient.claimTelegramApproval(identity, sourceId, request.permissionId),
          signal,
        )
        .catch((error: unknown) => {
          console.warn('[channels] Failed to deliver mobile approval:', error);
        });
    }
    for (const alert of await channelServerClient
      .listTelegramScheduleAlerts(identity)
      .catch(() => [])) {
      if (signal.aborted) return;
      try {
        await telegramAdapter.sendTaskChoices(
          alert.chatId,
          alert.text,
          buildAlertActionButtons(alert.taskId),
        );
        await channelServerClient.ackTelegramScheduleAlert(identity, alert.id);
      } catch {
        // Retry on next delivery cycle.
      }
    }
  },
  translate: (key, values, locale) =>
    (locale ? desktopI18n.getFixedT(locale, 'desktop') : desktopT)(key, {
      code: values?.code ?? '',
    }),
  fetch: (input, init) =>
    net.fetch(input instanceof URL ? input.href : input, {
      ...init,
      credentials: 'omit',
      redirect: 'error',
    }),
});

const remoteRebuild = createRemoteRebuildController({
  packaged: app.isPackaged,
  receiptDir: dataDir,
  resolveSourceDir: async () => {
    const explicit = process.env.ATELIER_SOURCE_DIR?.trim();
    if (explicit && (await isAtelierSourceDir(explicit))) return explicit;
    if (!app.isPackaged && (await isAtelierSourceDir(root))) return root;
    try {
      const projects = await channelServerClient.listChannelProjects();
      for (const project of projects) {
        if (await isAtelierSourceDir(project.path)) return project.path;
      }
    } catch {
      // Ignore bootstrap lookup errors; caller reports missing source directory.
    }
    return undefined;
  },
  send: async (chatId, text) => {
    await telegramAdapter.send(chatId, text);
  },
  restart: async () => {
    if (developmentLauncher && process.send && origin) {
      const message = developmentRestartAccepted.parse({
        type: 'atelier-dev:restarting',
        port: Number(new URL(origin).port),
      });
      if (process.connected) {
        process.send(message, () => app.quit());
        return;
      }
    }
    app.relaunch();
    app.quit();
  },
});

channelSessionRouter.setRunHooks({
  stopActiveRun: async (channel, chatId) => {
    const binding = (await channelServerClient.listBindings(channel)).find(
      (item) => item.chatId === chatId,
    );
    return binding
      ? telegramAdapter.stopCurrent({ channel, chatId, bindingId: binding.id })
      : false;
  },
  triggerRebuild: (_channel, chatId) => remoteRebuild.trigger(chatId),
});

telegramAdapter.onStatusChange((status) => {
  if (status.state === 'connected') {
    void remoteRebuild.notifyOnlineIfPending();
  }
});
const channelManager = new ChannelManager(channelSecrets, channelConfigs, {
  pairingGuard: channelPairingGuard,
  sessionRouter: channelSessionRouter,
  translate: desktopT,
  mobileApprovals: channelMobileApprovals,
});
channelManager.registerAdapter(telegramAdapter);

if (!app.requestSingleInstanceLock()) {
  if (developmentLauncher)
    console.warn(
      '[desktop] An Atelier instance is already running. To load this build, quit it completely and run npm run desktop again.',
    );
  app.quit();
} else {
  if (app.isPackaged && process.platform === 'linux' && !migrationMode) {
    const closeUpdate = bindLocalUpdate({
      profile: regularProfile,
      data: dataDir,
      ready: () =>
        Boolean(
          origin &&
          window &&
          !window.isDestroyed() &&
          !window.webContents.isLoadingMainFrame() &&
          supervisor.connected &&
          !stopping &&
          !recovery,
        ),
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
        !origin ||
        stopping ||
        checking ||
        browser.blocksDevelopmentRestart()
      )
        return;
      checking = true;
      void supervisor.prepareDevelopmentRestart().then((ready) => {
        checking = false;
        if (!ready || !origin || stopping) return;
        const message = developmentRestartAccepted.parse({
          type: 'atelier-dev:restarting',
          port: Number(new URL(origin).port),
        });
        if (process.connected) process.send?.(message, () => app.quit());
        else app.quit();
      });
    });
  }
  app.on('second-instance', () => {
    if (origin && window && !window.isDestroyed()) focusWindow(window);
  });
  app.on('activate', () => {
    if (origin && window && !window.isDestroyed()) focusWindow(window);
  });
  void app
    .whenReady()
    .then(async () => {
      await Promise.all([
        uiLanguage.load(),
        uiTheme.load(),
        uiNotifications.load(),
        channelConfigs.load(),
      ]);
      if (!migrationMode) {
        await browserExtensions.initialize();
        if (!developmentLauncher) {
          desktopTray = new DesktopTrayController({
            isMinimizeToTrayEnabled: () => uiNotifications.get().minimizeToTrayOnClose,
            onToggleMinimizeToTray: (enabled) => {
              void uiNotifications
                .set({ ...uiNotifications.get(), minimizeToTrayOnClose: enabled })
                .then(() => desktopTray?.refreshMenu())
                .catch(() => desktopTray?.refreshMenu());
            },
            onShowWindow: () => {
              if (origin && window && !window.isDestroyed()) focusWindow(window);
            },
            onQuit: () => app.quit(),
          });
        }
        const unbindUiLanguage = bindUiLanguage(
          uiLanguage,
          () => window,
          () => runtimeConnection,
          () => stopping,
        );
        const unbindUiTheme = bindUiTheme(
          uiTheme,
          () => window,
          () => runtimeConnection,
          () => stopping,
        );
        const unbindUiNotifications = bindUiNotifications(
          uiNotifications,
          () => window,
          () => runtimeConnection,
          () => stopping,
          () => desktopTray?.refreshMenu(),
        );
        const unbindDesktopGit = bindDesktopGit(
          () => window,
          () => runtimeConnection,
          () => stopping,
        );
        const unbindDesktopShortcutIpc = desktopShortcuts.bindIpc();
        const unbindBrowserIpc = browser.bindIpc();
        const bindHostRpc = createTrustedRpcBinder({
          getWindow: windowHost.getWindow,
          getConnection: () => runtimeConnection,
          isStopping: windowHost.isStopping,
        });
        const unbindBrowserExtensions = browserExtensions.bindIpc(bindHostRpc);
        const mirroredDesktopRuns = new Set<string>();
        const unbindSchedulePush = channelServerClient.subscribeEvents((event) => {
          if (event.type === 'run.finished') {
            const payload = event.payload ?? {};
            const status = payload.status;
            const runId = event.runId;
            const sessionId = event.sessionId;
            const fromChannel = Boolean(payload.fromChannel);
            if (
              status === 'completed' &&
              !fromChannel &&
              runId &&
              sessionId &&
              !mirroredDesktopRuns.has(runId) &&
              telegramAdapter.getStatus().state === 'connected'
            ) {
              mirroredDesktopRuns.add(runId);
              if (mirroredDesktopRuns.size > 500) {
                const oldest = mirroredDesktopRuns.values().next().value;
                if (oldest) mirroredDesktopRuns.delete(oldest);
              }
              void (async () => {
                try {
                  const bindings = await channelServerClient.listBindings('telegram');
                  for (const binding of bindings) {
                    if (binding.mirrorDesktopReplies === false) continue;
                    const mapping = await channelServerClient.getChannelSession(
                      'telegram',
                      binding.chatId,
                    );
                    if (!mapping || mapping.atelierSessionId !== sessionId) continue;
                    const text = (
                      await channelServerClient.getAssistantText(sessionId, runId)
                    ).trim();
                    if (!text) continue;
                    const promptRaw =
                      typeof payload.promptPreview === 'string' ? payload.promptPreview.trim() : '';
                    const promptFirst = promptRaw ? promptRaw.split(/\r?\n/u)[0]?.slice(0, 80) : '';
                    const header = promptFirst
                      ? `🖥️ **桌面会话已完成**\n> ${promptFirst}\n\n`
                      : '🖥️ **桌面会话已完成**\n\n';
                    if (text.length > 3500) {
                      await telegramAdapter.send(
                        binding.chatId,
                        `${header}${text.slice(0, 1200)}…\n\n📄 回复较长，完整内容见下方附件。`,
                      );
                      await telegramAdapter.sendDocument(
                        binding.chatId,
                        `desktop-reply-${runId.slice(0, 8)}.md`,
                        text,
                        '桌面端完整回复',
                      );
                    } else {
                      await telegramAdapter.send(binding.chatId, `${header}${text}`);
                    }
                  }
                } catch (error) {
                  console.warn('[channels] Failed to mirror desktop reply to Telegram:', error);
                }
              })();
            }
            return;
          }
          if (event.type !== 'schedule.run.updated') return;
          const payload = event.payload ?? {};
          const status = payload.status;
          if (status !== 'completed' && status !== 'failed') return;
          const title = typeof payload.taskTitle === 'string' ? payload.taskTitle : '定时任务';
          const summary = typeof payload.summary === 'string' ? payload.summary.trim() : '';
          const err = typeof payload.error === 'string' ? payload.error.trim() : '';
          const header =
            status === 'completed' ? `⏰ 定时任务已完成：${title}` : `⚠️ 定时任务失败：${title}`;
          const body = summary || err || '（无详细输出）';
          void channelManager.broadcastScheduleResult(
            'telegram',
            `${header}

${body}`,
          );
        });
        const unbindChannelsIpc = bindChannelsIpc(channelManager, {
          getWindow: windowHost.getWindow,
          isStopping: windowHost.isStopping,
          bindRpc: bindHostRpc,
        });
        const onSystemResume = () => supervisor.notifySystemResume();
        powerMonitor.on('resume', onSystemResume);
        app.once('will-quit', () => {
          desktopTray?.destroy();
          desktopTray = undefined;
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
        });
        await start();
        return;
      }
      if (
        await importWorkspace({
          runtimeRoot: root,
          dataDir,
          packaged: app.isPackaged,
          signal: lifecycle.signal,
        })
      ) {
        app.relaunch({ args: process.argv.slice(1).filter((arg) => arg !== '--import-data') });
      }
      app.quit();
    })
    .catch((error: unknown) => {
      if (migrationMode) {
        console.error('无法打开工作台迁入向导。');
        app.quit();
        return;
      }
      void recover(asDesktopHostError(error));
    });
}
app.on('window-all-closed', () => {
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
  if (developmentLauncher && window && !window.isDestroyed())
    window.webContents.session.flushStorageData();
  clearRuntimeWindow();
  void channelManager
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
