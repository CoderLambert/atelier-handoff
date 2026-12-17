/**
 * @file 提供面板 ID、动作目标与工作区路由到插件 ID 的纯映射及禁用路由回退算法。
 * @implementation 从插件清单的 contributes.views 与 contributes.panels 自动派生归属关系，消除多处路由硬编码。
 * @updated 2026-12-17T11:25:00+08:00
 */
import type { WorkbenchActionTarget } from '../actions/types.js';
import type { PluginManifest } from './types.js';
import { corePluginManifests } from './manifests/core.js';
import { toolPluginManifests } from './manifests/tools.js';
import { viewPluginManifests } from './manifests/views.js';

export const builtinPluginManifestList: readonly PluginManifest[] = [
  ...corePluginManifests,
  ...viewPluginManifests,
  ...toolPluginManifests,
];

const sessionSectionRegex = /^\/sessions\/([^/]+)\/(browser|terminal|side-chat)(?:\/[^/]+)?$/u;
const dynamicPluginRouteRegex = /^\/plugins\/([^/]+)(?:\/.*)?$/u;

export function pluginIdForPanel(
  panelId: string,
  manifests: readonly PluginManifest[] = builtinPluginManifestList,
): string | undefined {
  for (const manifest of manifests) {
    if (manifest.contributes.panels?.some((panel) => panel.panelId === panelId)) {
      return manifest.id;
    }
  }
  return undefined;
}

export function pluginIdForActionTarget(
  target: WorkbenchActionTarget,
  explicitPluginId?: string,
  manifests: readonly PluginManifest[] = builtinPluginManifestList,
): string | undefined {
  if (explicitPluginId) return explicitPluginId;
  if (target.kind === 'panel') {
    return pluginIdForPanel(target.panelId, manifests);
  }
  if (target.kind === 'schedule-run') {
    return 'atelier.schedules';
  }
  if (target.kind === 'view') {
    for (const manifest of manifests) {
      if (manifest.contributes.views?.some((view) => view.id === target.view)) {
        return manifest.id;
      }
    }
  }
  return undefined;
}

export function pluginIdForPathname(
  pathname: string,
  manifests: readonly PluginManifest[] = builtinPluginManifestList,
): string | undefined {
  const dynamicMatch = dynamicPluginRouteRegex.exec(pathname);
  if (dynamicMatch?.[1]) {
    return decodeURIComponent(dynamicMatch[1]);
  }

  const sessionMatch = sessionSectionRegex.exec(pathname);
  if (sessionMatch?.[2]) {
    const section = sessionMatch[2];
    for (const manifest of manifests) {
      if (manifest.contributes.panels?.some((panel) => panel.routeSection === section)) {
        return manifest.id;
      }
    }
  }

  for (const manifest of manifests) {
    if (
      manifest.contributes.views?.some(
        (view) =>
          view.path !== '/sessions' &&
          (pathname === view.path || pathname.startsWith(`${view.path}/`)),
      )
    ) {
      return manifest.id;
    }
  }
  return undefined;
}

export function resolveEnabledWorkspaceFallbackPath(
  pathname: string,
  isEnabled: (pluginId: string) => boolean,
  manifests: readonly PluginManifest[] = builtinPluginManifestList,
): string | undefined {
  const ownerId = pluginIdForPathname(pathname, manifests);
  if (!ownerId || isEnabled(ownerId)) {
    return undefined;
  }
  const sessionMatch = sessionSectionRegex.exec(pathname);
  if (sessionMatch?.[1]) {
    return `/sessions/${sessionMatch[1]}`;
  }
  return '/sessions';
}
