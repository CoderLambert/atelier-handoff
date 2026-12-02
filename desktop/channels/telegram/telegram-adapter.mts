/**
 * @file 基于 grammY Long Polling 实现 Telegram Bot 通道适配器。
 * @implementation 用 grammY 轮询与发送；将普通私聊文本和控制边界交由运行时持久确认。
 * @updated 2026-12-02T10:00:00-06:00
 */
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import {
  telegramControlSchema,
  telegramEnvelopeSchema,
  telegramTransportSchema,
  type TelegramTransport,
} from '../../../shared/telegram-lifecycle.js';
import type { ChannelServerClient } from '../server-client.mjs';
import { ChannelRuntimeError } from '../runtime-error.mjs';
import { parseSlashCommand } from '../session-router.mjs';
import { runTelegramPolling } from './durable-polling.mjs';
import { runTelegramDelivery } from '../telegram-delivery.mjs';
import {
  Bot,
  GrammyError,
  HttpError,
  InlineKeyboard,
  type ApiClientOptions,
  type Context,
} from 'grammy/web';
import type { Message } from 'grammy/types';
import type { desktop } from '../../../shared/i18n/catalogs/desktop.js';
import {
  splitTelegramMessage,
  channelApprovalTokenSchema,
  TELEGRAM_MAX_MESSAGE_LENGTH,
  type ChannelStatus,
  type ChannelTestResult,
} from '../../../shared/channels.js';
import type {
  ChannelAdapter,
  ChannelStatusListener,
  InboundMessage,
  InboundMessageHandler,
  OutboundMessageRef,
  ProjectButton,
  ProjectChoice,
  TaskButton,
  TaskChoice,
} from '../types.mjs';

interface TelegramClientOptions {
  fetch: typeof fetch;
  apiRoot?: string;
  showApprovals?(identity: TelegramTransport, signal: AbortSignal): Promise<void>;
  lifecycle?: Pick<
    ChannelServerClient,
    | 'connectTelegram'
    | 'admitTelegram'
    | 'nextTelegramDelivery'
    | 'claimTelegramDelivery'
    | 'finishTelegramDelivery'
    | 'stopTelegram'
    | 'reserveTelegramControl'
    | 'finishTelegramControl'
  >;
  translate(
    key: Extract<keyof typeof desktop, `host.channels.telegram${string}`>,
    values?: { code: string | number },
    locale?: 'en' | 'zh-CN',
  ): string;
}

const commands = {
  projects: 'host.channels.telegramCommandProjects',
  tasks: 'host.channels.telegramCommandTasks',
  status: 'host.channels.telegramCommandStatus',
  new: 'host.channels.telegramCommandNew',
  stop: 'host.channels.telegramCommandStop',
  rebuild: 'host.channels.telegramCommandRebuild',
} as const;

// Fail closed on new Telegram message shapes, without changing their standalone admission.
const ordinaryTextFields = new Set([
  'message_id',
  'date',
  'chat',
  'from',
  'text',
  'entities',
  'link_preview_options',
]);

function isOrdinaryText(message: Message, text: string): boolean {
  const { entities } = message;
  return (
    !text.startsWith('/') &&
    Object.keys(message).every((field) => ordinaryTextFields.has(field)) &&
    (entities === undefined ||
      (Array.isArray(entities) &&
        entities.every(
          (entity) => typeof entity?.type === 'string' && entity.type !== 'bot_command',
        )))
  );
}

function encodeChoice(choice: ProjectChoice): string {
  if (choice.kind === 'project') return `at:p:${choice.projectId}`;
  return choice.kind === 'assistant' ? 'at:a' : `at:l:${choice.offset}`;
}

function encodeTaskChoice(choice: TaskChoice): string {
  if (choice.kind === 'list') return `as:l:${choice.offset}`;
  const prefix = {
    view: 'v',
    run: 'r',
    toggle: 'p',
    history: 'h',
    edit: 'e',
  }[choice.kind];
  return `as:${prefix}:${choice.taskId}`;
}

