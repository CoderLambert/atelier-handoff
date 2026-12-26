/**
 * @file 声明桌面剪贴板域的 Typed RPC 契约。
 * @implementation 复用 shared/desktop/clipboard.ts 既有通道名与 Zod schema，提供主进程文本写入与剪贴板/主选区读取能力。
 * @updated 2026-12-26T06:13:00-06:00
 */
import { z } from 'zod';
import {
  desktopClipboardChannels,
  desktopClipboardReadResultSchema,
  desktopClipboardReadSchema,
  desktopClipboardWriteSchema,
} from '#shared/desktop/clipboard.js';
import { defineRpcProcedure } from '../types.js';

export const clipboardRpcContract = {
  'clipboard.writeText': defineRpcProcedure({
    channel: desktopClipboardChannels.writeText,
    input: desktopClipboardWriteSchema,
    output: z.undefined(),
  }),
  'clipboard.readText': defineRpcProcedure({
    channel: desktopClipboardChannels.readText,
    input: desktopClipboardReadSchema,
    output: desktopClipboardReadResultSchema,
  }),
} as const;

export type ClipboardRpcContract = typeof clipboardRpcContract;
