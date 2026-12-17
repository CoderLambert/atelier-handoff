/**
 * @file 提供工作台 SSE plugins.storage.updated 事件到已挂载外部插件沙箱的轻量分发总线。
 * @implementation 解耦全局事件流与外部插件 iframe Bridge，确保 AI 工具写库后沙箱看板立即收到推送。
 * @updated 2026-12-17T17:15:00+08:00
 */
export interface PluginStorageUpdateNotice {
  pluginId: string;
  scope: string;
  key: string;
  action: 'put' | 'delete';
}

type Listener = (notice: PluginStorageUpdateNotice) => void;

const listeners = new Set<Listener>();

export function subscribePluginStorageUpdates(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function notifyPluginStorageUpdated(notice: PluginStorageUpdateNotice): void {
  for (const listener of listeners) {
    listener(notice);
  }
}
