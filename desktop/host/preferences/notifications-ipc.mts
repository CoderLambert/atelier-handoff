/**
 * @file 绑定桌面通知偏好与窗口唤醒的声明式 Typed RPC 路由。
 * @implementation 仅负责将 uiNotificationsRpcContract 映射到偏好持久化与系统通知宿主服务，复用统一安全守卫与对称清理。
 * @updated 2026-12-03T22:08:00-06:00
 */
import type { BrowserWindow } from 'electron';
import type { DesktopUiNotifications } from '../../../shared/desktop-ui-notifications.js';
import { uiNotificationsRpcContract } from '../../../shared/desktop-rpc/ui-notifications.js';
import { bindTrustedRpcProcedures } from '../rpc/registry.mjs';
import {
  focusAndAlertWindow,
  showDesktopSystemNotification,
} from '../lifecycle/system-notifications.mjs';
import type { DesktopUiNotificationsPreferences } from './notifications.mjs';

type Connection = { origin: string };

export function bindUiNotifications(
  preferences: DesktopUiNotificationsPreferences,
  getWindow: () => BrowserWindow | undefined,
  getConnection: () => Connection | undefined,
  isStopping: () => boolean,
  onChanged?: (notifications: DesktopUiNotifications) => void,
): () => void {
  const { unbind } = bindTrustedRpcProcedures({
    contract: uiNotificationsRpcContract,
    getWindow,
    getConnection,
    isStopping,
    handlers: {
      'uiNotifications.get': () => preferences.get(),
      'uiNotifications.set': async (input, ctx) => {
        const result = await preferences.set(input, ctx.assertCurrentConnection);
        ctx.assertCurrentConnection();
        onChanged?.(result);
        return result;
      },
      'uiNotifications.focusWindow': (_input, { owner }) => focusAndAlertWindow(owner),
      'uiNotifications.showSystemNotification': (input, { owner }) =>
        showDesktopSystemNotification(owner, input),
    },
  });

  return unbind;
}
