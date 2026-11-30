/**
 * @file 复核已接收通道消息所绑定的项目会话和配对版本。
 * @implementation 由运行时在入队、派发和后续工具操作之前基于原始路由复核，绝不自动改投。
 * @updated 2026-11-30T00:00:00+08:00
 */
import type { ChannelQueueRoute } from '../../../shared/channels.js';
import { AppError } from '../../../shared/errors.js';
import type { Store } from '../../store.js';
import { activeChannelSession } from './route-session.js';

export function requireChannelQueueRoute(
  store: Pick<Store, 'get' | 'repos' | 'sideChats'>,
  source: ChannelQueueRoute,
  sessionId?: string,
) {
  const receipt = source.sourceId ? store.repos.telegram.findById(source.sourceId) : undefined;
  if (
    source.sourceId &&
    (!receipt ||
      receipt.botId !== store.repos.channels.telegramSetting('bot') ||
      receipt.bindingId !== source.bindingId ||
      receipt.routeRevision !== source.routeRevision ||
      receipt.chatId !== source.chatId)
  ) {
    throw new AppError(
      'CHANNEL_ROUTE_CHANGED',
      'Telegram source no longer belongs to the active route.',
      409,
    );
  }
  const binding = store.repos.channels.findBinding(source.channel, source.chatId);
  const route = store.repos.channels.getSession(source.channel, source.chatId);
  const session = route && activeChannelSession(store, route.atelierSessionId);
  if (
    binding?.id !== source.bindingId ||
    !route?.routeRevision ||
    route.routeRevision !== source.routeRevision ||
    !session ||
    session.projectId !== route.projectId ||
    (sessionId !== undefined && route.atelierSessionId !== sessionId)
  ) {
    throw new AppError('CHANNEL_ROUTE_CHANGED', '会话关联已变化，请重新发送。', 409);
  }
  return route;
}
