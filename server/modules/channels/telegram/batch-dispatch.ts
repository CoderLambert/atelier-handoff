/**
 * @file 将到期的 Telegram 持久文本批次交给共享会话队列。
 * @implementation 单个运行时唤醒器只读持久截止时间；派发以首条编号幂等并在提交前复查控制围栏。
 * @updated 2026-11-30T14:00:00+08:00
 */
import { AppError } from '#shared/errors.js';
import type { Store } from '#server/store.js';
import { requireChannelQueueRoute } from '#server/infra/store/channel-queue-route.js';
import type { createChannelSessionRouting } from '../session-routing.js';
import { telegramBatchSeparator } from './text-batch.js';

type Receipt = NonNullable<ReturnType<Store['repos']['telegram']['findById']>>;
const retryMs = 1_000;

export function createTelegramBatchDispatch(
  store: Store,
  routing: Pick<ReturnType<typeof createChannelSessionRouting>, 'send'>,
) {
  const repo = store.repos.telegram;
  let botId: string | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let inFlight: Promise<void> | undefined;
  let closed = false;

  function arm(minimumDelay = 0) {
    clearTimeout(timer);
    if (closed || !botId || inFlight) return;
    const next = repo.batches.nextHead(botId);
    if (next?.batchDueAt == null) return;
    timer = setTimeout(
      () => {
        if (closed) return;
        inFlight = drain()
          .then(
            () => 0,
            () => {
              console.error('[telegram] Could not advance persisted text batches.');
              return retryMs;
            },
          )
          .then((delay) => {
            inFlight = undefined;
            arm(delay);
          });
      },
      Math.max(minimumDelay, next.batchDueAt - Date.now()),
    );
    timer.unref();
  }

  function verify(head: Receipt) {
    if (closed) throw new AppError('SHUTTING_DOWN', 'Runtime is shutting down.', 503);
    const fresh = repo.findById(head.id);
    if (fresh?.state !== 'received' || fresh.batchControl !== null)
      throw new AppError('TELEGRAM_BATCH_CHANGED', 'Telegram batch changed.', 409, true);
    if (!head.bindingId || !head.routeRevision || !head.batchSessionId)
      throw new AppError('CHANNEL_ROUTE_CHANGED', 'Telegram route changed.', 409);
    requireChannelQueueRoute(
      store,
      {
        channel: 'telegram',
        chatId: head.chatId,
        bindingId: head.bindingId,
        routeRevision: head.routeRevision,
        sourceId: head.id,
      },
      head.batchSessionId,
    );
    return head.routeRevision;
  }

  async function dispatch(head: Receipt) {
    try {
      const revision = verify(head);
      const members = repo.batches.members(head.id);
      const result = await routing.send(
        {
          channel: 'telegram',
          chatId: head.chatId,
          routeRevision: revision,
          privateChat: head.privateChat,
          text: members.map(({ text }) => text).join(telegramBatchSeparator),
          idempotencyKey: head.id,
        },
        () => {
          verify(head);
        },
        head.id,
      );
      if (!result.run && !result.queuedMessage)
        throw new Error('Missing Telegram batch admission.');
    } catch (error) {
      if (closed) return;
      if (error instanceof AppError && error.code === 'TELEGRAM_BATCH_CHANGED') return;
      store.transaction(() => {
        if (repo.findById(head.id)?.state !== 'received') return;
        if (error instanceof AppError && error.status < 500 && !error.retryable)
          repo.batches.reject(head.id, error.code, error.code !== 'CHANNEL_ROUTE_CHANGED');
        else repo.batches.retry(head.id, Date.now() + retryMs);
      });
    }
  }

  async function drain() {
    for (let count = 0; count < 20 && !closed && botId; count++) {
      const now = Date.now();
      const next = repo.batches.nextHead(botId);
      if (next?.batchDueAt == null || next.batchDueAt > now) return;
      const head = store.transaction(() => repo.batches.closeIfDue(next.id, now));
      if (head) await dispatch(head);
    }
  }

  return {
    connect(id: string) {
      botId = id;
      arm();
    },
    wake: arm,
    async close() {
      closed = true;
      clearTimeout(timer);
      await inFlight;
    },
  };
}
