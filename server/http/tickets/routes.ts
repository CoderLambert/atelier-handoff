/**
 * @file 注册项目工单看板的 HTTP CRUD 与状态流转路由。
 * @implementation 暴露工单列表、详情、新建、更新以及启动、确认/跳过 Plan、打回修复、验收、回收 Worktree 与取消恢复接口。
 * @updated 2026-12-25T09:07:00-08:00
 */
import type { IncomingMessage } from 'node:http';
import { AppError } from '#shared/errors.js';
import type { TicketService } from '#server/modules/tickets/index.js';
import { body } from '../body.js';
import { json } from '../response.js';
import type { RouteHandler } from '../types.js';

async function readOptionalJsonBody(req: IncomingMessage): Promise<unknown> {
  if (req.headers['content-type']?.startsWith('application/json')) {
    return body(req);
  }
  for await (const chunk of req) {
    if (Buffer.byteLength(chunk) > 0) {
      throw new AppError('INVALID_INPUT', '请求必须使用 JSON。', 415);
    }
  }
  return {};
}

export function createTicketRoutes(tickets: TicketService): RouteHandler {
  return async ({ req, res, url, parts, method }) => {
    if (parts[0] !== 'api' || parts[1] !== 'tickets') return false;

    if (parts.length === 2 && method === 'GET') {
      const projectId = url.searchParams.get('projectId') || undefined;
      return json(res, {
        tickets: tickets.list(projectId ? { projectId } : undefined),
        needsAttentionCount: tickets.attentionCount(),
      });
    }

    if (parts.length === 2 && method === 'POST') {
      const ticket = await tickets.create(await body(req));
      return json(res, { ticket, needsAttentionCount: tickets.attentionCount() }, 201);
    }

    const id = parts[2];
    if (!id) throw new AppError('NOT_FOUND', '工单不存在或已删除。', 404);

    if (parts.length === 3 && method === 'GET') {
      return json(res, {
        ticket: tickets.get(id),
        needsAttentionCount: tickets.attentionCount(),
      });
    }

    if (parts.length === 3 && method === 'PATCH') {
      const ticket = tickets.update(id, await body(req));
      return json(res, { ticket, needsAttentionCount: tickets.attentionCount() });
    }

    if (parts.length === 4 && method === 'POST') {
      const action = parts[3];
      if (action === 'start') {
        const raw = await readOptionalJsonBody(req);
        const ticket = await tickets.start(id, raw);
        return json(res, { ticket, needsAttentionCount: tickets.attentionCount() });
      }
      if (action === 'confirm-plan') {
        const ticket = await tickets.confirmPlan(id);
        return json(res, { ticket, needsAttentionCount: tickets.attentionCount() });
      }
      if (action === 'skip-plan') {
        const ticket = await tickets.skipPlan(id);
        return json(res, { ticket, needsAttentionCount: tickets.attentionCount() });
      }
      if (action === 'review') {
        const ticket = await tickets.runReview(id);
        return json(res, { ticket, needsAttentionCount: tickets.attentionCount() });
      }
      if (action === 'fix') {
        const ticket = await tickets.requestFix(id, await body(req));
        return json(res, { ticket, needsAttentionCount: tickets.attentionCount() });
      }
      if (action === 'accept') {
        const ticket = await tickets.accept(id);
        return json(res, { ticket, needsAttentionCount: tickets.attentionCount() });
      }
      if (action === 'cleanup-worktree') {
        const ticket = await tickets.cleanupWorktree(id);
        return json(res, { ticket, needsAttentionCount: tickets.attentionCount() });
      }
      if (action === 'cancel') {
        const ticket = await tickets.cancel(id);
        return json(res, { ticket, needsAttentionCount: tickets.attentionCount() });
      }
      if (action === 'restore') {
        const ticket = tickets.restore(id);
        return json(res, { ticket, needsAttentionCount: tickets.attentionCount() });
      }
    }

    return false;
  };
}
