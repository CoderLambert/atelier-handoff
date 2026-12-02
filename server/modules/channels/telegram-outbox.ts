/**
 * @file 从持久 Telegram 回执和运行终态投影待发分片。
 * @implementation 先复核来源与路由，再以分片条件领取；未知发送结果不自动重放。
 * @updated 2026-12-02T09:46:00-06:00
 */
import { desktop } from '../../../shared/i18n/catalogs/desktop.js';
import type { UiLocale } from '../../../shared/i18n/locale.js';
import type { ChannelApprovalPreviewRequest } from '../../../shared/channels.js';
import {
  canConfigurePrivateTelegramMode,
  splitTelegramMessage,
  TELEGRAM_STREAM_CHUNK_LENGTH,
} from '../../../shared/channels.js';
import { currentChannelRouteSession } from './route-session.js';
import type {
  TelegramDeliveryOffer,
  TelegramDeliveryRequest,
  TelegramDeliveryResult,
  TelegramTransport,
} from '../../../shared/telegram-lifecycle.js';
import { activeStatuses, AppError } from '../../../shared/types.js';
import type { Store } from '../../store.js';
import { readTelegramReply } from './telegram-reply.js';
import { requireChannelQueueRoute } from './queue-route.js';

type TelegramRow = NonNullable<ReturnType<Store['repos']['telegram']['findById']>>;

