/**
 * @file 兼容重导出浏览器扩展 IPC 契约（已归档至 shared/desktop/browser/extension.ts）。
 * @implementation 仅作为历史路径薄转发层，显式重导出扩展契约符号。
 * @updated 2026-12-26T06:10:00-06:00
 */
export {
  desktopBrowserExtensionChannel,
  desktopBrowserExtensionModeSchema,
  desktopBrowserExtensionRequestSchema,
  desktopBrowserExtensionStateSchema,
  type DesktopBrowserExtensionRequest,
  type DesktopBrowserExtensionState,
} from './browser/extension.js';
