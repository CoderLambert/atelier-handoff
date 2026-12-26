/**
 * @file 兼容重导出桌面通知偏好契约（已归档至 shared/desktop/ui/notifications.ts）。
 * @implementation 仅作为历史路径薄转发层，显式重导出 notifications 契约。
 * @updated 2026-12-26T06:11:00-06:00
 */
export {
  defaultDesktopUiNotifications,
  desktopSystemNotificationInputSchema,
  desktopSystemNotificationResultSchema,
  desktopUiNotificationChannels,
  desktopUiNotificationGetSchema,
  desktopUiNotificationPreferenceSchema,
  desktopUiNotificationResultSchema,
  desktopUiNotificationSetSchema,
  desktopUiNotificationsSchema,
  desktopWindowFocusResultSchema,
  resolveDesktopUiNotifications,
  soundThemes,
  type DesktopSystemNotificationInput,
  type DesktopUiNotifications,
  type DesktopUiNotificationsBridge,
  type SoundTheme,
} from './ui/notifications.js';
