/**
 * @file 统一剪贴板读写，覆盖浏览器与 Electron 桌面宿主。
 * @implementation 桌面宿主下优先经主进程 Electron clipboard 读写（彻底规避 Linux/Wayland 渲染进程权限与焦点限制），纯 Web 模式回退到 navigator.clipboard。
 * @updated 2026-12-25T19:00:00+08:00
 */
import type { DesktopClipboardSelection } from '@shared/desktop/clipboard';
import { desktopClipboardClient, isDesktopClipboardAvailable } from '@/desktop-rpc/clipboard';

export type ClipboardWriteResult = { via: 'navigator' | 'desktop' };
export type ClipboardReadResult = { text: string; via: 'navigator' | 'desktop' };

export async function writeClipboardText(text: string): Promise<ClipboardWriteResult> {
  if (isDesktopClipboardAvailable()) {
    try {
      if (await desktopClipboardClient.writeText(text)) {
        return { via: 'desktop' };
      }
    } catch (error) {
      if (typeof navigator === 'undefined' || !navigator.clipboard?.writeText) throw error;
    }
  }
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(text);
    return { via: 'navigator' };
  }
  throw new Error('No clipboard backend available.');
}

export async function readClipboardText(
  selection?: DesktopClipboardSelection,
): Promise<ClipboardReadResult> {
  if (isDesktopClipboardAvailable()) {
    try {
      const desktopText = await desktopClipboardClient.readText(selection);
      if (desktopText !== null) {
        // Intentional ergonomic fallback: when middle-clicking with an empty primary
        // selection (e.g. after using an in-app "Copy" button on Wayland/Linux), read
        // the system clipboard instead of silently doing nothing.
        if (selection === 'selection' && desktopText === '') {
          const fallbackText = await desktopClipboardClient.readText('clipboard');
          if (fallbackText !== null) {
            return { text: fallbackText, via: 'desktop' };
          }
        }
        return { text: desktopText, via: 'desktop' };
      }
    } catch (error) {
      if (typeof navigator === 'undefined' || !navigator.clipboard?.readText) throw error;
    }
  }
  if (typeof navigator !== 'undefined' && navigator.clipboard?.readText) {
    const text = await navigator.clipboard.readText();
    return { text, via: 'navigator' };
  }
  throw new Error('No clipboard backend available.');
}