export function createTelegramOutbox(
  store: Store,
  requireTransport: (identity: TelegramTransport) => void,
) {
  const repo = store.repos.telegram;
  function content(row: TelegramRow, locale: UiLocale = 'zh-CN'): string[] | undefined {
    const t = (key: keyof typeof desktop) => desktop[key][locale === 'en' ? 1 : 0];
    if (row.batchError) return [t('host.channels.telegramNotAdmitted')];
    if (row.nextPart === 0) {
      const count = row.batchId ? repo.batches.members(row.id).length : 1;
      if (count > 1) return [t('host.channels.batchQueued').replace('{{count}}', String(count))];
      if (!row.runId && row.queueId) {
        const route = store.channels.getSession('telegram', row.chatId);
        const activeRun = route
          ? store.repos.runs.findActiveBySession(route.atelierSessionId)
          : undefined;
        if (activeRun) {
          const awaitingApproval =
            activeRun.status === 'awaiting_permission' ||
            store.repos.permissions.listPendingByRun(activeRun.id).length > 0;
          return [
            t(
              awaitingApproval
                ? 'host.channels.telegramQueuedBehindApproval'
                : 'host.channels.telegramQueuedBehindRun',
            ),
          ];
        }
      }
      return [t('host.channels.telegramQueued')];
    }
    if (!row.runId) {
      if (!row.queueId) return undefined;
      const route = store.channels.getSession('telegram', row.chatId);
      if (!route || store.repos.messageQueue.findPending(route.atelierSessionId, row.queueId))
        return undefined;
      return [t('host.channels.telegramWithdrawn')];
    }
    const run = readTelegramReply(store, row.runId);
    if (!run) return [t('host.channels.telegramFailed')];
    if (activeStatuses.includes(run.status)) return undefined;
    const status = t(
      run.status === 'stopped'
        ? 'host.channels.telegramStopped'
        : run.status === 'interrupted'
          ? 'host.channels.telegramInterrupted'
          : run.status === 'failed'
            ? 'host.channels.telegramFailed'
            : 'host.channels.telegramCompleted',
    );
    const text = run.textKnown ? run.text.trim() : undefined;
    if (!text) return [status];
    const parts = splitTelegramMessage(text, TELEGRAM_STREAM_CHUNK_LENGTH);
    return run.status === 'completed' ? parts : [...parts, status];
  }
  function canDeliver(row: TelegramRow) {
    if (!row.bindingId || !row.routeRevision) return false;
    try {
      requireChannelQueueRoute(store, {
        channel: 'telegram',
        chatId: row.chatId,
        bindingId: row.bindingId,
        routeRevision: row.routeRevision,
        sourceId: row.id,
      });
      return true;
    } catch (error) {
      if (error instanceof AppError && error.code === 'CHANNEL_ROUTE_CHANGED') return false;
      throw error;
    }
  }
  function offer(row: TelegramRow, locale?: UiLocale): TelegramDeliveryOffer | undefined {
    if (!canDeliver(row)) {
      repo.suppressDelivery(row.id, row.nextPart);
      return undefined;
    }
    const text = content(row, locale)?.[Math.max(0, row.nextPart - 1)];
    return text === undefined
      ? undefined
      : {
          id: row.id,
          chatId: row.chatId,
          sourceMessageId: row.sourceMessageId,
          part: row.nextPart,
          text,
        };
  }
  const approvalKey = (id: string) => `approval-offered:${id}`;
  function approvalOffer(identity: TelegramTransport, runId: string, permissionId: string) {
    if (store.channels.telegramSetting(approvalKey(permissionId))) return undefined;
    const row = repo.findByRun(identity.botId, runId);
    if (
      row?.privateChat &&
      row.senderId === row.chatId &&
      row.bindingId &&
      row.routeRevision &&
      canDeliver(row) &&
      store.channels.mobileApprovalRevision(row.bindingId)
    ) {
      return {
        channel: 'telegram',
        chatId: row.chatId,
        bindingId: row.bindingId,
        routeRevision: row.routeRevision,
        runId,
        permissionId,
        sourceId: row.id,
      } satisfies ChannelApprovalPreviewRequest & { sourceId: string };
    }
    let run;
    try {
      run = store.get('runs', runId);
    } catch {
      return undefined;
    }
    if (!activeStatuses.includes(run.status)) return undefined;
    for (const route of store.channels.listSessions('telegram')) {
      if (
        route.atelierSessionId !== run.sessionId ||
        !route.routeRevision ||
        !canConfigurePrivateTelegramMode(route.chatId) ||
        !currentChannelRouteSession(store, route)
      )
        continue;
      const targetMatches =
        route.targetKind === 'project'
          ? route.projectId === run.projectId
          : route.targetKind === 'assistant'
            ? run.projectId === null
            : false;
      if (!targetMatches) continue;
      const binding = store.channels.findBinding('telegram', route.chatId);
      if (!binding || !store.channels.mobileApprovalRevision(binding.id)) continue;
      return {
        channel: 'telegram',
        chatId: route.chatId,
        bindingId: binding.id,
        routeRevision: route.routeRevision,
        runId,
        permissionId,
        sourceId: route.routeRevision,
      } satisfies ChannelApprovalPreviewRequest & { sourceId: string };
    }
    return undefined;
  }
  let cursor = 0;
  return {
    list(identity: TelegramTransport & { locale?: UiLocale }) {
      requireTransport(identity);
      repo.expireSending(identity.botId, Date.now());
      const rows = repo.listTracked(identity.botId, 40, cursor);
      cursor = rows.length === 40 ? (rows.at(-1)?.seq ?? 0) : 0;
      return rows.flatMap((row) => {
        const item = offer(row, identity.locale);
        return item ? [item] : [];
      });
    },
    listApprovals(identity: TelegramTransport) {
      requireTransport(identity);
      return store.repos.permissions
        .listPending()
        .flatMap((permission) => {
          const offer = approvalOffer(identity, permission.runId, permission.id);
          return offer ? [offer] : [];
        })
        .slice(0, 20);
    },
    claimApproval(identity: TelegramTransport, sourceId: string, permissionId: string) {
      return store.transaction(() => {
        requireTransport(identity);
        const permission = store.repos.permissions
          .listPending()
          .find(({ id }) => id === permissionId);
        if (!permission) return false;
        const offer = approvalOffer(identity, permission.runId, permissionId);
        if (offer?.sourceId !== sourceId) return false;
        store.channels.putTelegramSetting(approvalKey(permissionId), sourceId);
        return true;
      });
    },
    claim(input: TelegramDeliveryRequest) {
      return store.transaction(() => {
        requireTransport(input);
        const row = repo.findById(input.id);
        if (row?.botId !== input.botId || row.nextPart !== input.part || !offer(row)) return false;
        return repo.claimDelivery(row.id, input.part) === 1;
      });
    },
    finish(input: TelegramDeliveryResult) {
      requireTransport(input);
      const row = repo.findById(input.id);
      if (row?.botId !== input.botId)
        throw new AppError('NOT_FOUND', 'Telegram receipt not found.', 404);
      if (input.outcome === 'suppressed') {
        if (input.part === 0 && !row.batchError) repo.finishDelivery(row.id, input.part, {});
        else repo.suppressDelivery(row.id, input.part, 'sending');
      } else if (input.outcome === 'sent') {
        const parts = content(row);
        repo.finishDelivery(row.id, input.part, {
          messageId: input.messageId,
          final:
            Boolean(row.batchError) ||
            (input.part >= 1 && parts !== undefined && input.part === parts.length),
        });
      } else if (
        input.part === 0 &&
        !row.batchError &&
        input.outcome === 'unknown' &&
        repo.settleUncertainAcknowledgement(row.id, 'sending')
      ) {
        // Do not resend the uncertain acknowledgement. The final answer is a distinct send.
      } else
        repo.finishDelivery(row.id, input.part, {
          retryable: input.outcome === 'retry',
          retryAt: Date.now() + (input.retryAfterMs ?? 1000),
        });
    },
  };
}
