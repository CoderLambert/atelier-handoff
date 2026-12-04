/**
 * @file 通道适配器注册表与生命周期管理器。
 * @implementation 管理配置、通道凭证、配对、路由及启停。派发已路由消息后释放接收入口，允许后续指令继续处理。
 * @updated 2026-12-02T22:30:00-06:00
 */
import {
  maskBotToken,
  type ChannelConfig,
  type ChannelConfigUpdate,
  type ChannelId,
  type ChannelSessionMapping,
  type ChannelSessionTarget,
  type ChannelStateSnapshot,
  type ChannelStatus,
  type ChannelTestResult,
} from '#shared/channels/channels.js';
import type { ChannelConfigStore } from './config-store.mjs';
import type { TelegramMobileApprovals } from './telegram/mobile-approvals.mjs';
import type { PairingGuard, PairingRequestedListener } from './pairing-guard.mjs';
import type { ChannelSecretStore } from './secret-store.mjs';
import { describeChannelError, type ChannelSessionTranslation } from './runtime-error.mjs';
import type { SessionRouter } from './session-router.mjs';
import type {
  ChannelAdapter,
  ChannelStatusListener,
  InboundMessage,
  InboundMessageHandler,
} from './types.mjs';

export type RoutedInboundHandler = (
  message: InboundMessage,
  mapping: ChannelSessionMapping,
  adapter: ChannelAdapter,
  bindingId: string,
) => Promise<void> | void;

export interface ChannelManagerOptions {
  pairingGuard?: PairingGuard;
  sessionRouter?: SessionRouter;
  translate?: ChannelSessionTranslation;
  mobileApprovals?: TelegramMobileApprovals;
}

export class ChannelManager {
  private readonly adapters = new Map<ChannelId, ChannelAdapter>();
  private readonly statusListeners = new Set<ChannelStatusListener>();
  private readonly unsubscribes: (() => void)[] = [];
  private inboundHandler: InboundMessageHandler | undefined;
  private routedHandler: RoutedInboundHandler | undefined;
  private readonly pairingGuard: PairingGuard | undefined;
  private readonly sessionRouter: SessionRouter | undefined;
  private readonly translate: ChannelSessionTranslation | undefined;

  constructor(
    private readonly secrets: ChannelSecretStore,
    private readonly configs: ChannelConfigStore,
    private readonly options: ChannelManagerOptions = {},
  ) {
    this.pairingGuard = options.pairingGuard;
    this.sessionRouter = options.sessionRouter;
    this.translate = options.translate;
  }

  registerAdapter(adapter: ChannelAdapter): void {
    this.adapters.set(adapter.id, adapter);
    this.unsubscribes.push(
      adapter.onStatusChange((status) => {
        for (const listener of this.statusListeners) {
          try {
            listener(status);
          } catch (error) {
            console.error('[channels] Status listener failed:', error);
          }
        }
      }),
    );
    this.unsubscribes.push(
      adapter.onMessage(async (message) => {
        await this.handleInbound(message);
      }),
    );
  }

  setInboundHandler(handler: InboundMessageHandler | undefined): void {
    this.inboundHandler = handler;
  }

  setRoutedHandler(handler: RoutedInboundHandler | undefined): void {
    this.routedHandler = handler;
  }

  onStatusChange(listener: ChannelStatusListener): () => void {
    this.statusListeners.add(listener);
    return () => {
      this.statusListeners.delete(listener);
    };
  }

  onPairingRequested(listener: PairingRequestedListener): () => void {
    if (!this.pairingGuard) return () => {};
    return this.pairingGuard.onPairingRequested(listener);
  }

  getAdapter(channel: ChannelId): ChannelAdapter {
    const adapter = this.adapters.get(channel);
    if (!adapter) throw new Error(`未注册的消息通道：${channel}`);
    return adapter;
  }

  async getConfig(channel: ChannelId): Promise<ChannelConfig> {
    const stored = this.configs.get(channel);
    let token: string | null = null;
    let credentialStoreAvailable = true;
    try {
      token = await this.secrets.getToken(channel);
    } catch {
      credentialStoreAvailable = false;
    }
    return {
      channel,
      enabled: stored.enabled,
      hasToken: Boolean(token),
      credentialStoreAvailable,
      maskedToken: token ? maskBotToken(token) : '',
      botUsername: stored.botUsername,
      pushScheduleResults: stored.pushScheduleResults,
    };
  }

  getStatus(channel: ChannelId): ChannelStatus {
    return this.getAdapter(channel).getStatus();
  }

