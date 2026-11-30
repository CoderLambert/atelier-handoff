/**
 * @file 协调会话删除时的通道路由解绑和投递失效。
 * @implementation 保留配对与项目路由占位；撤销旧版本投递并清除保留的助手引用。
 * @updated 2026-11-30T00:00:00+08:00
 */
import { createHash, randomUUID } from 'node:crypto';
import { channelAssistantProjectId } from '../../../shared/channels.js';
import type { Store } from '../../store.js';
import type { SessionDeletionParticipant } from '../sessions/deletion-types.js';
import { detachedChannelTarget } from './route-session.js';

export function createChannelDeletionParticipant(
  store: Pick<Store, 'repos' | 'event'>,
): SessionDeletionParticipant {
  const { channels, telegram } = store.repos;
  return {
    inspect(sessionId) {
      return channels.listDeletionReferences(sessionId).flatMap((route) => {
        const activeTarget = route.atelierSessionId === sessionId;
        const assistant = route.projectId === channelAssistantProjectId;
        const ref = {
          kind: 'detach' as const,
          sessionId,
          referenceId:
            route.bindingId ??
            createHash('sha256')
              .update(JSON.stringify([route.channel, route.chatId]))
              .digest('hex'),
          revision: route.routeRevision,
        };
        return [
          ...(activeTarget
            ? [{ ...ref, code: assistant ? 'channel_recreate' : 'channel_reselect' }]
            : []),
          ...(route.assistantSessionId === sessionId && !(assistant && activeTarget)
            ? [{ ...ref, code: 'channel_assistant_reference' }]
            : []),
        ];
      });
    },
    detach(sessionId) {
      for (const route of channels.listDeletionReferences(sessionId)) {
        const routeRevision = randomUUID();
        const changed = channels.detachDeletedTarget({
          channel: route.channel,
          chatId: route.chatId,
          sessionId,
          expectedRevision: route.routeRevision,
          routeRevision,
          replacement:
            route.atelierSessionId === sessionId ? detachedChannelTarget(routeRevision) : undefined,
          clearAssistant: route.assistantSessionId === sessionId,
          updatedAt: new Date().toISOString(),
        });
        if (!changed) continue;
        if (route.channel === 'telegram' && route.routeRevision)
          telegram.batches.cancelRoute(route.chatId, route.routeRevision);
        store.event(`channel-${route.bindingId ?? route.channel}`, '', 'channel.session.changed', {
          channel: route.channel,
        });
      }
    },
  };
}
