/**
 * @file 协调宿主 ShortcutHost 与外部插件沙箱 iframe 的快捷键及 Hint 跨边界桥接注册表。
 * @implementation 无 React 依赖的轻量级注册表，负责可见插件 iframe 发现、hint.open/hint.close 调度、shortcut.trigger 转发与偏好同步记忆。
 * @updated 2026-12-29T09:40:00-08:00
 */
import type { ShellRuntimePreferences, ShellRuntimeShortcutAction } from '@shared/plugins';

export interface PluginShellTarget {
  readonly iframe: HTMLIFrameElement;
  openHint(): void;
  closeHint(): void;
  syncPreferences(prefs: ShellRuntimePreferences): void;
}

export interface PluginShellShortcutEvent {
  readonly action: ShellRuntimeShortcutAction;
  readonly sourceIframe: HTMLIFrameElement | null;
}

export type PluginShellShortcutListener = (event: PluginShellShortcutEvent) => void;

const targets = new Set<PluginShellTarget>();
const shortcutListeners = new Set<PluginShellShortcutListener>();

let lastPreferences: ShellRuntimePreferences = {
  enabled: true,
  singleKeyLeaderEnabled: true,
};

export function getLastPluginShellPreferences(): ShellRuntimePreferences {
  return lastPreferences;
}

export function registerActivePluginShellTarget(target: PluginShellTarget): () => void {
  targets.add(target);
  target.syncPreferences(lastPreferences);
  return () => {
    targets.delete(target);
  };
}

export function dispatchPluginShellShortcut(
  action: ShellRuntimeShortcutAction,
  sourceIframe: HTMLIFrameElement | null,
): void {
  const event: PluginShellShortcutEvent = { action, sourceIframe };
  for (const listener of shortcutListeners) {
    listener(event);
  }
}

export function subscribePluginShellShortcut(listener: PluginShellShortcutListener): () => void {
  shortcutListeners.add(listener);
  return () => {
    shortcutListeners.delete(listener);
  };
}

function isTargetVisible(iframe: HTMLIFrameElement): boolean {
  if (!iframe.isConnected) return false;
  if (typeof iframe.getBoundingClientRect !== 'function') return false;
  const rect = iframe.getBoundingClientRect();
  return rect.width > 0 && rect.height > 0;
}

function activateTargetHint(target: PluginShellTarget): boolean {
  if (!isTargetVisible(target.iframe)) return false;
  if (typeof target.iframe.focus === 'function') {
    target.iframe.focus({ preventScroll: true });
  }
  target.openHint();
  return true;
}

export function tryOpenVisiblePluginHint(preferredTarget?: Element | null): boolean {
  const tagName = preferredTarget?.tagName?.toUpperCase();
  const hasSpecificOrigin = Boolean(preferredTarget && tagName !== 'BODY' && tagName !== 'HTML');
  if (hasSpecificOrigin) {
    for (const target of targets) {
      if (target.iframe === preferredTarget) {
        return activateTargetHint(target);
      }
    }
    return false;
  }
  for (const target of targets) {
    if (activateTargetHint(target)) return true;
  }
  return false;
}

export function closeAllPluginHints(): void {
  for (const target of targets) {
    target.closeHint();
  }
}

export function syncPluginShellPreferences(prefs: ShellRuntimePreferences): void {
  lastPreferences = {
    enabled: Boolean(prefs.enabled),
    singleKeyLeaderEnabled: Boolean(prefs.singleKeyLeaderEnabled),
  };
  for (const target of targets) {
    target.syncPreferences(lastPreferences);
  }
}

export function resetPluginShellBridgeForTests(): void {
  targets.clear();
  shortcutListeners.clear();
  lastPreferences = {
    enabled: true,
    singleKeyLeaderEnabled: true,
  };
}
