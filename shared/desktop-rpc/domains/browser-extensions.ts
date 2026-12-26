/**
 * @file 声明桌面浏览器扩展（Vimium）域的 Typed RPC 契约。
 * @implementation 复用 shared/desktop/browser/extension.ts 既有通道与 Zod schema。
 * @updated 2026-12-26T06:13:00-06:00
 */
import {
  desktopBrowserExtensionChannel,
  desktopBrowserExtensionRequestSchema,
  desktopBrowserExtensionStateSchema,
} from '#shared/desktop/browser/extension.js';
import { defineRpcProcedure } from '../types.js';

export const browserExtensionsRpcContract = {
  'browserExtensions.vimium': defineRpcProcedure({
    channel: desktopBrowserExtensionChannel,
    input: desktopBrowserExtensionRequestSchema,
    output: desktopBrowserExtensionStateSchema,
  }),
} as const;

export type BrowserExtensionsRpcContract = typeof browserExtensionsRpcContract;
