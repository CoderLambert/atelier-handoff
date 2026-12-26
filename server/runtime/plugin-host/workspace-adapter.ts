/**
 * @file 宿主插件工作区事件与项目信息适配器（PluginHostWorkspacePort）。
 * @implementation 维护按项目隔离的插件工作区事件订阅表、按作用域清理监听器，并在 emit 分发时通过 try/catch 隔离单个插件监听器异常防止级联崩溃。
 * @updated 2026-12-26T02:15:00-06:00
 */
import type {
  PluginHostWorkspacePort,
  PluginResourceScope,
  PluginWorkspaceEvent,
} from '#server/modules/plugins/index.js';
import { matchesResourceScope, type PluginHostProjectLookup } from './shared.js';

export function createPluginHostWorkspaceAdapter(options: {
  projects: PluginHostProjectLookup;
}): PluginHostWorkspacePort & { emit(event: PluginWorkspaceEvent): void } {
  const listenersByProject = new Map<
    string,
    Set<{ pluginId: string; listener: (event: PluginWorkspaceEvent) => void }>
  >();

  return {
    async getActiveProject(projectId: string) {
      const p = options.projects.getProject(projectId);
      return p ? { id: p.id, name: p.name } : null;
    },

    onEvent(pluginId: string, projectId: string, listener: (event: PluginWorkspaceEvent) => void) {
      const bucket = listenersByProject.get(projectId) ?? new Set();
      listenersByProject.set(projectId, bucket);
      const entry = { pluginId, listener };
      bucket.add(entry);
      let removed = false;
      return () => {
        if (removed) return;
        removed = true;
        bucket.delete(entry);
        if (bucket.size === 0 && listenersByProject.get(projectId) === bucket)
          listenersByProject.delete(projectId);
      };
    },
    clearListenersForPlugin(pluginId: string, scope?: PluginResourceScope) {
      for (const [projectId, bucket] of [...listenersByProject.entries()]) {
        if (!matchesResourceScope(projectId, scope)) continue;
        for (const entry of [...bucket]) if (entry.pluginId === pluginId) bucket.delete(entry);
        if (bucket.size === 0) listenersByProject.delete(projectId);
      }
    },
    clearAllListeners() {
      for (const bucket of listenersByProject.values()) bucket.clear();
      listenersByProject.clear();
    },

    emit(event: PluginWorkspaceEvent) {
      const bucket = listenersByProject.get(event.projectId);
      if (!bucket) return;
      for (const entry of [...bucket]) {
        try {
          entry.listener(event);
        } catch (err) {
          console.warn(`[plugin-host-services] listener failed (${entry.pluginId}):`, err);
        }
      }
    },
  };
}
