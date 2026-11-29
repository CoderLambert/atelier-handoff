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

export function createTelegramInbox(
  store: Store,
  routing: ReturnType<typeof createChannelSessionRouting>,
) {
  const repo = store.repos.telegram;
  const channels = store.channels;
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
        repo.pruneResolved(new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString());
        channels.putTelegramSetting('bot', identity.botId);
        channels.putTelegramSetting('generation', identity.generation);
      }
    });
  }
  async function admit(identity: TelegramTransport, envelope: TelegramEnvelope) {
    const digest = fingerprint(JSON.stringify(envelope));
    const existing = repo.find(identity.botId, envelope.updateId);
    requireTransport(identity);
    if (existing && existing.digest !== digest)
      throw new AppError('TELEGRAM_UPDATE_CONFLICT', 'Telegram update identity conflict.', 409);
    if (existing && existing.state !== 'received') return { paired: existing.state !== 'ignored' };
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
    const row = store.transaction(() => {
      requireTransport(identity);
      if (
        channels.findBinding('telegram', envelope.chatId)?.id !== binding.id ||
        routing.get('telegram', envelope.chatId)?.routeRevision !== mapping.routeRevision
      )
        return repo.admit({ ...envelope, botId: identity.botId, digest, state: 'rejected' });
      return repo.admit({
        ...envelope,
        botId: identity.botId,
        digest,
        bindingId: binding.id,
        routeRevision: mapping.routeRevision,
      });
    });
    if (row.state === 'rejected') return { paired: true };
    if (row.digest !== digest)
      throw new AppError('TELEGRAM_UPDATE_CONFLICT', 'Telegram update identity conflict.', 409);
    if (row.bindingId !== binding.id || row.routeRevision !== mapping.routeRevision) {
      repo.setAdmission(row.id, 'rejected');
      return { paired: true };
    }
    try {
      const result = await routing.send(
        {
          channel: 'telegram',
          chatId: row.chatId,
          routeRevision: mapping.routeRevision,
          privateChat: row.privateChat,
          text: envelope.text,
          idempotencyKey: row.id,
        },
        () => requireTransport(identity),
        row.id,
      );
      if (!result.run && !result.queuedMessage)
        throw new Error('Missing Telegram admission result.');
    } catch (error) {
      requireTransport(identity);
      if (!(error instanceof AppError) || error.status >= 500 || error.retryable) throw error;
      repo.setAdmission(row.id, 'rejected');
      return {
        paired: true,
        rejected:
          channels.findBinding('telegram', envelope.chatId)?.id === binding.id &&
          routing.get('telegram', envelope.chatId)?.routeRevision === mapping.routeRevision,
      };
    }
    return { paired: true };
  }
  function reserveControl(identity: TelegramTransport, updateId: number) {
    return store.transaction(() => {
      requireTransport(identity);
      if (repo.find(identity.botId, updateId)) return false;
      repo.admit({
        botId: identity.botId,
        updateId,
        chatId: '',
        privateChat: false,
        digest: 'control',
        state: 'ignored',
      });
      return true;
    });
  }
  return { connect, requireTransport, admit, reserveControl };
}
