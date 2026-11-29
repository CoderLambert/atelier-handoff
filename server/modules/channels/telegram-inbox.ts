/**
 * @file 受理 Telegram 正文并关联运行时队列。
 * @implementation 用入站回执作为稳定请求号，路由失效时不改投，回执丢失时查询现有队列或 Run。
 * @updated 2026-11-30T02:00:00+08:00
 */
import { AppError } from '../../../shared/errors.js';
import type { TelegramEnvelope, TelegramTransport } from '../../../shared/telegram-lifecycle.js';
import { fingerprint } from '../../files.js';
import type { Store } from '../../store.js';
import type { createChannelSessionRouting } from './session-routing.js';
import { createTelegramBatchDispatch } from './telegram-batch-dispatch.js';
import {
  extendTelegramBatch,
  telegramBacklogLimit,
  telegramBatchIdleMs,
} from './telegram-text-batch.js';

export function createTelegramInbox(
  store: Store,
  routing: ReturnType<typeof createChannelSessionRouting>,
  { batchEnabled = process.env.ATELIER_TELEGRAM_TEXT_BATCH !== '0', now = Date.now } = {},
) {
  const repo = store.repos.telegram;
  const channels = store.channels;
  const dispatch = createTelegramBatchDispatch(store, routing);

  function contentDigest(envelope: TelegramEnvelope) {
    // The desktop's classification is transport metadata, not the identity of an update.
    const { batchable: _batchable, ...legacy } = envelope;
    return fingerprint(JSON.stringify(legacy));
  }

  function buffer(
    row: NonNullable<ReturnType<typeof repo.findById>>,
    sessionId: string,
    eligible: boolean,
    receivedAt: number,
  ) {
    const head = repo.batches.openHead(row.botId, row.chatId);
    if (head && eligible && row.text) {
      const due = extendTelegramBatch(
        head,
        { ...row, text: row.text },
        repo.batches.members(head.id),
        receivedAt,
      );
      if (due !== undefined) {
        if (repo.batches.append(row.id, head.id, sessionId, due) !== 1)
          throw new Error('Could not persist Telegram batch member.');
        if (due <= receivedAt) repo.batches.sealChat(row.botId, row.chatId, receivedAt);
        return;
      }
    }
    if (head) repo.batches.sealChat(row.botId, row.chatId, receivedAt);
    if (
      repo.batches.start(
        row.id,
        sessionId,
        receivedAt + (eligible ? telegramBatchIdleMs : 0),
        eligible,
      ) !== 1
    )
      throw new Error('Could not persist Telegram batch head.');
  }
  const requireTransport = ({ botId, generation }: TelegramTransport) => {
    if (
      channels.telegramSetting('bot') !== botId ||
      channels.telegramSetting('generation') !== generation
    )
      throw new AppError('TELEGRAM_TRANSPORT_CHANGED', 'Telegram connection has changed.', 409);
  };
  function connect(identity: TelegramTransport) {
    store.transaction(() => {
      const prior = channels.telegramSetting('bot');
      if (prior !== identity.botId && channels.listBindings('telegram').length)
        throw new AppError(
          'TELEGRAM_REPAIR_REQUIRED',
          '请在桌面解除旧 Telegram 配对后重新启用，以验证 Bot 归属。',
          409,
        );
      if (channels.telegramSetting('generation') !== identity.generation) {
        repo.recoverSending(identity.botId);
        repo.batches.retireHolds(identity.botId);
        repo.pruneResolved(new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString());
        channels.putTelegramSetting('bot', identity.botId);
        channels.putTelegramSetting('generation', identity.generation);
      }
    });
    dispatch.connect(identity.botId);
  }
  async function admit(identity: TelegramTransport, envelope: TelegramEnvelope) {
    const digest = contentDigest(envelope);
    const existing = repo.find(identity.botId, envelope.updateId);
    requireTransport(identity);
    if (existing && existing.digest !== digest)
      throw new AppError('TELEGRAM_UPDATE_CONFLICT', 'Telegram update identity conflict.', 409);
    if (existing && (existing.state !== 'received' || existing.batchId))
      return { paired: existing.state !== 'ignored' };
    const binding = channels.findBinding('telegram', envelope.chatId);
    if (
      !binding ||
      (Number(envelope.chatId) > 0 &&
        (!envelope.privateChat || envelope.chatId !== envelope.senderId))
    ) {
      if (!existing) repo.admit({ ...envelope, botId: identity.botId, digest, state: 'ignored' });
      else repo.setAdmission(existing.id, 'ignored');
      return { paired: false };
    }
    let mapping;
    try {
      mapping = existing
        ? routing.get('telegram', envelope.chatId)
        : await routing.resolve({
            channel: 'telegram',
            chatId: envelope.chatId,
            bindingId: binding.id,
            fresh: false,
          });
    } catch (error) {
      requireTransport(identity);
      if (!(error instanceof AppError) || error.status >= 500 || error.retryable) throw error;
      repo.admit({ ...envelope, botId: identity.botId, digest, state: 'rejected' });
      return {
        paired: true,
        rejected: channels.findBinding('telegram', envelope.chatId)?.id === binding.id,
      };
    }
    requireTransport(identity);
    if (!mapping) {
      if (existing) repo.setAdmission(existing.id, 'rejected');
      return { paired: true };
    }
    const row = store.transaction(
      (): {
        row: NonNullable<ReturnType<typeof repo.findById>>;
        rejected?: boolean;
        buffered?: boolean;
      } => {
        requireTransport(identity);
        if (
          channels.findBinding('telegram', envelope.chatId)?.id !== binding.id ||
          routing.get('telegram', envelope.chatId)?.routeRevision !== mapping.routeRevision
        )
          return {
            row: repo.admit({ ...envelope, botId: identity.botId, digest, state: 'rejected' }),
          };
        const current = repo.find(identity.botId, envelope.updateId);
        if (current) return { row: current, rejected: false };
        const receivedAt = now();
        const buffered = repo.batches.countBuffered(mapping.atelierSessionId);
        const eligible = batchEnabled && envelope.batchable === true && envelope.privateChat;
        const useBuffer = envelope.batchable !== undefined || buffered > 0;
        if (buffered + repo.countQueued(mapping.atelierSessionId) >= telegramBacklogLimit) {
          repo.batches.sealChat(identity.botId, envelope.chatId, receivedAt);
          return {
            row: repo.admit({ ...envelope, botId: identity.botId, digest, state: 'rejected' }),
            rejected: true,
          };
        }
        const saved = repo.admit({
          ...envelope,
          botId: identity.botId,
          digest,
          bindingId: binding.id,
          routeRevision: mapping.routeRevision,
          createdAt: new Date(receivedAt).toISOString(),
        });
        if (useBuffer) buffer(saved, mapping.atelierSessionId, eligible, receivedAt);
        return { row: saved, rejected: false, buffered: useBuffer };
      },
    );
    dispatch.wake();
    if (row.rejected) return { paired: true, rejected: true };
    if (row.row.digest !== digest)
      throw new AppError('TELEGRAM_UPDATE_CONFLICT', 'Telegram update identity conflict.', 409);
    if (row.buffered || row.row.batchId) return { paired: true };
    const receipt = row.row;
    if (receipt.state !== 'received') return { paired: receipt.state !== 'ignored' };
    if (receipt.bindingId !== binding.id || receipt.routeRevision !== mapping.routeRevision) {
      repo.setAdmission(receipt.id, 'rejected');
      return { paired: true };
    }
    try {
      const result = await routing.send(
        {
          channel: 'telegram',
          chatId: receipt.chatId,
          routeRevision: mapping.routeRevision,
          privateChat: receipt.privateChat,
          text: envelope.text,
          idempotencyKey: receipt.id,
        },
        () => requireTransport(identity),
        receipt.id,
      );
      if (!result.run && !result.queuedMessage)
        throw new Error('Missing Telegram admission result.');
    } catch (error) {
      requireTransport(identity);
      if (!(error instanceof AppError) || error.status >= 500 || error.retryable) throw error;
      repo.setAdmission(receipt.id, 'rejected');
      return {
        paired: true,
        rejected:
          channels.findBinding('telegram', envelope.chatId)?.id === binding.id &&
          routing.get('telegram', envelope.chatId)?.routeRevision === mapping.routeRevision,
      };
    }
    return { paired: true };
  }
  function reserveControl(
    identity: TelegramTransport,
    updateId: number,
    chatId?: string,
    hold?: boolean,
  ) {
    const reserved = store.transaction(() => {
      requireTransport(identity);
      if (repo.find(identity.botId, updateId)) return false;
      if (chatId && channels.findBinding('telegram', chatId))
        repo.batches.sealChat(identity.botId, chatId, now(), hold ? updateId : undefined);
      repo.admit({
        botId: identity.botId,
        updateId,
        chatId: chatId ?? '',
        privateChat: false,
        digest: 'control',
        state: 'ignored',
      });
      return true;
    });
    dispatch.wake();
    return reserved;
  }
  function finishControl(identity: TelegramTransport, updateId: number, chatId: string) {
    requireTransport(identity);
    repo.batches.releaseControl(identity.botId, chatId, updateId);
    dispatch.wake();
  }
  return { connect, requireTransport, admit, reserveControl, finishControl, close: dispatch.close };
}
