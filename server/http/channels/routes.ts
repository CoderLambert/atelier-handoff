/**
 * @file 提供消息通道绑定、会话路由和派发的 HTTP 接口。
 * @implementation 校验请求，绑定操作使用仓储，会话查询、解析、显式关联及消息派发委托运行时路由服务。
 * @updated 2026-12-02T22:25:00-06:00
 */
import { z } from 'zod';
import {
  channelBoundChatSchema,
  channelApprovalPreviewRequestSchema,
  channelApprovalDecisionSchema,
  channelPreferencesSchema,
  channelIdSchema,
  channelSessionMessageSchema,
  channelSessionResolveSchema,
  channelSessionTargetSchema,
} from '../../../shared/channels.js';
import {
  telegramTransportSchema,
  telegramApprovalClaimSchema,
  telegramOutboxRequestSchema,
  telegramControlSchema,
  telegramControlFinishSchema,
  telegramIngressSchema,
  telegramDeliveryRequestSchema,
  telegramDeliveryResultSchema,
} from '../../../shared/telegram-lifecycle.js';
import type { createTelegramInbox } from '../../modules/channels/telegram-inbox.js';
import type { ScheduleTelegramAlertQueue } from '../../modules/schedules/telegram-alerts.js';
import { createTelegramOutbox } from '../../modules/channels/telegram-outbox.js';
import { AppError } from '../../../shared/errors.js';
import { transcribeVoiceWithGemini } from '../../modules/channels/voice-transcribe.js';
import type { createMobileApprovals } from '../../modules/channels/mobile-approvals.js';
import type { createChannelSessionRouting } from '../../modules/channels/session-routing.js';
import type { Store } from '../../store.js';
import { body } from '../body.js';
import { json } from '../response.js';
import type { RouteHandler } from '../types.js';

const upsertBindingBodySchema = z.strictObject({
  id: z.string().min(1),
  channel: channelIdSchema,
  chatId: z.string().min(1),
  label: z.string(),
  username: z.string().nullable(),
});

