/**
 * @file 宿主个人偏好与项目规则复核路由。
 * @implementation 组合个人偏好和规则复核，校验当前项目和请求，响应断开取消预览，保存前复核项目状态，禁止插件传入项目原文。
 * @updated 2027-01-01T01:34:00+08:00
 */
import { z } from 'zod';
import { AppError } from '#shared/errors.js';
import { savePersonalMemorySchema } from '#shared/memory/personal.js';
import { createPersonalMemoryService, createProjectPreview } from '#server/modules/memory/index.js';
import { withClientDisconnect } from '../disconnect.js';
import { body } from '../body.js';
import { json } from '../response.js';
import { createReviewRoutes } from './review-routes.js';
import type { RouteHandler } from '../types.js';

export function createMemoryRoutes(
  deps: Parameters<typeof createProjectPreview>[0] &
    Parameters<typeof createReviewRoutes>[0] & {
      store: Parameters<typeof createPersonalMemoryService>[0];
      isShuttingDown: () => boolean;
    },
  resolveProjectRoot: (id: string) => string | null,
): RouteHandler {
  const service = createPersonalMemoryService(deps.store);
  const preview = createProjectPreview(deps);
  const reviews = createReviewRoutes(deps);
  return async (context) => {
    const { req, res, parts, method } = context;
    const projectId = parts[2];
    if (
      parts[0] !== 'api' ||
      parts[1] !== 'projects' ||
      !projectId ||
      (parts[3] !== 'personal-memory' && parts[3] !== 'memory-review')
    )
      return false;
    const check = () => {
      if (deps.isShuttingDown()) throw new AppError('SHUTTING_DOWN', '运行时正在关闭。', 503);
      if (!resolveProjectRoot(projectId)) throw new AppError('NOT_FOUND', '项目不存在。', 404);
    };
    check();
    if (parts[3] === 'memory-review') return reviews(context);
    if (parts.length === 4 && method === 'GET') return json(res, service.read(projectId));
    if (parts.length === 4 && method === 'PUT') {
      const input = savePersonalMemorySchema.parse(await body(req));
      check();
      return json(res, service.save(projectId, input));
    }
    if (parts.length === 5 && parts[4] === 'preview' && method === 'POST') {
      z.strictObject({}).parse(await body(req));
      check();
      return withClientDisconnect(res, async (signal) => {
        const result = await preview(projectId, signal);
        signal.throwIfAborted();
        check();
        return json(res, result);
      });
    }
    return false;
  };
}