  async getStateSnapshot(channel: ChannelId): Promise<ChannelStateSnapshot> {
    const config = await this.getConfig(channel);
    const pendingPairings = this.pairingGuard ? this.pairingGuard.listPending(channel) : [];
    let bindings: ChannelStateSnapshot['bindings'] = [];
    if (this.pairingGuard) {
      try {
        bindings = await this.pairingGuard.listBindings(channel);
      } catch (error) {
        console.warn('[channels] Failed to load channel bindings:', error);
      }
    }
    return {
      config,
      status: this.getStatus(channel),
      pendingPairings,
      bindings,
    };
  }

  async saveConfig(update: ChannelConfigUpdate): Promise<ChannelStateSnapshot> {
    const { channel } = update;
    const adapter = this.getAdapter(channel);

    if (update.mobileApproval) {
      if (!this.options.mobileApprovals) throw new Error('Mobile approvals are not ready.');
      await this.options.mobileApprovals.setEnabled({ channel, ...update.mobileApproval });
    }

    if (update.clearToken) {
      await adapter.stop();
      await this.secrets.deleteToken(channel);
      await this.configs.update(channel, { enabled: false, botUsername: null });
    } else if (typeof update.token === 'string' && update.token.trim().length > 0) {
      await this.secrets.setToken(channel, update.token.trim());
    }

    if (typeof update.pushScheduleResults === 'boolean') {
      await this.configs.update(channel, { pushScheduleResults: update.pushScheduleResults });
    }

    if (typeof update.enabled === 'boolean') {
      return this.toggleChannel(channel, update.enabled);
    }

    const current = this.configs.get(channel);
    if (current.enabled && typeof update.token === 'string' && update.token.trim().length > 0) {
      await this.startChannel(channel);
    }

    return this.getStateSnapshot(channel);
  }

  async testConnection(channel: ChannelId, rawToken?: string): Promise<ChannelTestResult> {
    const adapter = this.getAdapter(channel);
    const token = rawToken?.trim() || (await this.secrets.getToken(channel)) || '';
    if (!token) {
      return { ok: false, botUsername: null, error: '请先输入或保存 Bot Token。' };
    }
    const result = await adapter.testConnection(token);
    if (result.ok && result.botUsername) {
      await this.configs.update(channel, { botUsername: result.botUsername });
    }
    return result;
  }

  async toggleChannel(channel: ChannelId, enabled: boolean): Promise<ChannelStateSnapshot> {
    const adapter = this.getAdapter(channel);
    if (!enabled) {
      await this.configs.update(channel, { enabled: false });
      await adapter.stop();
      return this.getStateSnapshot(channel);
    }

    const token = await this.secrets.getToken(channel);
    if (!token) {
      throw new Error('请先保存有效的 Bot Token 后再启用通道。');
    }

    await this.configs.update(channel, { enabled: true });
    await this.startChannel(channel);
    return this.getStateSnapshot(channel);
  }

  async approvePairing(channel: ChannelId, chatId: string): Promise<ChannelStateSnapshot> {
    if (!this.pairingGuard) throw new Error('配对守卫尚未初始化。');
    const binding = await this.pairingGuard.approve(channel, chatId);
    const adapter = this.adapters.get(channel);
    if (adapter && adapter.getStatus().state === 'connected') {
      await adapter
        .send(
          binding.chatId,
          this.translate?.('host.channels.sessionPaired') ?? 'Pairing approved.',
        )
        .catch(() => {});
    }
    return this.getStateSnapshot(channel);
  }

  async rejectPairing(channel: ChannelId, chatId: string): Promise<ChannelStateSnapshot> {
    if (!this.pairingGuard) throw new Error('配对守卫尚未初始化。');
    this.pairingGuard.reject(channel, chatId);
    return this.getStateSnapshot(channel);
  }

  async unbindAccount(channel: ChannelId, chatId: string): Promise<ChannelStateSnapshot> {
    if (!this.pairingGuard) throw new Error('配对守卫尚未初始化。');
    await this.pairingGuard.unbind(channel, chatId);
    return this.getStateSnapshot(channel);
  }

  async setSession(input: ChannelSessionTarget): Promise<ChannelSessionMapping> {
    if (!this.sessionRouter) throw new Error('Channel routing is not ready.');
    return this.sessionRouter.set(input);
  }

  async broadcastToBound(
    channel: ChannelId,
    text: string,
  ): Promise<{ delivered: number; failed: number }> {
    const adapter = this.adapters.get(channel);
    if (!adapter || adapter.getStatus().state !== 'connected' || !this.pairingGuard) {
      return { delivered: 0, failed: 0 };
    }
    const bindings = await this.pairingGuard.listBindings(channel);
    let delivered = 0;
    let failed = 0;
    for (const binding of bindings) {
      try {
        await adapter.send(binding.chatId, text);
        delivered += 1;
      } catch (error) {
        failed += 1;
        console.warn(`[channels] Failed to broadcast to ${channel}:${binding.chatId}:`, error);
      }
    }
    return { delivered, failed };
  }

