/**
 * @file 声明主进程向渲染进程推送的所有类型化桌面事件契约（4 条推送通道）。
 * @implementation 复用既有浏览器状态、快捷键命令与消息通道推送的通道名与 Zod schema，提供静态事件白名单。
 * @updated 2026-12-03T22:38:00-06:00
 */
import {
  channelStatusSchema,
  desktopChannelsIpc,
  pendingPairingSchema,
} from '../channels.js';
import { desktopBrowserChannels, desktopBrowserStateSchema } from '../desktop-browser.js';
import { desktopShortcutChannels, desktopShortcutCommandSchema } from '../desktop-shortcuts.js';
import { defineRpcEvent, type RpcEventName, type RpcEventPayload } from './types.js';

export const desktopRpcEvents = {
  'browser.state': defineRpcEvent({
    channel: desktopBrowserChannels.state,
    payload: desktopBrowserStateSchema,
  }),
  'shortcuts.command': defineRpcEvent({
    channel: desktopShortcutChannels.command,
    payload: desktopShortcutCommandSchema,
  }),
  'channels.statusChanged': defineRpcEvent({
    channel: desktopChannelsIpc.statusChanged,
    payload: channelStatusSchema,
  }),
  'channels.pairingRequested': defineRpcEvent({
    channel: desktopChannelsIpc.pairingRequested,
    payload: pendingPairingSchema,
  }),
} as const;

export type DesktopRpcEventContract = typeof desktopRpcEvents;
export type DesktopRpcEventName = RpcEventName<DesktopRpcEventContract>;
export type DesktopRpcEventPayload<TEvent extends DesktopRpcEventName> = RpcEventPayload<
  DesktopRpcEventContract,
  TEvent
>;

export const desktopRpcEventNames = Object.freeze(
  Object.keys(desktopRpcEvents) as DesktopRpcEventName[],
);

export function isDesktopRpcEvent(event: unknown): event is DesktopRpcEventName {
  return (
    typeof event === 'string' &&
    Object.prototype.hasOwnProperty.call(desktopRpcEvents, event)
  );
}
