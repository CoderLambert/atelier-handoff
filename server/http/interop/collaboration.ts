/**
 * @file 注册已配对用户的协作查看和取消接口。
 * @implementation 严格解析项目、来源会话和任务标识，发送入口仍由已验证的主运行工具提供。
 * @updated 2027-01-01T03:22:44+08:00
 */
import {
  collaborationQuerySchema,
  collaborationCancelSchema,
  collaborationViewSchema,
} from '#shared/sessions/interop/collaboration.js';
import type { createCollaborationRuntime } from '#server/modules/runs/index.js';
import { body } from '../body.js';
import { json } from '../response.js';
import type { RouteHandler } from '../types.js';

export function createCollaborationRoutes(
  port: Pick<ReturnType<typeof createCollaborationRuntime>, 'view' | 'cancel'>,
): RouteHandler {
  return async ({ method, req, res, url }) => {
    if (method === 'GET' && url.pathname === '/api/interop/collaboration') {
      const { projectId, sessionId } = collaborationQuerySchema.parse(
        Object.fromEntries(url.searchParams),
      );
      return json(res, collaborationViewSchema.parse(port.view(projectId, sessionId)));
    }
    if (method === 'POST' && url.pathname === '/api/interop/collaboration/cancel') {
      const { projectId, sessionId, taskId } = collaborationCancelSchema.parse(await body(req));
      return json(res, collaborationViewSchema.parse(port.cancel(projectId, sessionId, taskId)));
    }
    return false;
  };
}
