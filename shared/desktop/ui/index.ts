/**
 * @file 显式命名聚合导出桌面 UI 偏好（语言、通知、主题）IPC 契约。
 * @implementation 汇总 language、notifications 与 theme 三个子模块，零 export *。
 * @updated 2026-12-26T06:11:00-06:00
 */
export {
  desktopUiLanguageChannels,
  desktopUiLanguageGetSchema,
  desktopUiLanguagePreferenceSchema,
  desktopUiLanguageResultSchema,
  desktopUiLanguageSetSchema,
  type DesktopUiLanguageBridge,
} from './language.js';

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
} from './notifications.js';

export {
  allUiThemes,
  defaultUiTheme,
  desktopUiThemeChannels,
  desktopUiThemeGetSchema,
  desktopUiThemePreferenceSchema,
  desktopUiThemeResultSchema,
  desktopUiThemeSetSchema,
  resolveUiTheme,
  uiThemeBackgroundColors,
  uiThemeSchema,
  type DesktopUiThemeBridge,
  type UiTheme,
} from './theme.js';
