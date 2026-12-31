/**
 * @file 为每轮工具目录绑定插件服务和项目开关。
 * @implementation Claude 与外部会话复用运行时的安装快照及偏好，未注入服务时复用 Store 事务创建。
 * @updated 2027-01-01T02:49:00+08:00
 */
import {
  findPluginManifest,
  isPluginEnabled,
  toRuntimePluginManifest,
} from '#shared/plugins/index.js';
import {
  createPluginLifecycleService,
  createPluginStorageService,
} from '#server/modules/plugins/index.js';
import type { AgentRunContext } from './types.js';

export function pluginServices(ctx: AgentRunContext, projectId: string | null) {
  const pluginBase = {
    repo: ctx.store.plugins,
    transaction: <T>(w: () => T) => ctx.store.transaction(w),
    emitEvent: ctx.store.event.bind(ctx.store),
  };
  const pluginLifecycle = ctx.pluginLifecycle ?? createPluginLifecycleService(pluginBase);
  const pluginStorage =
    ctx.pluginStorage ?? createPluginStorageService({ ...pluginBase, lifecycle: pluginLifecycle });
  return {
    isPluginEnabled: (pluginId: string, targetProjectId: string | null = projectId) => {
      const external = ctx.store.plugins.listInstalled().map(toRuntimePluginManifest);
      const manifest = findPluginManifest(pluginId, external);
      if (!manifest) return false;
      return isPluginEnabled(manifest, ctx.store.plugins.readPreferences(), targetProjectId);
    },
    pluginLifecycle,
    pluginStorage,
    pluginWorkerHost: ctx.pluginWorkerHost,
  };
}
