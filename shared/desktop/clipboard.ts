/**
 * @file 定义桌面剪贴板窄 IPC 契约。
 * @implementation 渲染进程在 navigator.clipboard 不可用或被拒（常见于 Linux/Wayland）时，经可信 IPC 调用主进程 Electron clipboard 读写文本与主选区，共享 schema 对称校验输入输出长度上限。
 * @updated 2026-12-25T19:00:00+08:00
 */
import { z } from 'zod';

export const DESKTOP_CLIPBOARD_MAX_TEXT_LENGTH = 1_000_000;

export const desktopClipboardChannels = {
  writeText: 'atelier-clipboard:write-text',
  readText: 'atelier-clipboard:read-text',
} as const;

export const desktopClipboardSelectionSchema = z.enum(['clipboard', 'selection']);
export type DesktopClipboardSelection = z.infer<typeof desktopClipboardSelectionSchema>;

export const desktopClipboardWriteSchema = z
  .object({
    text: z.string().max(DESKTOP_CLIPBOARD_MAX_TEXT_LENGTH),
  })
  .strict();

export const desktopClipboardReadSchema = z
  .object({
    selection: desktopClipboardSelectionSchema.optional(),
  })
  .strict();

export const desktopClipboardReadResultSchema = z.string().max(DESKTOP_CLIPBOARD_MAX_TEXT_LENGTH);

export type DesktopClipboardBridge = {
  writeText(text: string): Promise<void>;
  readText?(selection?: DesktopClipboardSelection): Promise<string>;
};
