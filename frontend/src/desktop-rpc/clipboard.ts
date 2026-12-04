/**
 * @file 封装桌面剪贴板域的前端传输适配器。
 * @implementation 优先通过 Typed RPC 调用主进程剪贴板写入，未注入时兼容旧 window.atelierClipboard，纯 Web 模式返回 false。
 * @updated 2026-12-03T22:24:00-06:00
 */
import type { DesktopClipboardBridge } from '@shared/desktop/clipboard';
import { callDesktopRpc, isDesktopRpcAvailable } from './client';

function legacyBridge(): DesktopClipboardBridge | undefined {
  return typeof window !== 'undefined' ? window.atelierClipboard : undefined;
}

export function isDesktopClipboardAvailable(): boolean {
  return isDesktopRpcAvailable() || Boolean(legacyBridge()?.writeText);
}

export const desktopClipboardClient = {
  async writeText(text: string): Promise<boolean> {
    if (isDesktopRpcAvailable()) {
      await callDesktopRpc('clipboard.writeText', { text });
      return true;
    }
    const legacy = legacyBridge();
    if (legacy?.writeText) {
      await legacy.writeText(text);
      return true;
    }
    return false;
  },
};
