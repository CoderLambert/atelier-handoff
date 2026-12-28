/**
 * @file 注册工作台设置 HTTP 路由。
 * @implementation 分发独立快捷偏好、工作区偏好与网关请求。
 * @updated 2026-12-06T02:55:00-06:00
 */
import type { RouteHandler } from '../types.js';
import { createGatewayRoutes, type GatewayRouteOptions } from './gateway.js';
import {
  createQuickActionPreferenceRoutes,
  type QuickActionPreferenceOptions,
} from './quick-actions.js';
import { createShortcutPreferenceRoutes, type ShortcutPreferenceOptions } from './shortcuts.js';
import {
  createWorkspacePreferenceRoutes,
  type WorkspacePreferenceOptions,
} from './workspace-preferences.js';

export interface SettingsRoutesOptions
  extends
    GatewayRouteOptions,
    WorkspacePreferenceOptions,
    ShortcutPreferenceOptions,
    QuickActionPreferenceOptions {}

export function createSettingsRoutes(options: SettingsRoutesOptions): RouteHandler {
  const gatewayRoutes = createGatewayRoutes(options);
  const preferences = createWorkspacePreferenceRoutes(options);
  const shortcuts = createShortcutPreferenceRoutes(options);
  const quickActions = createQuickActionPreferenceRoutes(options);

  return async (request) => {
    if (request.url.pathname.startsWith('/api/settings/'))
      return (await shortcuts(request)) || (await quickActions(request)) || preferences(request);
    return gatewayRoutes(request);
  };
}
