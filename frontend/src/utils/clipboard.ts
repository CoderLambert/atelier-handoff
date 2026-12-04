/**
 * @file 统一剪贴板写入，覆盖浏览器与 Electron 桌面宿主。
 * @implementation 优先 navigator.clipboard；在 Linux/Wayland 等场景被拒或不可用时通过桌面剪贴板适配器回退到宿主剪贴板；均不可用时抛错。
 * @updated 2026-12-03T22:24:00-06:00
 */
import {
  desktopClipboardClient,
  isDesktopClipboardAvailable,
} from '@/desktop-rpc/clipboard';

export type ClipboardWriteResult = { via: 'navigator' | 'desktop' };

export async function writeClipboardText(text: string): Promise<ClipboardWriteResult> {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return { via: 'navigator' };
    } catch (error) {
      if (!isDesktopClipboardAvailable()) throw error;
    }
  }
  if (await desktopClipboardClient.writeText(text)) {
    return { via: 'desktop' };
  }
  throw new Error('No clipboard backend available.');
}
