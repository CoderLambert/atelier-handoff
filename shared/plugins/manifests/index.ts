/**
 * @file 聚合内置工作台插件清单并按 ID 建立索引。
 * @implementation 汇总 core/views/tools 三组内置清单，提供 allBuiltinPluginManifests、builtinPluginManifestById 与 findPluginManifest。
 * @updated 2026-12-26T06:08:00-06:00
 */
import type { BuiltinPluginId, PluginManifest } from '../types.js';
import { corePluginManifests } from './core.js';
import { toolPluginManifests } from './tools.js';
import { viewPluginManifests } from './views.js';

export { corePluginManifests, toolPluginManifests, viewPluginManifests };

export const allBuiltinPluginManifests = [
  ...corePluginManifests,
  ...viewPluginManifests,
  ...toolPluginManifests,
] as const satisfies readonly PluginManifest[];

export const builtinPluginManifestById = {
  'atelier.chat': corePluginManifests[0],
  'atelier.extensions': corePluginManifests[1],
  'atelier.agents': corePluginManifests[2],
  'atelier.plan': corePluginManifests[3],
  'atelier.tickets': viewPluginManifests[0],
  'atelier.schedules': viewPluginManifests[1],
  'atelier.git': toolPluginManifests[0],
  'atelier.terminal': toolPluginManifests[1],
  'atelier.browser': toolPluginManifests[2],
  'atelier.side-chat': toolPluginManifests[3],
} as const satisfies Readonly<Record<BuiltinPluginId, PluginManifest>>;

export function findPluginManifest(
  pluginId: string,
  externalManifests: readonly PluginManifest[] = [],
): PluginManifest | undefined {
  return (
    allBuiltinPluginManifests.find((item) => item.id === pluginId) ??
    externalManifests.find((item) => item.id === pluginId)
  );
}
