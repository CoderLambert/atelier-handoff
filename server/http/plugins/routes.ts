/**
 * @file 提供工作台插件偏好设置（GET/PATCH）的 HTTP 路由。
 * @implementation 校验关停状态与 Zod 入参，委托 PluginLifecycleService 执行权威确认门禁、原子增量保存与跨进程资源回收。
 * @updated 2026-12-17T11:32:00+08:00
 */
import { AppError } from '#shared/errors.js';
import { pluginPreferencePatchSchema } from '#shared/plugins/index.js';
import type { PluginLifecycleService } from '#server/modules/plugins/index.js';
import { body } from '../body.js';
import { json } from '../response.js';
import type { RouteHandler } from '../types.js';

export function createPluginRoutes(options: {
  lifecycle: PluginLifecycleService;
  isShuttingDown(): boolean;
}): RouteHandler {
  const { lifecycle, isShuttingDown } = options;

  return async ({ req, res, parts, method }) => {
    if (
      parts.length === 3 &&
      parts[0] === 'api' &&
      parts[1] === 'settings' &&
      parts[2] === 'plugins'
    ) {
      if (method === 'GET') {
        return json(res, {
          preferences: lifecycle.readPreferences(),
          installed: lifecycle.listInstalled(),
        });
      }
      if (method === 'PATCH') {
        if (isShuttingDown()) {
          throw new AppError('SHUTTING_DOWN', '服务正在关闭，暂不接受配置修改。', 503);
        }
        const patch = pluginPreferencePatchSchema.parse(await body(req));
        const updated = await lifecycle.updatePreference(patch);
        return json(res, updated);
      }
    }

    return false;
  };
}
