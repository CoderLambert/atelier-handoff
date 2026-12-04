/**
 * @file 提供前端访问可选桌面文件桥的入口。
 * @implementation 委托 desktop-rpc 文件域适配器，优先走 Typed RPC 并兼容旧 window.atelierDesktopFiles，纯 Web 环境返回 undefined。
 * @updated 2026-12-03T22:24:00-06:00
 */
import type { DesktopFilesBridge } from '@shared/desktop-files';
import { resolveDesktopFilesBridge } from './desktop-rpc/files';

export function desktopFilesBridge(): DesktopFilesBridge | undefined {
  return resolveDesktopFilesBridge();
}
