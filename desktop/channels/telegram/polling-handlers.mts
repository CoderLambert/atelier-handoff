/**
 * @file 注册 Telegram Bot 的入站消息、语音转写、附件上传与 Inline 回调处理器。
 * @implementation 将 grammY 命令、私聊文本、媒体消息与四类按钮回调路由从 TelegramAdapter 轮询主循环中剥离。
 * @updated 2026-12-25T09:14:00-08:00
 */
import type { Bot, Context } from 'grammy/web';
import { channelApprovalTokenSchema } from '#shared/channels/channels.js';
import {
  telegramControlSchema,
  telegramEnvelopeSchema,
  type TelegramTransport,
} from '#shared/channels/telegram-lifecycle.js';
import { parseSlashCommand } from '../session-router.mjs';
import type { InboundMessage, OutboundMessageRef, ProjectChoice, TaskChoice } from '../types.mjs';
import {
  decodeChoice,
  decodeTaskChoice,
  isOrdinaryText,
  sanitizeTelegramError,
} from './callback-codec.mjs';
import { TELEGRAM_COMMANDS as commands, type TelegramClientOptions } from './types.mjs';

export interface TelegramHandlerContext {
  bot: Bot;
  trimmed: string;
  me: Bot['botInfo'];
  identity: TelegramTransport;
  lifecycle: TelegramClientOptions['lifecycle'];
  client: TelegramClientOptions;
  emitMessage: (inbound: InboundMessage) => Promise<void>;
  send: (chatId: string, text: string) => Promise<OutboundMessageRef>;
  startTyping: (chatId: string) => void;
  stopTyping: (chatId: string) => void;
}

