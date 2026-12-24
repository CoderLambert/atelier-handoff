/**
 * @file 维护工作台快捷键偏好的前端运行时订阅通道。
 * @implementation 将 React Query 加载和保存后的 ShortcutPreferences 同步给 Monaco 编辑器与插件 SDK，避免跨层状态脱节。
 * @updated 2026-12-23T03:46:00-08:00
 */
import { defaultShortcutPreferences, type ShortcutPreferences } from '@shared/shortcuts';

type ShortcutPreferencesListener = (preferences: ShortcutPreferences) => void;

let currentPreferences: ShortcutPreferences = defaultShortcutPreferences;
const listeners = new Set<ShortcutPreferencesListener>();

export function getRuntimeShortcutPreferences(): ShortcutPreferences {
  return currentPreferences;
}

export function setRuntimeShortcutPreferences(next: ShortcutPreferences): void {
  if (currentPreferences === next) return;
  currentPreferences = next;
  for (const listener of listeners) {
    try {
      listener(currentPreferences);
    } catch {
      // Isolate individual listener errors from other subscribers.
    }
  }
}

export function subscribeRuntimeShortcutPreferences(
  listener: ShortcutPreferencesListener,
): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
