/**
 * @file 封装桌面通知域的前端传输适配器。
 * @implementation 优先通过 Typed RPC 调用宿主能力，未注入时兼容旧 window.atelierUiNotifications，纯 Web 模式返回 undefined 以安全降级。
 * @updated 2026-12-03T22:10:00-06:00
 */
import type {
  DesktopSystemNotificationInput,
  DesktopUiNotifications,
  DesktopUiNotificationsBridge,
} from '@shared/desktop/ui-notifications';
import { isDesktopRpcAvailable, tryCallDesktopRpc } from './client';

function legacyBridge(): DesktopUiNotificationsBridge | undefined {
  return typeof window !== 'undefined' ? window.atelierUiNotifications : undefined;
}

export function isDesktopUiNotificationsAvailable(): boolean {
  return isDesktopRpcAvailable() || Boolean(legacyBridge());
}

export function canShowDesktopSystemNotification(): boolean {
  return isDesktopRpcAvailable() || Boolean(legacyBridge()?.showSystemNotification);
}

export const desktopUiNotificationsClient = {
  async get(): Promise<DesktopUiNotifications | undefined> {
    if (isDesktopRpcAvailable()) {
      return tryCallDesktopRpc('uiNotifications.get');
    }
    return legacyBridge()?.get();
  },

  async set(notifications: DesktopUiNotifications): Promise<DesktopUiNotifications | undefined> {
    if (isDesktopRpcAvailable()) {
      return tryCallDesktopRpc('uiNotifications.set', notifications);
    }
    return legacyBridge()?.set(notifications);
  },

  async focusWindow(): Promise<{ focused: boolean } | undefined> {
    if (isDesktopRpcAvailable()) {
      return tryCallDesktopRpc('uiNotifications.focusWindow');
    }
    return legacyBridge()?.focusWindow();
  },

  async showSystemNotification(
    input: DesktopSystemNotificationInput,
  ): Promise<{ shown: boolean } | undefined> {
    if (isDesktopRpcAvailable()) {
      return tryCallDesktopRpc('uiNotifications.showSystemNotification', input);
    }
    return legacyBridge()?.showSystemNotification?.(input);
  },
};
