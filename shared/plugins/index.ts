/**
 * @file 静态聚合内置工作台插件清单与跨端插件契约入口。
 * @implementation 汇总 core/tools/views 三组内置清单，导出 ID 索引、启用裁决、外部清单转换、Host SDK 契约、声明式能力权限矩阵、运行态诊断契约与路由归属工具。
 * @updated 2026-12-26T00:08:00-06:00
 */
import { corePluginManifests } from './manifests/core.js';
import { toolPluginManifests } from './manifests/tools.js';
import { viewPluginManifests } from './manifests/views.js';
import type { BuiltinPluginId, PluginManifest } from './types.js';

export * from './types.js';
export * from './capabilities.js';
export * from './preferences.js';
export * from './engine-compat.js';
export * from './diagnostics.js';
export * from './external-manifest.js';
export * from './external-api.js';
export * from './host-sdk-contract.js';
export * from './ws-protocol.js';
export * from './sdk-protocol.js';
export * from './routes.js';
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
