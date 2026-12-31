/**
 * @file 注册受控引擎发现及会话创建接口。
 * @implementation 复用本机配对与写入令牌门禁，严格解析请求，客户端断开时取消探测。
 * @updated 2027-01-01T03:11:44+08:00
 */
import { z } from 'zod';
import { identifier } from '#shared/sessions/interop/binding.js';
import {
  type InteropCreate,
  interopCreateSchema,
  interopCreatedSchema,
  interopEnginesSchema,
} from '#shared/sessions/interop/http.js';
import { body } from '../body.js';
import { json } from '../response.js';
import type { RouteHandler } from '../types.js';

const query = z.strictObject({ projectId: identifier, sessionId: identifier.optional() });
export function createInteropRoutes(sessions: {
  inspect(
    projectId: string,
    sessionId: string | undefined,
    signal: AbortSignal,
  ): Promise<z.infer<typeof interopEnginesSchema>>;
  create(input: InteropCreate, signal: AbortSignal): Promise<z.infer<typeof interopCreatedSchema>>;
}): RouteHandler {
  return async ({ url, res, req, method }) => {
    if (!url.pathname.startsWith('/api/interop/')) return false;
    const controller = new AbortController();
    const cancel = () => controller.abort();
    res.once('close', cancel);
    try {
      if (method === 'GET' && url.pathname === '/api/interop/engines') {
        const { projectId, sessionId } = query.parse(Object.fromEntries(url.searchParams));
        return json(
          res,
          interopEnginesSchema.parse(
            await sessions.inspect(projectId, sessionId, controller.signal),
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
