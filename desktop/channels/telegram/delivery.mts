/**
 * @file 通过运行时 HTTP 领取并投递 Telegram 回复分片。
 * @implementation 固定连接代次，每个分片经 CAS 后只调用一次 Bot API，回执不明时不自行重发。
 * @updated 2026-11-30T02:11:00+08:00
 */
import { setTimeout as delay } from 'node:timers/promises';
import { GrammyError } from 'grammy/web';
import {
  telegramDeliveryResultSchema,
  type TelegramDeliveryOffer,
  type TelegramDeliveryRequest,
  type TelegramDeliveryResult,
  type TelegramTransport,
} from '#shared/channels/telegram-lifecycle.js';
import { ChannelRuntimeError } from '../runtime-error.mjs';

export interface TelegramDeliveryClient {
  nextTelegramDelivery(identity: TelegramTransport): Promise<TelegramDeliveryOffer[]>;
  claimTelegramDelivery(input: TelegramDeliveryRequest): Promise<boolean>;
  finishTelegramDelivery(input: TelegramDeliveryResult): Promise<void>;
}

export interface TelegramDeliveryOptions {
  identity: TelegramTransport;
  signal: AbortSignal;
  client: TelegramDeliveryClient;
  /** Send exactly one offer with the Bot for this generation, without transport-level retries. */
  send(offer: TelegramDeliveryOffer): Promise<string>;
  /** Refresh authorized pending approvals independently of active replies. */
  showApprovals?(identity: TelegramTransport, signal: AbortSignal): void | Promise<void>;
  /** Override the abortable delay between poll cycles. */
  wait?(milliseconds: number, signal: AbortSignal): Promise<void>;
}

const pollIntervalMs = 250;
const reconnectDelayMs = 1000;
const minRetryAfterMs = 1000;
const maxRetryAfterMs = 3_600_000;
const messageIdSchema = telegramDeliveryResultSchema.shape.messageId.unwrap();

type DeliveryOutcome = Pick<TelegramDeliveryResult, 'outcome' | 'messageId' | 'retryAfterMs'>;

async function sendOnce(
  send: TelegramDeliveryOptions['send'],
  offer: TelegramDeliveryOffer,
): Promise<DeliveryOutcome> {
  try {
    const receipt = messageIdSchema.safeParse(await send(offer));
    return receipt.success ? { outcome: 'sent', messageId: receipt.data } : { outcome: 'unknown' };
  } catch (error) {
    if (error instanceof GrammyError) {
      if (error.error_code === 429) {
        const seconds = error.parameters.retry_after;
        const milliseconds = Number.isFinite(seconds) ? Math.ceil((seconds ?? 0) * 1000) : 0;
        return {
          outcome: 'retry',
          retryAfterMs: Math.min(maxRetryAfterMs, Math.max(minRetryAfterMs, milliseconds)),
        };
      }
      if (error.error_code >= 400 && error.error_code < 500) return { outcome: 'suppressed' };
    }
    return { outcome: 'unknown' };
  }
}

/** Abort before retiring this generation. In-flight calls settle, but do not start further work. */
export async function runTelegramDelivery({
  identity: { botId, generation },
  signal,
  client,
  send,
  showApprovals,
  wait = (milliseconds, signal) => delay(milliseconds, undefined, { signal }),
}: TelegramDeliveryOptions): Promise<void> {
  while (!signal.aborted) {
    let waitMs = pollIntervalMs;
    try {
      await showApprovals?.({ botId, generation }, signal);
      const offers = await client.nextTelegramDelivery({ botId, generation });
      for (const offer of offers) {
        if (signal.aborted) return;
        const input = { botId, generation, id: offer.id, part: offer.part };
        const claimed = await client.claimTelegramDelivery(input);
        if (signal.aborted) return;
        if (claimed !== true) continue;
        const result = await sendOnce(send, offer);
        if (signal.aborted) return;
        // Honor the Bot API cooldown even if the runtime receipt is lost. Resume with a new poll.
        const retryAfterMs = result.retryAfterMs;
        if (retryAfterMs !== undefined) waitMs = retryAfterMs;
        await client.finishTelegramDelivery({ ...input, ...result });
        if (retryAfterMs !== undefined) break;
      }
    } catch (error) {
      if (error instanceof ChannelRuntimeError && error.code === 'TELEGRAM_TRANSPORT_CHANGED')
        return;
      // A lost claim or finish receipt can hide a committed write. Discard the batch and
      // ask the runtime for eligible offers again; leave orphaned claims to runtime recovery.
      waitMs = Math.max(waitMs, reconnectDelayMs);
    }
    if (signal.aborted) return;
    try {
      await wait(waitMs, signal);
    } catch (error) {
      if (!signal.aborted) throw error;
    }
  }
}
