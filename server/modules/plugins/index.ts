/**
 * @file 导出服务端工作台插件领域模块公共入口。
 * @implementation 聚合生命周期协调器与对称服务端插件注册工厂。
 * @updated 2026-12-17T11:32:00+08:00
 */
export type {
  PluginDisableCheckResult,
  PluginLifecycleHooks,
  PluginLifecycleService,
  PluginPreferenceUpdateResult,
  PluginsRepositoryPort,
} from './types.js';
export {
  createPluginLifecycleService,
  type CreatePluginLifecycleOptions,
} from './lifecycle-service.js';
export {
  bindServerPlugins,
  defineServerPlugin,
  type ServerPluginDefinition,
} from './server-plugin.js';
