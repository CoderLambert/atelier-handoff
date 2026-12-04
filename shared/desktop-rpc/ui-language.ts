/**
 * @file 声明桌面界面语言偏好域的 Typed RPC 契约。
 * @implementation 复用 shared/desktop-ui-language.ts 既有通道名与 Zod schema，确保新旧 IPC 共存。
 * @updated 2026-12-03T22:21:00-06:00
 */
import {
  desktopUiLanguageChannels,
  desktopUiLanguageGetSchema,
  desktopUiLanguageResultSchema,
  desktopUiLanguageSetSchema,
} from '../desktop-ui-language.js';
import { defineRpcProcedure } from './types.js';

export const uiLanguageRpcContract = {
  'uiLanguage.get': defineRpcProcedure({
    channel: desktopUiLanguageChannels.get,
    input: desktopUiLanguageGetSchema,
    output: desktopUiLanguageResultSchema,
  }),
  'uiLanguage.set': defineRpcProcedure({
    channel: desktopUiLanguageChannels.set,
    input: desktopUiLanguageSetSchema,
    output: desktopUiLanguageResultSchema,
  }),
} as const;

export type UiLanguageRpcContract = typeof uiLanguageRpcContract;
