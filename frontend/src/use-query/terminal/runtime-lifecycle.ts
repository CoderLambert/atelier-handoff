/**
 * @file 维护人工终端运行时 ID 与作用域销毁信号的轻量级生命周期通知总线。
 * @implementation 解耦工作区启动期能力查询、SSE 插件停用事件与重型 @features/terminal 代码分包，避免首屏无条件拉起 xterm。
 * @updated 2026-12-17T15:20:00+08:00
 */
import {
  allBuiltinPluginManifests,
  isPluginEnabled,
  pluginPreferencesSchema,
} from '@shared/plugins';
import type { RunEvent } from '@shared/types';

export interface TerminalDisposeScope {
  projectId?: string;
  excludeProjectIds?: readonly string[];
}

export function resolveTerminalDisposeScopeFromPluginEvent(
  event: Pick<RunEvent, 'id' | 'type' | 'payload'>,
  minLiveEventId: number,
): TerminalDisposeScope | null {
  if (event.type !== 'settings.plugins.updated') return null;
  if (event.id <= minLiveEventId) return null;
  if (event.payload?.pluginId !== 'atelier.terminal') return null;
  const manifest = allBuiltinPluginManifests.find((item) => item.id === 'atelier.terminal');
  if (!manifest) return null;
  const parsedPrefs = pluginPreferencesSchema.safeParse(event.payload.preferences);
  if (!parsedPrefs.success) {
    if (event.payload.enabled === false) {
      return typeof event.payload.projectId === 'string'
        ? { projectId: event.payload.projectId }
        : {};
    }
    return null;
  }
  const prefs = parsedPrefs.data;
  if (typeof event.payload.projectId === 'string') {
    return isPluginEnabled(manifest, prefs, event.payload.projectId)
      ? null
      : { projectId: event.payload.projectId };
  }
  if (isPluginEnabled(manifest, prefs, undefined)) return null;
  const excludeProjectIds = Object.keys(prefs.byProject).filter((pid) =>
    isPluginEnabled(manifest, prefs, pid),
  );
  return { excludeProjectIds };
}

let activeRuntimeId: string | undefined;
const listeners = new Set<(runtimeId: string) => void>();
const disposeListeners = new Set<(scope?: TerminalDisposeScope) => void>();

export function notifyTerminalRuntime(runtimeId: string): void {
  if (activeRuntimeId === runtimeId) return;
  activeRuntimeId = runtimeId;
  for (const listener of listeners) listener(runtimeId);
}

export function subscribeTerminalRuntime(listener: (runtimeId: string) => void): () => void {
  listeners.add(listener);
  if (activeRuntimeId) listener(activeRuntimeId);
  return () => {
    listeners.delete(listener);
  };
}

export function notifyTerminalDispose(scope?: TerminalDisposeScope): void {
  for (const listener of disposeListeners) listener(scope);
}

export function subscribeTerminalDispose(
  listener: (scope?: TerminalDisposeScope) => void,
): () => void {
  disposeListeners.add(listener);
  return () => {
    disposeListeners.delete(listener);
  };
}
