/**
 * @file 声明桌面剪贴板域的 Typed RPC 契约。
 * @implementation 复用 shared/desktop-clipboard.ts 既有通道名与 Zod schema，确保新旧 IPC 共存。
 * @updated 2026-12-03T22:21:00-06:00
 */
import { z } from 'zod';
import {
  desktopClipboardChannels,
  desktopClipboardWriteSchema,
} from '../desktop-clipboard.js';
import { defineRpcProcedure } from './types.js';

export const clipboardRpcContract = {
  'clipboard.writeText': defineRpcProcedure({
    channel: desktopClipboardChannels.writeText,
    input: desktopClipboardWriteSchema,
    output: z.undefined(),
  }),
} as const;

export type ClipboardRpcContract = typeof clipboardRpcContract;