  async broadcastScheduleResult(
    channel: ChannelId,
    text: string,
  ): Promise<{ delivered: number; failed: number }> {
    const cfg = this.configs.get(channel);
    if (!cfg.enabled || !cfg.pushScheduleResults) {
      return { delivered: 0, failed: 0 };
    }
    return this.broadcastToBound(channel, text);
  }

  async startChannel(channel: ChannelId): Promise<void> {
    const adapter = this.getAdapter(channel);
    const token = await this.secrets.getToken(channel);
    if (!token) {
      throw new Error('未找到已保存的 Bot Token。');
    }
    await adapter.start(token);
    const status = adapter.getStatus();
    if (status.botUsername) {
      await this.configs.update(channel, { botUsername: status.botUsername });
    }
  }

  async restoreEnabledChannels(): Promise<void> {
    await this.configs.load();
    for (const channel of this.adapters.keys()) {
      const cfg = this.configs.get(channel);
      if (!cfg.enabled) continue;
      try {
        if (await this.secrets.getToken(channel)) await this.startChannel(channel);
      } catch {
        console.error(`[channels] Failed to restore ${channel}.`);
      }
    }
  }

  async stopAll(): Promise<void> {
    const tasks: Promise<void>[] = [];
    for (const adapter of this.adapters.values()) {
      tasks.push(
        adapter.stop().catch((error) => {
          console.error(`[channels] Failed to stop ${adapter.id}:`, error);
        }),
      );
    }
    await Promise.all(tasks);
  }

  dispose(): void {
    for (const unsub of this.unsubscribes.splice(0)) unsub();
    this.statusListeners.clear();
  }

  private async handleInbound(message: InboundMessage): Promise<void> {
    const adapter = this.getAdapter(message.channel);
    if (message.approvalAction) {
      if (
        !message.privateChat ||
        message.chatId !== message.senderId ||
        !this.options.mobileApprovals
      )
        return;
      const bindings = await this.pairingGuard?.listBindings(message.channel);
      const binding = bindings?.find(({ chatId }) => chatId === message.chatId);
      if (binding) await this.options.mobileApprovals.decide(message, binding.id, adapter);
      return;
    }

    let bindingId: string | undefined;

    if (this.pairingGuard) {
      const access = await this.pairingGuard.checkAccess(message);
      if (!access.allowed) {
        await adapter.send(message.chatId, access.replyText);
        return;
      }
      bindingId = access.binding.id;
    }

    if (message.pairingOnly) return;

    if (this.sessionRouter && bindingId) {
      let routeResult;
      try {
        routeResult = await this.sessionRouter.routeMessage(message, bindingId);
      } catch (error) {
        await adapter.send(message.chatId, `⚠️ ${describeChannelError(error, this.translate)}`);
        return;
      }
      if (routeResult.kind === 'command') {
        if (routeResult.document && adapter.sendDocument) {
          await adapter.sendDocument(
            message.chatId,
            routeResult.document.filename,
            routeResult.document.content,
            routeResult.document.caption,
          );
        }
        if (routeResult.menuButtons?.length && adapter.sendMenuChoices)
          await adapter.sendMenuChoices(
            message.chatId,
            routeResult.replyText,
            routeResult.menuButtons,
          );
        else if (routeResult.taskButtons?.length && adapter.sendTaskChoices)
          await adapter.sendTaskChoices(
            message.chatId,
            routeResult.replyText,
            routeResult.taskButtons,
          );
        else if (routeResult.buttons?.length && adapter.sendProjectChoices)
          await adapter.sendProjectChoices(
            message.chatId,
            routeResult.replyText,
            routeResult.buttons,
          );
        else await adapter.send(message.chatId, routeResult.replyText);
        return;
      }
      if (this.routedHandler) {
        // Let the adapter receive the next update while the run queue works.
        void Promise.resolve(
          this.routedHandler(message, routeResult.mapping, adapter, bindingId),
        ).catch((error: unknown) => console.error('[channels] Routed message failed:', error));
        return;
      }
      await adapter.send(
        message.chatId,
        `[Atelier] 已路由到会话 ${routeResult.mapping.atelierSessionId.slice(0, 8)}，收到：${message.text}`,
      );
      return;
    }

    if (this.inboundHandler) {
      await this.inboundHandler(message);
      return;
    }

    // Batch 1 Echo fallback when neither PairingGuard nor SessionRouter is attached.
    await adapter.send(message.chatId, `Echo: ${message.text}`);
  }
}
