/**
 * @file 兼容重导出桌面主题偏好契约（已归档至 shared/desktop/ui/theme.ts）。
 * @implementation 仅作为历史路径薄转发层，显式重导出 theme 契约。
 * @updated 2026-12-26T06:11:00-06:00
 */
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
} from './ui/theme.js';
