/**
 * @file 决定 Telegram 普通文本批次的接续与封口。
 * @implementation 按运行时接收时间、授权归属和输入上限判断；不持有计时器或数据库。
 * @updated 2026-11-30T14:00:00+08:00
 */
import { composerTextLimit } from '../../../../shared/message-quotes.js';

export const telegramBatchIdleMs = 300;
export const telegramBatchMaxWaitMs = 1500;
export const telegramBatchMaxMessages = 8;
export const telegramBatchSeparator = '\n\n';
export const telegramBacklogLimit = 20;

type Scope = { senderId: string | null; bindingId: string | null; routeRevision: string | null };

export function extendTelegramBatch(
  head: Scope & { batchDueAt: number | null; createdAt: string },
  next: Scope & { text: string },
  members: readonly { text: string | null }[],
  now: number,
): number | undefined {
  const due = head.batchDueAt;
  if (
    due === null ||
    now >= due ||
    head.senderId !== next.senderId ||
    head.bindingId !== next.bindingId ||
    head.routeRevision !== next.routeRevision ||
    members.length >= telegramBatchMaxMessages
  )
    return undefined;
  const length = members.reduce(
    (sum, member) => sum + (member.text?.length ?? 0) + telegramBatchSeparator.length,
    next.text.length,
  );
  if (length > composerTextLimit) return undefined;
  return members.length + 1 === telegramBatchMaxMessages || length === composerTextLimit
    ? now
    : Math.min(now + telegramBatchIdleMs, Date.parse(head.createdAt) + telegramBatchMaxWaitMs);
}
