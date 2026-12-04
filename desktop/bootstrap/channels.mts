/**
 * @file 装配桌面端消息通道栈、Telegram 适配器、远程重建控制器与运行时事件推送订阅。
 * @implementation 集中初始化通道凭证/配置存储、PairingGuard、SessionRouter、移动端审批同步与桌面回复/定时任务结果向 Telegram 的实时推送。
 * @updated 2026-12-04T15:10:00+08:00
 */
import { app, net, safeStorage } from 'electron';
import { developmentRestartAccepted } from '../../shared/desktop/development-restart.js';
import { ChannelManager } from '../channels/channel-manager.mjs';
import { ChannelConfigStore } from '../channels/config-store.mjs';
import { PairingGuard } from '../channels/pairing-guard.mjs';
import { createRemoteRebuildController, isAtelierSourceDir } from '../channels/remote-rebuild.mjs';
import { ChannelSecretStore } from '../channels/secret-store.mjs';
import { ChannelServerClient } from '../channels/server-client.mjs';
import { SessionRouter } from '../channels/session-router.mjs';
import { TelegramAdapter } from '../channels/telegram/adapter.mjs';
import { TelegramMobileApprovals } from '../channels/telegram/mobile-approvals.mjs';
import { buildAlertActionButtons } from '../channels/telegram/schedule-commands.mjs';
import { createDesktopCredentialStore } from '../host/credential-store.mjs';
import { desktopI18n, desktopT } from '../host/i18n.mjs';
import type { RuntimeSupervisor } from '../host/lifecycle/runtime.mjs';

export interface DesktopChannelsBootstrapOptions {
  root: string;
  dataDir: string;
  regularProfile: string;
  developmentLauncher: boolean;
  getOrigin: () => string | undefined;
  getRuntimeConnection: () => Awaited<ReturnType<RuntimeSupervisor['start']>> | undefined;
}

export function createDesktopChannelsStack(options: DesktopChannelsBootstrapOptions) {
  const { root, dataDir, regularProfile, developmentLauncher, getOrigin, getRuntimeConnection } =
    options;

  const channelSecrets = new ChannelSecretStore(
    regularProfile,
    createDesktopCredentialStore(root, regularProfile),
    async (ciphertext) => (await safeStorage.decryptStringAsync(ciphertext)).result,
  );
  const channelConfigs = new ChannelConfigStore(regularProfile);
  const channelServerClient = new ChannelServerClient(
    getRuntimeConnection,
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
            () =>
              channelServerClient.claimTelegramApproval(identity, sourceId, request.permissionId),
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
      const origin = getOrigin();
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

  function subscribeChannelEvents(): () => void {
    const mirroredDesktopRuns = new Set<string>();
    return channelServerClient.subscribeEvents((event) => {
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
                const text = (await channelServerClient.getAssistantText(sessionId, runId)).trim();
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
      void channelManager.broadcastScheduleResult('telegram', `${header}\n\n${body}`);
    });
  }

  return {
    channelConfigs,
    channelManager,
    subscribeChannelEvents,
  };
}

export type DesktopChannelsStack = ReturnType<typeof createDesktopChannelsStack>;
