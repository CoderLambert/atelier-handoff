/**
 * @file 定义 Telegram 通道适配器的配置接口与命令常量。
 * @implementation 集中维护 TelegramClientOptions、Bot 命令注册映射与普通私聊文本字段白名单，避免与适配器主逻辑混写。
 * @updated 2026-12-25T11:30:00-08:00
 */
import type { TelegramTransport } from '#shared/channels/telegram-lifecycle.js';
import type { desktop } from '#shared/i18n/catalogs/desktop.js';
import type { ChannelServerClient } from '../server-client.mjs';

export interface TelegramClientOptions {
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
  > & {
    transcribeTelegramVoice?(input: {
      audioBase64: string;
      mimeType: string;
      model?: string;
    }): Promise<{ text: string; model: string }>;
    listBindings?(channel?: 'telegram'): Promise<Array<{ chatId: string }>>;
    getChannelSession?(
      channel: 'telegram',
      chatId: string,
    ): Promise<{ atelierSessionId: string } | null>;
    uploadSessionAttachment?(
      sessionId: string,
      name: string,
      contentBase64: string,
    ): Promise<{ id: string; name: string }>;
  };
  translate(
    key: Extract<keyof typeof desktop, `host.channels.telegram${string}`>,
    values?: { code: string | number },
    locale?: 'en' | 'zh-CN',
  ): string;
}

export const TELEGRAM_COMMANDS = {
  menu: 'host.channels.telegramCommandMenu',
  status: 'host.channels.telegramCommandStatus',
  stop: 'host.channels.telegramCommandStop',
} as const;

// Fail closed on new Telegram message shapes, without changing their standalone admission.
export const ORDINARY_TEXT_FIELDS = new Set([
  'message_id',
  'date',
  'chat',
  'from',
  'text',
  'entities',
  'link_preview_options',
]);
