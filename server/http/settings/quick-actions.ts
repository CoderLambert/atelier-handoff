/**
 * @file 提供工作台快捷操作偏好的 HTTP 接口。
 * @implementation 精确匹配 /api/settings/quick-actions 读写请求，按共享 schema 校验后调用注入仓储。
 * @updated 2026-12-27T21:23:00-08:00
 */
import {
  quickActionPreferencesSchema,
  type QuickActionPreferences,
} from '#shared/actions/index.js';
import { body } from '../body.js';
import { json } from '../response.js';
import type { RouteHandler } from '../types.js';

export interface QuickActionPreferenceOptions {
  quickActionPreferences: {
    read(): QuickActionPreferences;
    save(preferences: QuickActionPreferences): QuickActionPreferences;
  };
}

export function createQuickActionPreferenceRoutes({
  quickActionPreferences,
}: QuickActionPreferenceOptions): RouteHandler {
  return async ({ req, res, url, method }) => {
    if (url.pathname !== '/api/settings/quick-actions') return false;
    if (method === 'GET') return json(res, quickActionPreferences.read());
    if (method === 'PATCH') {
      return json(
        res,
        quickActionPreferences.save(quickActionPreferencesSchema.parse(await body(req))),
      );
    }
    return false;
  };
}
