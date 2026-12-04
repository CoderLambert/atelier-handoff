/**
 * @file 定义桌面系统托盘关闭拦截与常驻判定策略。
 * @implementation 保持纯函数与共享 32x32 图标数据无 Electron 运行时依赖，便于单元测试直接校验。
 * @updated 2026-12-04T23:31:00+08:00
 */
import { TRAY_ICON_PNG_BASE64 } from '#shared/desktop/icon.js';

export { TRAY_ICON_PNG_BASE64 };

export interface TrayClosePolicyInput {
  stopping: boolean;
  quitting: boolean;
  trayAvailable: boolean;
  minimizeToTrayOnClose: boolean;
}

export function shouldHideWindowOnClose(input: TrayClosePolicyInput): boolean {
  if (input.stopping || input.quitting) return false;
  return input.trayAvailable && input.minimizeToTrayOnClose;
}

export function shouldKeepAliveWhenWindowsClosed(input: TrayClosePolicyInput): boolean {
  return shouldHideWindowOnClose(input);
}
