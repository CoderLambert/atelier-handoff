/**
 * @file 基于 grammY Long Polling 实现 Telegram Bot 通道适配器。
 * @implementation 用 grammY 轮询与发送；将普通私聊文本和控制边界交由运行时持久确认。
 * @updated 2026-12-25T09:14:00-08:00
 */
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import {
  telegramTransportSchema,
  type TelegramTransport,
} from '#shared/channels/telegram-lifecycle.js';
import { ChannelRuntimeError } from '../runtime-error.mjs';
import { runTelegramPolling } from './durable-polling.mjs';
import { runTelegramDelivery } from './delivery.mjs';
import { Bot, GrammyError, InlineKeyboard, InputFile, type ApiClientOptions } from 'grammy/web';
import { formatTelegramHtml, hasRichMarkdown } from './format-html.mjs';
import {
  splitTelegramMessage,
  TELEGRAM_MAX_MESSAGE_LENGTH,
  type ChannelStatus,
  type ChannelTestResult,
} from '#shared/channels/channels.js';
import type {
  ChannelAdapter,
  ChannelStatusListener,
  InboundMessage,
  InboundMessageHandler,
  OutboundMessageRef,
  MenuButton,
  ProjectButton,
  TaskButton,
} from '../types.mjs';

import {
  decodeChoice,
  decodeTaskChoice,
  encodeChoice,
  encodeTaskChoice,
  formatGrammyError,
  webSignal,
} from './callback-codec.mjs';
import { registerTelegramHandlers } from './polling-handlers.mjs';
import { TELEGRAM_COMMANDS as commands, type TelegramClientOptions } from './types.mjs';
import { settleForQueue } from '#shared/utils/async.js';

export class TelegramAdapter implements ChannelAdapter {
  readonly id = 'telegram' as const;
  private bot: Bot | undefined;
  private pollingPromise: Promise<void> | undefined;
  private pollAbort?: AbortController;
  private readonly typingTimers = new Map<
    string,
    { timer: ReturnType<typeof setInterval>; expiresAt: number }
  >();
  private deliveryPromise?: Promise<void>;
  private identity?: TelegramTransport;
  private transition: Promise<void> = Promise.resolve();

  private serialize(operation: () => Promise<void>) {
    const result = this.transition.then(operation);
    this.transition = settleForQueue(result);
    return result;
  }

  stopCurrent(target: { channel: 'telegram'; chatId: string; bindingId: string }) {
    return this.identity && this.client.lifecycle
      ? this.client.lifecycle.stopTelegram(this.identity, target)
      : Promise.resolve(false);
  }
  private readonly messageHandlers = new Set<InboundMessageHandler>();
  private readonly statusListeners = new Set<ChannelStatusListener>();
  private status: ChannelStatus = {
    channel: 'telegram',
    state: 'disconnected',
    botUsername: null,
    error: null,
    updatedAt: new Date().toISOString(),
  };

  constructor(private readonly client: TelegramClientOptions) {}

  private createBot(token: string, timeoutSeconds?: number): Bot {
    return new Bot(token, {
      client: {
        apiRoot: this.client.apiRoot,
        timeoutSeconds,
        // The Web entry consumes standard Fetch but re-exports grammY's Node declarations.
        fetch: this.client.fetch as ApiClientOptions['fetch'],
      },
    });
  }

  getStatus(): ChannelStatus {
    return { ...this.status };
  }

  onMessage(handler: InboundMessageHandler): () => void {
    this.messageHandlers.add(handler);
    return () => {
      this.messageHandlers.delete(handler);
    };
  }

  onStatusChange(listener: ChannelStatusListener): () => void {
    this.statusListeners.add(listener);
    return () => {
      this.statusListeners.delete(listener);
    };
  }

  private setStatus(
    state: ChannelStatus['state'],
    botUsername: string | null = this.status.botUsername,
    error: string | null = null,
  ): void {
    this.status = {
      channel: 'telegram',
      state,
      botUsername,
      error,
      updatedAt: new Date().toISOString(),
    };
    const snapshot = this.getStatus();
    for (const listener of this.statusListeners) {
      try {
        listener(snapshot);
      } catch (err) {
        console.error('[telegram] Status listener failed:', err);
      }
    }
  }

  async testConnection(token: string): Promise<ChannelTestResult> {
    const trimmed = token.trim();
    if (!trimmed) {
      return { ok: false, botUsername: null, error: '请先输入 Bot Token。' };
    }
    try {
      const me = await this.createBot(trimmed, 12).api.getMe();
      const username = me.username ? `@${me.username}` : me.first_name;
      return { ok: true, botUsername: username, error: null };
    } catch (error) {
      return {
        ok: false,
        botUsername: null,
        error: formatGrammyError(error, this.client.translate),
      };
    }
  }

