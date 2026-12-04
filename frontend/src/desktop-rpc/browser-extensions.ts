/**
 * @file 封装桌面浏览器扩展（Vimium）域的前端传输适配器。
 * @implementation 优先通过 Typed RPC 调用扩展管理，未注入时兼容旧 window.atelierBrowserExtensions，纯 Web 模式返回 undefined。
 * @updated 2026-12-03T22:32:00-06:00
 */
import type {
  DesktopBrowserExtensionRequest,
  DesktopBrowserExtensionState,
} from '@shared/desktop-browser-extension';
import { callDesktopRpc, isDesktopRpcAvailable } from './client';

function legacyBridge() {
  return typeof window !== 'undefined' ? window.atelierBrowserExtensions : undefined;
}

export function isDesktopBrowserExtensionsAvailable(): boolean {
  return isDesktopRpcAvailable() || Boolean(legacyBridge());
}

export const desktopBrowserExtensionsClient = {
  async vimium(
    request: DesktopBrowserExtensionRequest,
  ): Promise<DesktopBrowserExtensionState | undefined> {
    if (isDesktopRpcAvailable()) {
      return callDesktopRpc('browserExtensions.vimium', request);
    }
    return legacyBridge()?.vimium(request);
  },
};
