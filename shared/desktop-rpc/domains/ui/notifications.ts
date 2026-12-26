/**
 * @file 声明桌面通知与窗口唤醒域的 Typed RPC 契约。
 * @implementation 复用 shared/desktop/ui/notifications.ts 的既有通道名与 Zod schema，确保新旧 IPC 共存。
 * @updated 2026-12-26T06:13:00-06:00
 */
import { z } from 'zod';
import {
  desktopSystemNotificationInputSchema,
  desktopSystemNotificationResultSchema,
  desktopUiNotificationChannels,
  desktopUiNotificationGetSchema,
  desktopUiNotificationResultSchema,
  desktopUiNotificationSetSchema,
  desktopWindowFocusResultSchema,
} from '#shared/desktop/ui/notifications.js';
import { defineRpcProcedure } from '#shared/desktop-rpc/types.js';

export const uiNotificationsRpcContract = {
  'uiNotifications.get': defineRpcProcedure({
    channel: desktopUiNotificationChannels.get,
    input: desktopUiNotificationGetSchema,
    output: desktopUiNotificationResultSchema,
  }),
  'uiNotifications.set': defineRpcProcedure({
    channel: desktopUiNotificationChannels.set,
    input: desktopUiNotificationSetSchema,
    output: desktopUiNotificationResultSchema,
  }),
  'uiNotifications.focusWindow': defineRpcProcedure({
    channel: desktopUiNotificationChannels.focusWindow,
    input: z.undefined(),
    output: desktopWindowFocusResultSchema,
  }),
  'uiNotifications.showSystemNotification': defineRpcProcedure({
    channel: desktopUiNotificationChannels.showSystemNotification,
    input: desktopSystemNotificationInputSchema,
    output: desktopSystemNotificationResultSchema,
  }),
} as const;

export type UiNotificationsRpcContract = typeof uiNotificationsRpcContract;
