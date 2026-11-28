/**
 * @file 提供消息通道绑定、会话路由和派发的 HTTP 接口。
 * @implementation 校验请求，绑定操作使用仓储，会话查询、解析、显式关联及消息派发委托运行时路由服务。
 * @updated 2026-11-29T03:00:49+08:00
 */
import { z } from 'zod';
import {
  channelBoundChatSchema,
  channelApprovalPreviewRequestSchema,
  channelApprovalDecisionSchema,
  channelIdSchema,
  channelSessionMessageSchema,
  channelSessionResolveSchema,
  channelSessionTargetSchema,
} from '../../../shared/channels.js';
import { AppError } from '../../../shared/errors.js';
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
): RouteHandler {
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