  start(token: string): Promise<void> {
    return this.serialize(() => this.startPolling(token));
  }

  private async startPolling(token: string): Promise<void> {
    const trimmed = token.trim();
    if (!trimmed) throw new Error('Bot Token 未配置。');
    await this.stopPolling();
    this.setStatus('connecting', this.status.botUsername, null);

    let me;
    try {
      me = await this.createBot(trimmed, 12).api.getMe();
    } catch (error) {
      const message = formatGrammyError(error, this.client.translate);
      this.setStatus('error', null, message);
      throw new Error(message);
    }

    const botUsername = me.username ? `@${me.username}` : me.first_name;
    const bot = this.createBot(trimmed, 35);
    bot.botInfo = me;
    const identity = telegramTransportSchema.parse({
      botId: String(me.id),
      generation: randomUUID(),
    });
    const lifecycle = this.client.lifecycle;
    try {
      await lifecycle?.connectTelegram(identity);
      await this.createBot(trimmed, 12).api.deleteWebhook({ drop_pending_updates: false });
    } catch (error) {
      this.setStatus(
        'error',
        botUsername,
        error instanceof ChannelRuntimeError
          ? error.message
          : formatGrammyError(error, this.client.translate),
      );
      throw error;
    }
    this.identity = identity;

    registerTelegramHandlers({
      bot,
      trimmed,
      me,
      identity,
      lifecycle,
      client: this.client,
      emitMessage: (inbound) => this.emitMessage(inbound),
      send: (chatId, text) => this.send(chatId, text),
      startTyping: (chatId) => this.startTyping(chatId),
      stopTyping: (chatId) => this.stopTyping(chatId),
    });
    this.bot = bot;
    this.setStatus('connected', botUsername, null);
    void this.syncCommands(trimmed, bot);
    const controller = new AbortController();
    this.pollAbort = controller;
    const { signal } = controller;
    const sendingBot = this.createBot(trimmed, 12);
    if (lifecycle) {
      this.deliveryPromise = runTelegramDelivery({
        identity,
        signal,
        client: lifecycle,
        showApprovals: this.client.showApprovals,
        send: async (offer) => {
          if (offer.part === 0) this.startTyping(offer.chatId);
          else this.stopTyping(offer.chatId);
          try {
            const extra = offer.sourceMessageId
              ? {
                  reply_parameters: {
                    message_id: Number(offer.sourceMessageId),
                    allow_sending_without_reply: true,
                  },
                }
              : {};
            const sent = await this.sendFormatted(
              sendingBot.api,
              offer.chatId,
              offer.text,
              extra,
              signal,
            );
            return String(sent.message_id);
          } finally {
            if (offer.part === 0) this.stopTyping(offer.chatId);
          }
        },
      }).catch(() => console.error('[telegram] Delivery worker stopped.'));
    }
    this.pollingPromise = runTelegramPolling({
      signal,
      fetchUpdates: async (offset, requestSignal) => {
        const updates = await bot.api.getUpdates(
          {
            ...(offset === undefined ? {} : { offset }),
            timeout: 25,
            allowed_updates: ['message', 'callback_query'],
          },
          webSignal(requestSignal),
        );
        z.array(
          z.object({
            update_id: z
              .int()
              .positive()
              .max(Number.MAX_SAFE_INTEGER - 1),
          }),
        )
          .max(100)
          .parse(updates);
        return updates;
      },
      admitBatch: async (updates) => {
        for (const update of updates) {
          if (signal.aborted) return;
          await bot.handleUpdate(update);
        }
      },
      retryDelay: (error) => {
        const cause = error instanceof Error && 'error' in error ? error.error : error;
        if (cause instanceof GrammyError) {
          if (cause.error_code === 429)
            return Math.min(3600000, Math.max(1000, (cause.parameters.retry_after ?? 1) * 1000));
          if (cause.error_code < 500) return null;
        }
        if (
          cause instanceof ChannelRuntimeError &&
          ['TELEGRAM_TRANSPORT_CHANGED', 'TELEGRAM_UPDATE_CONFLICT'].includes(cause.code ?? '')
        )
          return null;
        return 1000;
      },
    }).catch((error: unknown) => {
      if (this.bot !== bot) return;
      controller.abort();
      this.bot = undefined;
      this.identity = undefined;
      const cause = error instanceof Error && 'error' in error ? error.error : error;
      this.setStatus(
        'error',
        botUsername,
        cause instanceof ChannelRuntimeError
          ? cause.message
          : formatGrammyError(cause, this.client.translate),
      );
    });
  }

