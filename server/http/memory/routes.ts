/**
 * @file 宿主个人偏好读取、显式保存和项目通用偏好预览。
 * @implementation 校验当前项目和请求，响应断开取消预览，保存前复核项目状态，禁止插件传入项目原文。
 * @updated 2027-01-01T01:20:00+08:00
 */
import { z } from 'zod';
import { AppError } from '#shared/errors.js';
import { savePersonalMemorySchema } from '#shared/memory/personal.js';
import { createPersonalMemoryService, createProjectPreview } from '#server/modules/memory/index.js';
import { withClientDisconnect } from '../disconnect.js';
import { body } from '../body.js';
import { json } from '../response.js';
import type { RouteHandler } from '../types.js';

export function createPersonalMemoryRoutes(
  deps: Parameters<typeof createProjectPreview>[0] & {
    store: Parameters<typeof createPersonalMemoryService>[0];
    isShuttingDown: () => boolean;
  },
  resolveProjectRoot: (id: string) => string | null,
): RouteHandler {
  const service = createPersonalMemoryService(deps.store);
  const preview = createProjectPreview(deps);
  return async ({ req, res, parts, method }) => {
    const projectId = parts[2];
    if (
      parts[0] !== 'api' ||
      parts[1] !== 'projects' ||
      !projectId ||
      parts[3] !== 'personal-memory'
    )
      return false;
    const check = () => {
      if (deps.isShuttingDown()) throw new AppError('SHUTTING_DOWN', '运行时正在关闭。', 503);
      if (!resolveProjectRoot(projectId)) throw new AppError('NOT_FOUND', '项目不存在。', 404);
    };
    check();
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
