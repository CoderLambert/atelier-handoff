/**
 * @file 提供受会话与项目约束的时间线读取及审批路由。
 * @implementation 只接管明确的路径和方法，按共享契约解析参数，客户端断开时取消详情读取。接入同一授权作用域的窗口资料与提问目录。
 * @updated 2027-01-01T13:42:28+08:00
 */
import { transcriptContextSchema } from '#shared/sessions/performance/context.js';
import { AppError } from '#shared/errors.js';
import { transcriptChangesQuerySchema } from '#shared/sessions/performance/change-feed.js';
import {
  transcriptCursorSchema,
  transcriptNumberQuerySchema,
  transcriptIdSchema,
} from '#shared/sessions/performance/identity.js';
import {
  transcriptPageQuerySchema,
  transcriptContentQuerySchema,
  transcriptToolDetailQuerySchema,
  transcriptPermissionDecisionSchema,
  transcriptToolMediaQuerySchema,
} from '#shared/sessions/performance/reads.js';
import type { createTranscriptService } from '#server/modules/sessions/index.js';
import { body } from '../body.js';
import { json } from '../response.js';
import type { RouteHandler } from '../types.js';

export function createTranscriptRoutes(
  service: ReturnType<typeof createTranscriptService>,
  snapshot: Parameters<typeof service.context>[2],
  worktrees: Parameters<typeof service.context>[3],
): RouteHandler {
  return async ({ parts, url, req, res, method }) => {
    const [api, sessions, id, transcript, resource, key, action, permissionId, decision] = parts;
    if (api !== 'api' || sessions !== 'sessions' || transcript !== 'transcript' || !id)
      return false;
    const sessionId = transcriptIdSchema.parse(id);
    const query = Object.fromEntries(url.searchParams);
    if (Object.keys(query).length !== url.searchParams.size)
      throw new AppError('INVALID_INPUT', '请求参数不能重复。');
    const projectId = transcriptIdSchema.optional().parse(query.projectId) ?? null;
    if (parts.length === 5 && resource === 'context' && method === 'POST') {
      const input = transcriptContextSchema.parse(await body(req));
      const result = await service.context(
        service.scope(sessionId, projectId),
        input,
        snapshot,
        worktrees,
      );
      return json(res, result);
    }
    if (parts.length === 5 && resource === 'questions' && method === 'GET') {
      return json(
        res,
        service.questions(
          service.scope(sessionId, projectId),
          transcriptNumberQuerySchema.optional().parse(query.before),
        ),
      );
    }
    const tool = resource === 'tool-calls' && key;
    if (
      method === 'POST' &&
      tool &&
      action === 'permissions' &&
      permissionId &&
      decision === 'decision' &&
      parts.length === 9
    ) {
      const input = transcriptPermissionDecisionSchema.parse(await body(req));
      if (res.destroyed) return true;
      await service.decide(
        service.scope(sessionId, projectId),
        transcriptIdSchema.parse(key),
        transcriptIdSchema.parse(permissionId),
        input.decision,
        input.version,
      );
      res.writeHead(204, { 'Cache-Control': 'no-store' });
      res.end();
      return true;
    }
    if (method !== 'GET') return false;
    const selected = service.scope(sessionId, projectId);
    if (parts.length === 4)
      return json(res, service.page(selected, transcriptPageQuerySchema.parse(query)));
    if (parts.length === 5 && resource === 'changes')
      return json(res, service.changes(selected, transcriptChangesQuerySchema.parse(query)));
    if (!key) return false;
    const controller = new AbortController();
    const close = () => controller.abort();
    res.once('close', close);
    try {
      if (parts.length === 6 && resource === 'content') {
        const data = await service.content(
          selected,
          transcriptCursorSchema.parse(key),
          transcriptContentQuerySchema.parse(query),
          controller.signal,
        );
        return json(res, data);
      }
      if (tool && parts.length === 6) {
        const data = await service.detail(
          selected,
          transcriptIdSchema.parse(key),
          transcriptToolDetailQuerySchema.parse(query),
          controller.signal,
        );
        return json(res, data);
      }
      if (tool && parts.length === 7 && action === 'media') {
        const data = await service.media(
          selected,
          transcriptIdSchema.parse(key),
          transcriptToolMediaQuerySchema.parse(query),
          controller.signal,
        );
        res.writeHead(200, {
          'Cache-Control': 'no-store',
          'Content-Type': data.type,
          'Content-Length': data.bytes.length,
          'X-Content-Type-Options': 'nosniff',
          'Content-Security-Policy': "default-src 'none'; sandbox",
        });
        res.end(data.bytes);
        return true;
      }
      return false;
    } catch (error) {
      if (controller.signal.aborted) return true;
      throw error;
    } finally {
      res.off('close', close);
    }
  };
}
