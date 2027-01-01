/**
 * @file 注册受控引擎发现及会话创建接口。
 * @implementation 在配对与令牌门禁内提供引擎探测、会话创建及独立协作查询和取消路由，支持本机隔离和 Codex 命令。
 * @updated 2027-01-01T21:45:00+08:00
 */
import {
  codexActionSchema,
  type CodexForkInput,
  codexActionResultSchema,
  codexQuerySchema,
  codexCatalogSchema,
} from '#shared/sessions/interop/codex.js';
import { createCollaborationRoutes } from './collaboration.js';
import { z } from 'zod';
import { identifier } from '#shared/sessions/interop/binding.js';
import {
  type InteropCreate,
  interopCreateSchema,
  interopCreatedSchema,
  interopEnginesSchema,
} from '#shared/sessions/interop/http.js';
import {
  localActionSchema,
  localEnginesSchema,
  type LocalAction,
  type LocalEngines,
} from '#shared/sessions/interop/local.js';
import { body } from '../body.js';
import { json } from '../response.js';
import type { RouteHandler } from '../types.js';

const localQuery = z.strictObject({ engine: localActionSchema.shape.engine.optional() });
const query = z.strictObject({
  projectId: identifier,
  sessionId: identifier.optional(),
  engine: interopCreateSchema.shape.engine.optional(),
});
export function createInteropRoutes(sessions: {
  command(
    sessionId: string,
    action: 'skills' | 'usage' | 'fork' | 'extensions' | 'promote-side',
    signal: AbortSignal,
    fork?: CodexForkInput,
  ): Promise<unknown>;
  local(
    signal: AbortSignal,
    input?: LocalAction,
    engine?: LocalAction['engine'],
  ): Promise<LocalEngines>;
  collaboration: Parameters<typeof createCollaborationRoutes>[0];
  inspect(
    projectId: string,
    sessionId: string | undefined,
    signal: AbortSignal,
    engine?: InteropCreate['engine'],
  ): Promise<z.infer<typeof interopEnginesSchema>>;
  create(input: InteropCreate, signal: AbortSignal): Promise<z.infer<typeof interopCreatedSchema>>;
}): RouteHandler {
  const collaboration = createCollaborationRoutes(sessions.collaboration);
  return async (context) => {
    const { url, res, req, method } = context;
    if (!url.pathname.startsWith('/api/interop/')) return false;
    if (url.pathname.startsWith('/api/interop/collaboration')) return collaboration(context);
    const controller = new AbortController();
    const cancel = () => controller.abort();
    res.once('close', cancel);
    try {
      if (url.pathname === '/api/interop/codex' && (method === 'GET' || method === 'POST')) {
        if (method === 'GET') {
          const { sessionId } = codexQuerySchema.parse(Object.fromEntries(url.searchParams));
          return json(
            res,
            codexCatalogSchema.parse(
              await sessions.command(sessionId, 'skills', controller.signal),
            ),
          );
        }
        const input = codexActionSchema.parse(await body(req));
        return json(
          res,
          codexActionResultSchema.parse(
            await sessions.command(
              input.sessionId,
              input.action,
              controller.signal,
              input.action === 'fork' ? input : undefined,
            ),
          ),
        );
      }
      if (url.pathname === '/api/interop/local' && (method === 'GET' || method === 'POST')) {
        const input = method === 'POST' ? localActionSchema.parse(await body(req)) : undefined;
        const { engine } = localQuery.parse(Object.fromEntries(url.searchParams));
        return json(
          res,
          localEnginesSchema.parse(await sessions.local(controller.signal, input, engine)),
        );
      }
      if (method === 'GET' && url.pathname === '/api/interop/engines') {
        const { projectId, sessionId, engine } = query.parse(Object.fromEntries(url.searchParams));
        return json(
          res,
          interopEnginesSchema.parse(
            await sessions.inspect(projectId, sessionId, controller.signal, engine),
          ),
        );
      }
      if (method === 'POST' && url.pathname === '/api/interop/sessions') {
        const input = interopCreateSchema.parse(await body(req));
        return json(
          res,
          interopCreatedSchema.parse(await sessions.create(input, controller.signal)),
          201,
        );
      }
      return false;
    } finally {
      res.off('close', cancel);
    }
  };
}
