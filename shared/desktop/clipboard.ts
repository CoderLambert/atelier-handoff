/**
 * @file 定义桌面剪贴板窄 IPC 契约。
 * @implementation 渲染进程在 navigator.clipboard 不可用或被拒（常见于 Linux/Wayland）时，经可信 IPC 调用主进程 Electron clipboard，共享 schema 校验文本长度。
 * @updated 2026-12-04T01:40:00+08:00
 */
import { z } from 'zod';

export const desktopClipboardChannels = {
  writeText: 'atelier-clipboard:write-text',
} as const;

export const desktopClipboardWriteSchema = z
  .object({
    text: z.string().max(1_000_000),
  })
  .strict();

export type DesktopClipboardBridge = {
  writeText(text: string): Promise<void>;
};
