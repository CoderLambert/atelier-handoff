/**
 * @file 封装桌面快捷键域的前端传输适配器。
 * @implementation 命令推送优先走类型化桌面事件订阅并兼容旧 window.atelierShortcuts，快捷键注册保留专用 documentFrame 通道。
 * @updated 2026-12-03T22:39:00-06:00
 */
import type { DesktopShortcutsBridge } from '@shared/desktop/shortcuts';
import { isDesktopRpcEventsAvailable, subscribeDesktopRpcEvent } from './client';

function legacyBridge(): DesktopShortcutsBridge | undefined {
  return typeof window !== 'undefined' ? window.atelierShortcuts : undefined;
}

export function resolveDesktopShortcutsBridge(): DesktopShortcutsBridge | undefined {
  const legacy = legacyBridge();
  if (!legacy) return undefined;
  if (!isDesktopRpcEventsAvailable()) return legacy;
  return {
    update: (registration) => legacy.update(registration),
    onCommand: (callback) => subscribeDesktopRpcEvent('shortcuts.command', callback),
  };
}