function decodeTaskChoice(data: string): TaskChoice | undefined {
  const offset = /^as:l:(\d{1,9})$/u.exec(data)?.[1];
  if (offset) return { kind: 'list', offset: Number(offset) };
  const match = /^as:([vrphe]):([a-zA-Z0-9_-]{1,56})$/u.exec(data);
  if (!match) return undefined;
  const [, code, taskId] = match;
  if (!taskId) return undefined;
  if (code === 'v') return { kind: 'view', taskId };
  if (code === 'r') return { kind: 'run', taskId };
  if (code === 'p') return { kind: 'toggle', taskId };
  if (code === 'h') return { kind: 'history', taskId };
  if (code === 'e') return { kind: 'edit', taskId };
  return undefined;
}

function decodeChoice(data: string): ProjectChoice | undefined {
  if (data === 'at:a') return { kind: 'assistant' };
  const projectId = /^at:p:([a-zA-Z0-9_-]{1,59})$/u.exec(data)?.[1];
  if (projectId) return { kind: 'project', projectId };
  const offset = /^at:l:(\d{1,9})$/u.exec(data)?.[1];
  if (offset) return { kind: 'page', offset: Number(offset) };
}

// The grammY Web runtime uses native signals; its published declarations use the Node shim.
function webSignal(signal: AbortSignal): NonNullable<Parameters<Bot['api']['getUpdates']>[1]> {
  return signal as unknown as NonNullable<Parameters<Bot['api']['getUpdates']>[1]>;
}

function formatGrammyError(error: unknown, translate: TelegramClientOptions['translate']): string {
  if (error instanceof GrammyError) {
    if (error.error_code === 409) {
      return translate('host.channels.telegramConflict');
    }
    if (error.error_code === 401) {
      return translate('host.channels.telegramAuthentication', { code: error.error_code });
    }
    return translate('host.channels.telegramApi', { code: error.error_code });
  }
  if (error instanceof HttpError && error.error instanceof Error) {
    // Chromium's stable error code is useful. The original message may include the API URL.
    const code = /net::(ERR_[A-Z0-9_]+)/u.exec(error.error.message)?.[1];
    if (code?.startsWith('ERR_CERT') || code?.startsWith('ERR_SSL'))
      return translate('host.channels.telegramCertificate', { code });
    if (code) return translate('host.channels.telegramNetworkCode', { code });
  }
  if (error instanceof Error && /\btimed out\b/iu.test(error.message))
    return translate('host.channels.telegramTimeout');
  return translate('host.channels.telegramNetwork');
}

export class TelegramAdapter implements ChannelAdapter {
  readonly id = 'telegram' as const;
  private bot: Bot | undefined;
  private pollingPromise: Promise<void> | undefined;
  private pollAbort?: AbortController;
  private deliveryPromise?: Promise<void>;
  private identity?: TelegramTransport;
  private transition: Promise<void> = Promise.resolve();

