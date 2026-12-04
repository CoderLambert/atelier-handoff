/**
 * @file 封装桌面界面主题偏好域的前端传输适配器。
 * @implementation 优先通过 Typed RPC 读写桌面主题偏好，未注入时兼容旧 window.atelierUiTheme，纯 Web 模式返回 undefined。
 * @updated 2026-12-03T22:24:00-06:00
 */
import type { DesktopUiThemeBridge, UiTheme } from '@shared/desktop/ui-theme';
import { isDesktopRpcAvailable, tryCallDesktopRpc } from './client';

function legacyBridge(): DesktopUiThemeBridge | undefined {
  return typeof window !== 'undefined' ? window.atelierUiTheme : undefined;
}

export function isDesktopUiThemeAvailable(): boolean {
  return isDesktopRpcAvailable() || Boolean(legacyBridge());
}

export const desktopUiThemeClient = {
  async get(): Promise<UiTheme | undefined> {
    if (isDesktopRpcAvailable()) {
      return tryCallDesktopRpc('uiTheme.get');
    }
    return legacyBridge()?.get();
  },

  async set(theme: UiTheme): Promise<UiTheme | undefined> {
    if (isDesktopRpcAvailable()) {
      return tryCallDesktopRpc('uiTheme.set', theme);
    }
    return legacyBridge()?.set(theme);
  },
};
