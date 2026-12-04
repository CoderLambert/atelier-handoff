/**
 * @file 注册会话删除预览与确认执行的 HTTP 路由。
 * @implementation 校验删除预览令牌并委托会话删除服务执行清理。
 * @updated 2026-12-04T09:15:00Z
 */
import { z } from 'zod';
import { sessionDeletionConfirmSchema } from '#shared/sessions/session-deletion.js';
import type { SessionDeletion } from '#server/modules/sessions/index.js';
import { body } from '../body.js';
import { json } from '../response.js';
import type { RouteHandler } from '../types.js';

export function createSessionDeletionRoutes(
  deletion: SessionDeletion,
  sideChats: boolean,
): RouteHandler {
  return async ({ req, res, method, parts }) => {
    if (parts[0] !== 'api') return false;
    if (parts[1] === 'session-deletions' && parts.length === 3 && method === 'GET')
      return json(res, deletion.status(z.uuid().parse(parts[2])));
    if (parts[1] !== 'sessions') return false;
    const side = sideChats && parts[3] === 'side-chats' && parts.length >= 5;
    const length = side ? 5 : 3;
    const preview =
      method === 'GET' && parts.length === length + 1 && parts[length] === 'deletion-preview';
    const confirm = method === 'DELETE' && parts.length === length;
    if (!preview && !confirm) return false;
    const id = z.uuid().parse(side ? parts[4] : parts[2]);
    const parentId = side ? z.uuid().parse(parts[2]) : null;
    if (preview) {
      res.setHeader('Cache-Control', 'no-store');
      return json(res, deletion.preview(id, parentId));
    }
    const input = sessionDeletionConfirmSchema.parse(await body(req));
    const result = deletion.confirm(id, parentId, input.version);
    return json(res, result, result.state === 'completed' ? 200 : 202);
  };
}
