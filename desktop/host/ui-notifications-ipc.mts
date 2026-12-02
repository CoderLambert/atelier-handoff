/**
 * @file 绑定桌面通知偏好与窗口唤醒 IPC。
 * @implementation 复用统一的可信偏好绑定器处理通知偏好读写，并绑定窗口激活通道及对称清理函数。
 * @updated 2026-12-02T09:05:00-06:00
 */
import { Notification, ipcMain, type BrowserWindow } from 'electron';
import {
  desktopUiNotificationChannels,
  desktopUiNotificationGetSchema,
  desktopUiNotificationResultSchema,
  desktopSystemNotificationInputSchema,
  desktopSystemNotificationResultSchema,
  desktopUiNotificationSetSchema,
  desktopWindowFocusResultSchema,
  type DesktopUiNotifications,
} from '../../shared/desktop-ui-notifications.js';
import { focusWindow } from './window.mjs';
import type { DesktopUiNotificationsPreferences } from './ui-notifications.mjs';
import { bindTrustedPreferenceIpc } from './trusted-ipc.mjs';

type Connection = { origin: string };

export function bindUiNotifications(
  preferences: DesktopUiNotificationsPreferences,
  getWindow: () => BrowserWindow | undefined,
  getConnection: () => Connection | undefined,
  isStopping: () => boolean,
  onChanged?: (notifications: DesktopUiNotifications) => void,
): () => void {
  const { assertTrustedIpc, unbind } = bindTrustedPreferenceIpc({
    channels: desktopUiNotificationChannels,
    getSchema: desktopUiNotificationGetSchema,
    setSchema: desktopUiNotificationSetSchema,
    resultSchema: desktopUiNotificationResultSchema,
    preferences,
    getWindow,
    getConnection,
    isStopping,
    messages: {
      invalidSource: 'Untrusted UI notifications request.',
      connectionChanged: 'UI notifications request connection changed.',
    },
    afterSet: onChanged ? (result) => onChanged(result) : undefined,
  });

  ipcMain.handle(desktopUiNotificationChannels.focusWindow, (event) => {
    const { owner } = assertTrustedIpc(event);
    focusWindow(owner);
    if (!owner.isFocused()) owner.flashFrame(true);
    return desktopWindowFocusResultSchema.parse({ focused: true });
  });

  ipcMain.handle(desktopUiNotificationChannels.showSystemNotification, (event, raw) => {
    const { owner } = assertTrustedIpc(event);
    const input = desktopSystemNotificationInputSchema.parse(raw);
    if (!Notification.isSupported()) {
      return desktopSystemNotificationResultSchema.parse({ shown: false });
    }
    const popup = new Notification({ title: input.title, body: input.body });
    popup.on('click', () => {
      if (!owner.isDestroyed()) focusWindow(owner);
    });
    popup.show();
    return desktopSystemNotificationResultSchema.parse({ shown: true });
  });

  return () => {
    unbind();
    ipcMain.removeHandler(desktopUiNotificationChannels.focusWindow);
    ipcMain.removeHandler(desktopUiNotificationChannels.showSystemNotification);
  };
}