  private serialize(operation: () => Promise<void>) {
    const result = this.transition.then(operation);
    this.transition = result.catch(() => {});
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

    const dispatch = async (
      ctx: Context,
      text: string,
      projectAction?: ProjectChoice,
      approvalAction?: InboundMessage['approvalAction'],
      taskAction?: TaskChoice,
    ) => {
      const { chat, from, msg } = ctx;
      if (!chat || !from || !msg || from.is_bot) return;
      const senderName =
        [from.first_name, from.last_name].filter(Boolean).join(' ').trim() ||
        from.username ||
        String(from.id);
      const inbound: InboundMessage = {
        channel: 'telegram',
        chatId: String(chat.id),
        messageId: String(msg.message_id),
        senderId: String(from.id),
        senderName,
        senderUsername: from.username ? `@${from.username}` : null,
        privateChat: chat.type === 'private' && from.id === chat.id,
        text,
        projectAction,
        approvalAction,
        receivedAt: new Date(msg.date * 1000).toISOString(),
      };
      const command = parseSlashCommand(text);
      const updateId = ctx.update.update_id;
      if (lifecycle && !projectAction && !approvalAction && !command) {
        const envelope = telegramEnvelopeSchema.parse({
          updateId,
          chatId: inbound.chatId,
          senderId: inbound.senderId,
          sourceMessageId: inbound.messageId,
          privateChat: inbound.privateChat,
          text,
          batchable: inbound.privateChat && isOrdinaryText(msg, text),
        });
        const outcome = await lifecycle.admitTelegram(identity, envelope);
        if (outcome.rejected) {
          await this.send(
            inbound.chatId,
            this.client.translate('host.channels.telegramNotAdmitted'),
          ).catch(() => {});
          return;
        }
        if (outcome.paired) return;
        // An ignored replay must not become a normal request if pairing changed meanwhile.
        inbound.pairingOnly = true;
      } else if (lifecycle) {
        const { chatId } = inbound;
        const hold =
          command === '/new' ||
          command === '/stop' ||
          projectAction?.kind === 'project' ||
          projectAction?.kind === 'assistant';
        const reserved = await lifecycle.reserveTelegramControl(
          identity,
          updateId,
          chatId,
          hold || undefined,
        );
        try {
          if (reserved) await this.emitMessage(inbound);
        } finally {
          // A replay can find a reservation whose response was lost, or whose release failed.
          if (hold) await lifecycle.finishTelegramControl(identity, updateId, chatId);
        }
        return;
      }
      await this.emitMessage(inbound);
    };

    for (const command of Object.keys(commands)) {
      bot.on('message').command(command, (ctx) => dispatch(ctx, `/${command}`));
    }
    bot.on('message', async (ctx) => {
      const text = ctx.message.text?.trim();
      if (!text) {
        const { chat, from } = ctx;
        if (!lifecycle || !chat || from?.is_bot !== false) return;
        if (chat.type === 'private' && from.id !== chat.id) return;
        const chatId = telegramControlSchema.shape.chatId.unwrap().safeParse(String(chat.id));
        if (chatId.success) {
          await lifecycle.reserveTelegramControl(identity, ctx.update.update_id, chatId.data);
        }
        return;
      }
      const addressed = /^\/[A-Za-z0-9_]+@([A-Za-z0-9_]+)(?=\s|$)/u.exec(text)?.[1];
      if (addressed && addressed.toLowerCase() !== me.username?.toLowerCase()) return;
      await dispatch(ctx, text);
    });
    bot.callbackQuery(/^as:/u, async (ctx) => {
      await ctx.answerCallbackQuery().catch(() => undefined);
      const choice = decodeTaskChoice(ctx.callbackQuery.data);
      if (choice && ctx.chat?.type === 'private' && ctx.from.id === ctx.chat.id)
        await dispatch(ctx, '/tasks', undefined, undefined, choice);
    });

    bot.callbackQuery(/^at:/u, async (ctx) => {
      // Acknowledge promptly so Telegram clears its spinner even if the local runtime is busy.
      await ctx.answerCallbackQuery().catch(() => undefined);
      const choice = decodeChoice(ctx.callbackQuery.data);
      if (choice && ctx.chat?.type === 'private' && ctx.from.id === ctx.chat.id)
        await dispatch(ctx, '/projects', choice);
    });

    bot.callbackQuery(/^ap:/u, async (ctx) => {
      await ctx.answerCallbackQuery().catch(() => undefined);
      if (ctx.chat?.type !== 'private' || ctx.from.id !== ctx.chat.id) return;
      const [, action, rawToken] = ctx.callbackQuery.data.split(':');
      const token = channelApprovalTokenSchema.safeParse(rawToken);
      if (
        !token.success ||
        (action !== 'a' && action !== 'd') ||
        ctx.callbackQuery.data !== `ap:${action}:${token.data}`
      )
        return;
      await dispatch(ctx, '', undefined, {
        decision: action === 'a' ? 'allow' : 'deny',
        token: token.data,
      });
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
          const sent = await sendingBot.api.sendMessage(
            offer.chatId,
            offer.text,
            offer.sourceMessageId
              ? {
                  reply_parameters: {
                    message_id: Number(offer.sourceMessageId),
                    allow_sending_without_reply: true,
                  },
                }
              : {},
            webSignal(signal),
          );
          return String(sent.message_id);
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

  private async stopPolling(): Promise<void> {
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
    const chunks = splitTelegramMessage(text, TELEGRAM_MAX_MESSAGE_LENGTH);
    let lastMessageId = '';
    for (const chunk of chunks) {
      const sent = await active.api.sendMessage(chatId, chunk);
      lastMessageId = String(sent.message_id);
    }
    return { messageId: lastMessageId };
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
    await active.api.sendMessage(chatId, text, { reply_markup: keyboard });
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
    await active.api.sendMessage(chatId, text, { reply_markup: keyboard, protect_content: true });
  }

  async editApproval(chatId: string, messageId: string, text: string) {
    const active = this.bot;
    if (!active) return;
    await active.api.editMessageText(chatId, Number(messageId), text, {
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