  private async emitMessage(inbound: InboundMessage): Promise<void> {
    for (const handler of this.messageHandlers) {
      try {
        await handler(inbound);
      } catch {
        console.error('[telegram] Inbound message handler failed.');
      }
    }
  }

  private async syncCommands(token: string, bot: Bot): Promise<void> {
    const api = this.createBot(token, 8).api;
    const list = (locale: 'en' | 'zh-CN') =>
      Object.entries(commands).map(([command, key]) => ({
        command,
        description: this.client.translate(key, undefined, locale),
      }));
    const scoped = { scope: { type: 'all_private_chats' } } as const;
    try {
      await Promise.all([
        api.setMyCommands(list('en'), scoped),
        api.setMyCommands(list('zh-CN'), { ...scoped, language_code: 'zh' }),
      ]);
    } catch (error) {
      if (this.bot === bot)
        console.warn(
          '[telegram] Could not sync bot commands:',
          formatGrammyError(error, this.client.translate),
        );
    }
  }

  stop(): Promise<void> {
    this.pollAbort?.abort();
    return this.serialize(() => this.stopPolling());
  }

  private clearAllTyping(): void {
    for (const entry of this.typingTimers.values()) clearInterval(entry.timer);
    this.typingTimers.clear();
  }

  startTyping(chatId: string): void {
    const active = this.bot;
    if (!active) return;
    const expiresAt = Date.now() + 5 * 60_000;
    const existing = this.typingTimers.get(chatId);
    if (existing) {
      existing.expiresAt = expiresAt;
      return;
    }
    const pulse = () => {
      const current = this.typingTimers.get(chatId);
      if (!current || !this.bot || Date.now() > current.expiresAt) {
        this.stopTyping(chatId);
        return;
      }
      void this.bot.api.sendChatAction(chatId, 'typing').catch(() => {});
    };
    const timer = setInterval(pulse, 4_500);
    timer.unref?.();
    this.typingTimers.set(chatId, { timer, expiresAt });
    pulse();
  }

  stopTyping(chatId: string): void {
    const entry = this.typingTimers.get(chatId);
    if (!entry) return;
    clearInterval(entry.timer);
    this.typingTimers.delete(chatId);
  }

  private isRichFallbackError(error: unknown): boolean {
    return (
      error instanceof GrammyError &&
      (error.error_code === 400 || error.error_code === 404 || error.error_code === 501)
    );
  }

  private async sendHtmlWithFallback(
    api: Bot['api'],
    chatId: string,
    text: string,
    extra: Record<string, unknown> = {},
    signal?: AbortSignal,
  ) {
    try {
      return await api.sendMessage(
        chatId,
        formatTelegramHtml(text),
        { ...extra, parse_mode: 'HTML' } as Parameters<Bot['api']['sendMessage']>[2],
        signal ? webSignal(signal) : undefined,
      );
    } catch (error) {
      if (error instanceof GrammyError && error.error_code === 400) {
        return await api.sendMessage(
          chatId,
          text,
          extra as Parameters<Bot['api']['sendMessage']>[2],
          signal ? webSignal(signal) : undefined,
        );
      }
      throw error;
    }
  }

  private async sendFormatted(
    api: Bot['api'],
    chatId: string,
    text: string,
    extra: Record<string, unknown> = {},
    signal?: AbortSignal,
  ) {
    if (hasRichMarkdown(text) && Buffer.byteLength(text, 'utf8') <= 30_000) {
      try {
        return await api.sendRichMessage(
          chatId,
          { markdown: text },
          extra as Parameters<Bot['api']['sendRichMessage']>[2],
          signal ? webSignal(signal) : undefined,
        );
      } catch (error) {
        if (!this.isRichFallbackError(error)) throw error;
      }
    }
    return await this.sendHtmlWithFallback(api, chatId, text, extra, signal);
  }

  private async stopPolling(): Promise<void> {
    this.clearAllTyping();
    const polling = this.pollingPromise;
    const delivery = this.deliveryPromise;
    this.bot = undefined;
    this.identity = undefined;
    this.pollAbort?.abort();
    this.pollAbort = undefined;
    this.pollingPromise = undefined;
    this.deliveryPromise = undefined;
    await Promise.allSettled([polling, delivery]);
    this.setStatus('disconnected', this.status.botUsername, null);
  }