export function createChannelRoutes(
  store: Store,
  routing: ReturnType<typeof createChannelSessionRouting>,
  mobileApprovals: ReturnType<typeof createMobileApprovals>,
  inbox: ReturnType<typeof createTelegramInbox>,
  scheduleAlerts?: ScheduleTelegramAlertQueue,
): RouteHandler {
  const outbox = createTelegramOutbox(store, inbox.requireTransport);
  return async ({ req, res, url, parts, method }) => {
    const [api, resource, sub, channelParam, chatIdParam] = parts;
    if (api !== 'api' || resource !== 'channels') return false;

    if (sub === 'bindings') {
      if (parts.length === 3 && method === 'GET') {
        const rawChannel = url.searchParams.get('channel');
        const channel = rawChannel ? channelIdSchema.parse(rawChannel) : undefined;
        return json(res, {
          items: store.channels.listBindings(channel).map((binding) => ({
            ...binding,
            mobileApproval: Boolean(store.channels.mobileApprovalRevision(binding.id)),
            effort: store.channels.channelEffort(binding.id),
            mirrorDesktopReplies: store.channels.mirrorDesktopReplies(binding.id),
          })),
        });
      }
      if (parts.length === 3 && method === 'POST') {
        const parsed = upsertBindingBodySchema.parse(await body(req));
        const binding = store.channels.upsertBinding({
          ...parsed,
          createdAt: new Date().toISOString(),
        });
        return json(res, { binding }, 201);
      }
      if (parts.length === 5 && channelParam && chatIdParam && method === 'DELETE') {
        const channel = channelIdSchema.parse(channelParam);
        const deleted = routing.unbind(channel, chatIdParam);
        return json(res, { deleted });
      }
    }

    if (sub === 'approvals' && parts.length === 4) {
      if (channelParam === 'settings' && method === 'PUT') {
        const { enabled, ...input } = channelBoundChatSchema
          .extend({ enabled: z.boolean() })
          .parse(await body(req));
        mobileApprovals.setEnabled(input, enabled);
        return json(res, { ok: true });
      }
      if (channelParam === 'preview' && method === 'POST') {
        return json(
          res,
          mobileApprovals.preview(channelApprovalPreviewRequestSchema.parse(await body(req))),
        );
      }
      if (channelParam === 'decision' && method === 'POST') {
        await mobileApprovals.decide(channelApprovalDecisionSchema.parse(await body(req)));
        return json(res, { ok: true });
      }
    }

    if (sub === 'preferences' && parts.length === 3 && method === 'PUT') {
      const input = channelPreferencesSchema.parse(await body(req));
      const binding = store.channels.findBinding(input.channel, input.chatId);
      if (!binding || binding.id !== input.bindingId)
        throw new AppError('NOT_FOUND', '未找到对应的通道配对绑定。', 404);
      if (input.effort !== undefined) store.channels.setChannelEffort(binding.id, input.effort);
      if (input.mirrorDesktopReplies !== undefined)
        store.channels.setMirrorDesktopReplies(binding.id, input.mirrorDesktopReplies);
      return json(res, {
        ok: true,
        effort: store.channels.channelEffort(binding.id),
        mirrorDesktopReplies: store.channels.mirrorDesktopReplies(binding.id),
      });
    }

    if (sub === 'telegram' && parts.length === 4 && method === 'POST') {
      const input = await body(req);
      if (channelParam === 'connect') {
        inbox.connect(telegramTransportSchema.parse(input));
        return json(res, { ok: true });
      }
      if (channelParam === 'ingress') {
        const { envelope, ...identity } = telegramIngressSchema.parse(input);
        return json(res, await inbox.admit(identity, envelope));
      }
      if (channelParam === 'control') {
        const { updateId, chatId, hold, ...identity } = telegramControlSchema.parse(input);
        return json(res, { reserved: inbox.reserveControl(identity, updateId, chatId, hold) });
      }
      if (channelParam === 'finish-control') {
        const { updateId, chatId, ...identity } = telegramControlFinishSchema.parse(input);
        inbox.finishControl(identity, updateId, chatId);
        return json(res, { ok: true });
      }
      if (channelParam === 'approvals')
        return json(res, { items: outbox.listApprovals(telegramTransportSchema.parse(input)) });
      if (channelParam === 'schedule-alerts') {
        inbox.requireTransport(telegramTransportSchema.parse(input));
        return json(res, { items: scheduleAlerts?.list() ?? [] });
      }
      if (channelParam === 'ack-schedule-alert') {
        const { id, ...identity } = telegramTransportSchema
          .extend({ id: z.string().min(1) })
          .parse(input);
        inbox.requireTransport(identity);
        return json(res, { acked: scheduleAlerts?.ack(id) ?? false });
      }
      if (channelParam === 'claim-approval') {
        const { sourceId, permissionId, ...identity } = telegramApprovalClaimSchema.parse(input);
        return json(res, { claimed: outbox.claimApproval(identity, sourceId, permissionId) });
      }
      if (channelParam === 'claim')
        return json(res, { claimed: outbox.claim(telegramDeliveryRequestSchema.parse(input)) });
      if (channelParam === 'finish') {
        outbox.finish(telegramDeliveryResultSchema.parse(input));
        return json(res, { ok: true });
      }
      if (channelParam === 'outbox')
        return json(res, { items: outbox.list(telegramOutboxRequestSchema.parse(input)) });
      if (channelParam === 'transcribe') {
        const parsed = z
          .strictObject({
            audioBase64: z.string().min(1).max(10_000_000),
            mimeType: z.string().min(1).max(120).default('audio/ogg'),
            model: z.string().min(1).max(120).optional(),
          })
          .parse(input);
        return json(res, await transcribeVoiceWithGemini(store, parsed));
      }
      if (channelParam === 'stop') {
        const { botId, generation, ...target } = telegramTransportSchema
          .merge(channelBoundChatSchema)
          .parse(input);
        inbox.requireTransport({ botId, generation });
        return json(res, { stopped: routing.stop(target) });
      }
    }

    if (sub === 'activity' && parts.length === 5 && method === 'GET') {
      const input = channelBoundChatSchema.parse({
        channel: channelParam,
        chatId: chatIdParam,
        bindingId: url.searchParams.get('bindingId'),
      });
      return json(res, routing.activity(input));
    }

    if (sub === 'sessions') {
      if (parts.length === 3 && method === 'GET') {
        const channel = channelIdSchema.parse(url.searchParams.get('channel'));
        return json(res, { items: routing.list(channel) });
      }
      if (parts.length === 5 && channelParam && chatIdParam && method === 'GET') {
        const channel = channelIdSchema.parse(channelParam);
        const session = routing.get(channel, chatIdParam) ?? null;
        return json(res, { session });
      }
      if (parts.length === 3 && method === 'POST') {
        const session = await routing.resolve(channelSessionResolveSchema.parse(await body(req)));
        return json(res, { session });
      }
      if (parts.length === 3 && method === 'PUT') {
        const session = await routing.set(channelSessionTargetSchema.parse(await body(req)));
        return json(res, { session });
      }
    }
    if (sub === 'messages' && parts.length === 3 && method === 'POST') {
      return json(res, await routing.send(channelSessionMessageSchema.parse(await body(req))), 202);
    }

    throw new AppError('NOT_FOUND', '接口不存在。', 404);
  };
}
