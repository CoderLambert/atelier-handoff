/**
 * @file 统一剪贴板写入，覆盖浏览器与 Electron 桌面宿主。
 * @implementation 优先 navigator.clipboard；在 Linux/Wayland 等场景被拒或不可用时回退到桌面 IPC 的 Electron clipboard；两者都失败时抛错，由调用方展示手动复制兜底 UI。
 * @updated 2026-12-04T01:40:00+08:00
 */
export type ClipboardWriteResult = { via: 'navigator' | 'desktop' };

export async function writeClipboardText(text: string): Promise<ClipboardWriteResult> {
  if (navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return { via: 'navigator' };
    } catch (error) {
      if (!window.atelierClipboard?.writeText) throw error;
    }
  }
  if (window.atelierClipboard?.writeText) {
    await window.atelierClipboard.writeText(text);
    return { via: 'desktop' };
  }
  throw new Error('No clipboard backend available.');
}
