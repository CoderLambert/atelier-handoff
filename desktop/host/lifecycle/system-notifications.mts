/**
 * @file 提供桌面端窗口唤醒闪烁与操作系统原生通知投递服务。
 * @implementation 下沉 Electron Notification、点击回焦及 Linux notify-send 子进程回退逻辑，与 IPC 绑定解耦。
 * @updated 2026-12-03T22:08:00-06:00
 */
import { execFile } from 'node:child_process';
import { Notification, type BrowserWindow } from 'electron';
import type { DesktopSystemNotificationInput } from '../../../shared/desktop-ui-notifications.js';
import { focusWindow } from './window.mjs';

function sendLinuxNotificationFallback(title: string, body: string): Promise<boolean> {
  return new Promise((resolve) => {
    if (process.platform !== 'linux') {
      resolve(false);
      return;
    }
    execFile('notify-send', ['-a', 'Atelier', title, body], { timeout: 3000 }, (error) => {
      resolve(!error);
    });
  });
}

export function focusAndAlertWindow(owner: BrowserWindow): { focused: boolean } {
  focusWindow(owner);
  if (!owner.isFocused()) owner.flashFrame(true);
  return { focused: true };
}

export async function showDesktopSystemNotification(
  owner: BrowserWindow,
  input: DesktopSystemNotificationInput,
): Promise<{ shown: boolean }> {
  if (Notification.isSupported()) {
    try {
      const popup = new Notification({ title: input.title, body: input.body });
      popup.on('click', () => {
        if (!owner.isDestroyed()) focusWindow(owner);
      });
      popup.show();
      return { shown: true };
    } catch {
      // Fall through to Linux notify-send fallback.
    }
  }
  const shown = await sendLinuxNotificationFallback(input.title, input.body);
  return { shown };
}
