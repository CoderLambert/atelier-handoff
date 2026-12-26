/**
 * @file 声明桌面界面主题偏好域的 Typed RPC 契约。
 * @implementation 复用 shared/desktop/ui/theme.ts 既有通道名与 Zod schema，确保新旧 IPC 共存。
 * @updated 2026-12-26T06:13:00-06:00
 */
import {
  desktopUiThemeChannels,
  desktopUiThemeGetSchema,
  desktopUiThemeResultSchema,
  desktopUiThemeSetSchema,
} from '#shared/desktop/ui/theme.js';
import { defineRpcProcedure } from '#shared/desktop-rpc/types.js';

export const uiThemeRpcContract = {
  'uiTheme.get': defineRpcProcedure({
    channel: desktopUiThemeChannels.get,
    input: desktopUiThemeGetSchema,
    output: desktopUiThemeResultSchema,
  }),
  'uiTheme.set': defineRpcProcedure({
    channel: desktopUiThemeChannels.set,
    input: desktopUiThemeSetSchema,
    output: desktopUiThemeResultSchema,
  }),
} as const;

export type UiThemeRpcContract = typeof uiThemeRpcContract;