  async send(chatId: string, text: string): Promise<OutboundMessageRef> {
    const active = this.bot;
    if (!active) throw new Error('Telegram Bot 尚未连接。');
    if (hasRichMarkdown(text) && Buffer.byteLength(text, 'utf8') <= 30_000) {
      try {
        const sent = await active.api.sendRichMessage(chatId, { markdown: text });
        return { messageId: String(sent.message_id) };
      } catch (error) {
        if (!this.isRichFallbackError(error)) throw error;
      }
    }
    const chunks = splitTelegramMessage(text, TELEGRAM_MAX_MESSAGE_LENGTH);
    let lastMessageId = '';
    for (const chunk of chunks) {
      const sent = await this.sendHtmlWithFallback(active.api, chatId, chunk);
      lastMessageId = String(sent.message_id);
    }
    return { messageId: lastMessageId };
  }

  async sendDocument(
    chatId: string,
    filename: string,
    content: string | Uint8Array,
    caption?: string,
  ): Promise<OutboundMessageRef> {
    const active = this.bot;
    if (!active) throw new Error('Telegram Bot 尚未连接。');
    const bytes = typeof content === 'string' ? Buffer.from(content, 'utf8') : Buffer.from(content);
    const sent = await active.api.sendDocument(
      chatId,
      new InputFile(bytes, filename),
      caption ? { caption: caption.slice(0, 1000) } : undefined,
    );
    return { messageId: String(sent.message_id) };
  }

  async sendTaskChoices(chatId: string, text: string, rows: TaskButton[][]): Promise<void> {
    const active = this.bot;
    if (!active) throw new Error(this.client.translate('host.channels.telegramNetwork'));
    const keyboard = new InlineKeyboard(
      rows
        .map((row) =>
          row.flatMap(({ label, action }) => {
            const data = encodeTaskChoice(action);
            return decodeTaskChoice(data) ? [InlineKeyboard.text(label, data)] : [];
          }),
        )
        .filter((row) => row.length > 0),
    );
    await this.sendFormatted(active.api, chatId, text, { reply_markup: keyboard });
  }

  async sendMenuChoices(chatId: string, text: string, rows: MenuButton[][]): Promise<void> {
    const active = this.bot;
    if (!active) throw new Error(this.client.translate('host.channels.telegramNetwork'));
    const keyboard = InlineKeyboard.from(
      rows
        .map((row) =>
          row
            .filter(({ data }) => /^(?:am|at|as):[a-zA-Z0-9:_-]{1,58}$/u.test(data))
            .map(({ label, data }) => InlineKeyboard.text(label, data)),
        )
        .filter((row) => row.length > 0),
    );
    await this.sendFormatted(active.api, chatId, text, { reply_markup: keyboard });
  }

  async sendProjectChoices(chatId: string, text: string, choices: ProjectButton[]): Promise<void> {
    const active = this.bot;
    if (!active) throw new Error(this.client.translate('host.channels.telegramNetwork'));
    const keyboard = new InlineKeyboard(
      choices.flatMap(({ label, action }) => {
        const data = encodeChoice(action);
        return decodeChoice(data) ? [[InlineKeyboard.text(label, data)]] : [];
      }),
    );
    await active.api.sendMessage(chatId, text, { reply_markup: keyboard });
  }

  async sendApproval(
    chatId: string,
    text: string,
    token: string,
    labels: { allow: string; deny: string },
  ) {
    const active = this.bot;
    if (!active) throw new Error(this.client.translate('host.channels.telegramNetwork'));
    const keyboard = new InlineKeyboard()
      .text(labels.allow, `ap:a:${token}`)
      .text(labels.deny, `ap:d:${token}`);
    this.stopTyping(chatId);
    await active.api.sendMessage(chatId, text, { reply_markup: keyboard, protect_content: true });
  }

  async editApproval(chatId: string, messageId: string, text: string) {
    const active = this.bot;
    if (!active) return;
    const numericId = Number(messageId);
    if (!Number.isFinite(numericId)) return;
    await active.api.editMessageText(chatId, numericId, text, {
      reply_markup: { inline_keyboard: [] },
    });
  }

  async edit(chatId: string, messageId: string, text: string): Promise<void> {
    const active = this.bot;
    if (!active) throw new Error('Telegram Bot 尚未连接。');
    const numericId = Number(messageId);
    if (!Number.isFinite(numericId)) throw new Error('无效的 Telegram 消息 ID。');
    const clipped =
      text.length > TELEGRAM_MAX_MESSAGE_LENGTH ? text.slice(0, TELEGRAM_MAX_MESSAGE_LENGTH) : text;
    try {
      await active.api.editMessageText(chatId, numericId, clipped);
    } catch (error) {
      if (
        error instanceof GrammyError &&
        error.error_code === 400 &&
        /message is not modified/i.test(error.description)
      ) {
        return;
      }
      throw error;
    }
  }
}