export function registerTelegramHandlers({
  bot,
  trimmed,
  me,
  identity,
  lifecycle,
  client,
  emitMessage,
  send,
  startTyping,
  stopTyping,
}: TelegramHandlerContext): void {
  const dispatch = async (
    ctx: Context,
    text: string,
    projectAction?: ProjectChoice,
    approvalAction?: InboundMessage['approvalAction'],
    taskAction?: TaskChoice,
    menuAction?: string,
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
      taskAction,
      menuAction,
      approvalAction,
      receivedAt: new Date(msg.date * 1000).toISOString(),
    };
    const command = parseSlashCommand(text);
    const updateId = ctx.update.update_id;
    if (lifecycle && !projectAction && !approvalAction && !taskAction && !menuAction && !command) {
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
        await send(inbound.chatId, client.translate('host.channels.telegramNotAdmitted')).catch(
          () => {},
        );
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
        if (reserved) await emitMessage(inbound);
      } finally {
        // A replay can find a reservation whose response was lost, or whose release failed.
        if (hold) await lifecycle.finishTelegramControl(identity, updateId, chatId);
      }
      return;
    }
    await emitMessage(inbound);
  };

  for (const command of Object.keys(commands)) {
    bot.on('message').command(command, (ctx) => dispatch(ctx, `/${command}`));
  }
  const isPairedMediaChat = async (chatIdStr: string): Promise<boolean> => {
    if (!lifecycle) return false;
    const maybeWithBindings = lifecycle as typeof lifecycle & {
      listBindings?: (channel?: 'telegram') => Promise<Array<{ chatId: string }>>;
    };
    if (typeof maybeWithBindings.listBindings === 'function') {
      const bindings = await maybeWithBindings.listBindings('telegram');
      return bindings.some((binding) => binding.chatId === chatIdStr);
    }
    if (typeof lifecycle.getChannelSession === 'function') {
      const mapping = await lifecycle.getChannelSession('telegram', chatIdStr);
      return mapping !== null;
    }
    return false;
  };

  const downloadTelegramFile = async (
    fileId: string,
    maxBytes = 5_000_000,
    timeoutMs = 30_000,
  ): Promise<Buffer> => {
    const file = await bot.api.getFile(fileId);
    if (!file.file_path) throw new Error('Telegram file_path is missing.');
    const sizeLimitMessage = `文件体积超过 ${Math.round(maxBytes / 1_000_000)}MB 限制。`;
    if (file.file_size && file.file_size > maxBytes) {
      throw new Error(sizeLimitMessage);
    }
    const rootUrl = (client.apiRoot ?? 'https://api.telegram.org').replace(/\/+$/u, '');
    const url = `${rootUrl}/file/bot${trimmed}/${file.file_path}`;
    const res = await client.fetch(url, { signal: AbortSignal.timeout(timeoutMs) });
    if (!res.ok) throw new Error(`下载 Telegram 文件失败（HTTP ${res.status}）。`);
    const contentLengthHeader = res.headers.get('content-length');
    if (contentLengthHeader) {
      const contentLength = Number(contentLengthHeader);
      if (Number.isFinite(contentLength) && contentLength > maxBytes) {
        await res.body?.cancel().catch(() => {});
        throw new Error(sizeLimitMessage);
      }
    }
    if (!res.body) {
      const buf = Buffer.from(await res.arrayBuffer());
      if (buf.length > maxBytes) throw new Error(sizeLimitMessage);
      return buf;
    }
    const reader = res.body.getReader();
    const chunks: Uint8Array[] = [];
    let totalBytes = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (!value) continue;
        totalBytes += value.byteLength;
        if (totalBytes > maxBytes) {
          await reader.cancel().catch(() => {});
          throw new Error(sizeLimitMessage);
        }
        chunks.push(value);
      }
    } finally {
      reader.releaseLock();
    }
    return Buffer.concat(chunks, totalBytes);
  };

  bot.on('message', async (ctx) => {
    const { chat, from } = ctx;
    const isOwnerPrivate = chat.type === 'private' && Boolean(from) && from?.id === chat.id;
    const msg = ctx.message;

    // Multimodal: Voice / Audio -> Gemini STT (paired private chat only)
    const voiceAsset = msg.voice ?? msg.audio;
    if (voiceAsset && isOwnerPrivate && lifecycle?.transcribeTelegramVoice) {
      const chatIdStr = String(chat.id);
      if (!(await isPairedMediaChat(chatIdStr))) {
        await dispatch(ctx, msg.caption?.trim() || '[voice]');
        return;
      }
      startTyping(chatIdStr);
      try {
        const audio = await downloadTelegramFile(voiceAsset.file_id, 6_000_000);
        const { text: transcript } = await lifecycle.transcribeTelegramVoice({
          audioBase64: audio.toString('base64'),
          mimeType: voiceAsset.mime_type || 'audio/ogg',
        });
        await send(chatIdStr, `🎙️ 语音识别：${transcript}`);
        await dispatch(ctx, transcript);
      } catch (error) {
        const reason = sanitizeTelegramError(error, trimmed);
        await send(chatIdStr, `⚠️ 语音转写失败：${reason}`).catch(() => {});
      } finally {
        stopTyping(chatIdStr);
      }
      return;
    }

    // Multimodal: Photo / Document -> upload to bound session attachment + dispatch caption
    if (
      (msg.photo?.length || msg.document) &&
      isOwnerPrivate &&
      lifecycle?.uploadSessionAttachment &&
      lifecycle?.getChannelSession
    ) {
      const chatIdStr = String(chat.id);
      if (!(await isPairedMediaChat(chatIdStr))) {
        await dispatch(ctx, msg.caption?.trim() || '[media]');
        return;
      }
      try {
        const mapping = await lifecycle.getChannelSession('telegram', chatIdStr);
        if (!mapping) {
          await send(
            chatIdStr,
            '⚠️ 当前未绑定会话，请先通过 /menu 绑定项目或会话后再发送图片/文件。',
          );
          return;
        }
        const largestPhoto = msg.photo?.at(-1);
        const fileId = largestPhoto?.file_id ?? msg.document?.file_id;
        if (!fileId) return;
        const fileName = largestPhoto
          ? `telegram-photo-${Date.now()}.jpg`
          : msg.document?.file_name || `telegram-file-${Date.now()}.bin`;
        const bytes = await downloadTelegramFile(fileId, 5_000_000);
        const uploaded = await lifecycle.uploadSessionAttachment(
          mapping.atelierSessionId,
          fileName,
          bytes.toString('base64'),
        );
        const caption = msg.caption?.trim();
        const marker = `[telegram-attachment:${uploaded.id}]`;
        const promptText = caption
          ? `${caption}\n${marker}`
          : `请查看并分析我刚上传的附件：${uploaded.name}\n${marker}`;
        await send(chatIdStr, `📎 已上传附件到当前会话：\`${uploaded.name}\``);
        await dispatch(ctx, promptText);
      } catch (error) {
        const reason = sanitizeTelegramError(error, trimmed);
        await send(chatIdStr, `⚠️ 附件上传失败：${reason}`).catch(() => {});
      }
      return;
    }

    const text = msg.text?.trim();
    if (!text) {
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
  bot.callbackQuery(/^am:/u, async (ctx) => {
    await ctx.answerCallbackQuery().catch(() => undefined);
    const data = ctx.callbackQuery.data;
    if (
      /^am:[a-zA-Z0-9:_-]{1,58}$/u.test(data) &&
      ctx.chat?.type === 'private' &&
      ctx.from.id === ctx.chat.id
    )
      await dispatch(ctx, '/menu', undefined, undefined, undefined, data);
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
}
