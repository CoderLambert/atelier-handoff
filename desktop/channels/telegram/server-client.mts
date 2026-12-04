/**
 * @file 封装 Telegram 通道专属的服务端 HTTP 控制与投递接口。
 * @implementation 将 Telegram 入站接收、控制边界、审批认领、投递队列、告警确认与语音转写端点从通用 ChannelServerClient 中物理分离。
 * @updated 2026-12-03T23:51:00-06:00
 */
import { z } from 'zod';
import type { ChannelBoundChat } from '../../../shared/channels.js';
import { uiLocaleSchema } from '../../../shared/i18n/locale.js';
import {
  telegramApprovalOfferSchema,
  telegramControlFinishSchema,
  telegramControlSchema,
  telegramDeliveryOfferSchema,
  type TelegramDeliveryRequest,
  type TelegramDeliveryResult,
  type TelegramEnvelope,
  type TelegramTransport,
} from '../../../shared/telegram-lifecycle.js';
import {
  telegramScheduleAlertSchema,
  type TelegramScheduleAlert,
} from '../../../shared/schedules.js';

export type ServerJsonRequester = <T>(
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE',
  path: string,
  payload?: unknown,
  retryOnToken?: boolean,
) => Promise<T>;

export class TelegramServerClient {
  constructor(
    private readonly requestJson: ServerJsonRequester,
    private readonly getLocale: () => unknown = () => undefined,
  ) {}

  async connectTelegram(identity: TelegramTransport): Promise<void> {
    await this.requestJson('POST', '/api/channels/telegram/connect', identity);
  }

  async admitTelegram(identity: TelegramTransport, envelope: TelegramEnvelope) {
    return z
      .object({ paired: z.boolean(), rejected: z.boolean().optional() })
      .parse(
        await this.requestJson('POST', '/api/channels/telegram/ingress', { ...identity, envelope }),
      );
  }

  async reserveTelegramControl(
    identity: TelegramTransport,
    updateId: number,
    chatId?: string,
    hold?: boolean,
  ): Promise<boolean> {
    const input = telegramControlSchema.parse({ ...identity, updateId, chatId, hold });
    return z
      .object({ reserved: z.boolean() })
      .parse(await this.requestJson('POST', '/api/channels/telegram/control', input)).reserved;
  }

  async finishTelegramControl(
    identity: TelegramTransport,
    updateId: number,
    chatId: string,
  ): Promise<void> {
    const input = telegramControlFinishSchema.parse({ ...identity, updateId, chatId });
    await this.requestJson('POST', '/api/channels/telegram/finish-control', input);
  }

  async listTelegramScheduleAlerts(identity: TelegramTransport): Promise<TelegramScheduleAlert[]> {
    return z
      .object({ items: z.array(telegramScheduleAlertSchema) })
      .parse(await this.requestJson('POST', '/api/channels/telegram/schedule-alerts', identity))
      .items;
  }

  async ackTelegramScheduleAlert(identity: TelegramTransport, id: string): Promise<boolean> {
    return z.object({ acked: z.boolean() }).parse(
      await this.requestJson('POST', '/api/channels/telegram/ack-schedule-alert', {
        ...identity,
        id,
      }),
    ).acked;
  }

  async listTelegramApprovals(identity: TelegramTransport) {
    return z
      .object({ items: z.array(telegramApprovalOfferSchema) })
      .parse(await this.requestJson('POST', '/api/channels/telegram/approvals', identity)).items;
  }

  async claimTelegramApproval(identity: TelegramTransport, sourceId: string, permissionId: string) {
    return z.object({ claimed: z.boolean() }).parse(
      await this.requestJson('POST', '/api/channels/telegram/claim-approval', {
        ...identity,
        sourceId,
        permissionId,
      }),
    ).claimed;
  }

  async nextTelegramDelivery(identity: TelegramTransport) {
    return z.object({ items: z.array(telegramDeliveryOfferSchema) }).parse(
      await this.requestJson('POST', '/api/channels/telegram/outbox', {
        ...identity,
        locale: uiLocaleSchema.catch('zh-CN').parse(this.getLocale()),
      }),
    ).items;
  }

  async claimTelegramDelivery(input: TelegramDeliveryRequest) {
    return z
      .object({ claimed: z.boolean() })
      .parse(await this.requestJson('POST', '/api/channels/telegram/claim', input)).claimed;
  }

  async finishTelegramDelivery(input: TelegramDeliveryResult): Promise<void> {
    await this.requestJson('POST', '/api/channels/telegram/finish', input);
  }

  async stopTelegram(identity: TelegramTransport, target: ChannelBoundChat) {
    return z
      .object({ stopped: z.boolean() })
      .parse(
        await this.requestJson('POST', '/api/channels/telegram/stop', { ...identity, ...target }),
      ).stopped;
  }

  async transcribeTelegramVoice(input: {
    audioBase64: string;
    mimeType: string;
    model?: string;
  }): Promise<{ text: string; model: string }> {
    return await this.requestJson<{ text: string; model: string }>(
      'POST',
      '/api/channels/telegram/transcribe',
      input,
    );
  }
}
