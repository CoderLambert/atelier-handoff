/**
 * @file 静态聚合所有桌面端 Typed RPC 域契约与类型化事件并导出白名单。
 * @implementation 单源汇总已迁移域的声明式契约及 4 条推送事件，向 preload、主进程与前端提供一致的类型推导。
 * @updated 2026-12-03T22:38:00-06:00
 */
import type { RpcInput, RpcMethodName, RpcOutput } from './types.js';
import { browserExtensionsRpcContract } from './browser-extensions.js';
import { channelsRpcContract } from './channels.js';
import { clipboardRpcContract } from './clipboard.js';
import { filesRpcContract } from './files.js';
import { gitRpcContract } from './git.js';
import { uiLanguageRpcContract } from './ui-language.js';
import { uiNotificationsRpcContract } from './ui-notifications.js';
import { uiThemeRpcContract } from './ui-theme.js';

export const desktopRpcContract = {
  ...uiNotificationsRpcContract,
  ...uiLanguageRpcContract,
  ...uiThemeRpcContract,
  ...clipboardRpcContract,
  ...filesRpcContract,
  ...gitRpcContract,
  ...channelsRpcContract,
  ...browserExtensionsRpcContract,
} as const;

export type DesktopRpcContract = typeof desktopRpcContract;
export type DesktopRpcMethod = RpcMethodName<DesktopRpcContract>;
export type DesktopRpcInput<TMethod extends DesktopRpcMethod> = RpcInput<
  DesktopRpcContract,
  TMethod
>;
export type DesktopRpcOutput<TMethod extends DesktopRpcMethod> = RpcOutput<
  DesktopRpcContract,
  TMethod
>;

export const desktopRpcMethods = Object.freeze(
  Object.keys(desktopRpcContract) as DesktopRpcMethod[],
);

export function isDesktopRpcMethod(method: unknown): method is DesktopRpcMethod {
  return (
    typeof method === 'string' &&
    Object.prototype.hasOwnProperty.call(desktopRpcContract, method)
  );
}

export {
  defineRpcEvent,
  defineRpcProcedure,
  type DesktopRpcBridge,
  type RpcContract,
  type RpcEvent,
  type RpcEventContract,
  type RpcEventName,
  type RpcEventPayload,
  type RpcInput,
  type RpcMethodName,
  type RpcOutput,
  type RpcProcedure,
} from './types.js';
export {
  desktopRpcEventNames,
  desktopRpcEvents,
  isDesktopRpcEvent,
  type DesktopRpcEventContract,
  type DesktopRpcEventName,
  type DesktopRpcEventPayload,
} from './events.js';
export {
  browserExtensionsRpcContract,
  type BrowserExtensionsRpcContract,
} from './browser-extensions.js';
export { channelsRpcContract, type ChannelsRpcContract } from './channels.js';
export { clipboardRpcContract, type ClipboardRpcContract } from './clipboard.js';
export { filesRpcContract, type FilesRpcContract } from './files.js';
export { gitRpcContract, type GitRpcContract } from './git.js';
export { uiLanguageRpcContract, type UiLanguageRpcContract } from './ui-language.js';
export {
  uiNotificationsRpcContract,
  type UiNotificationsRpcContract,
} from './ui-notifications.js';
export { uiThemeRpcContract, type UiThemeRpcContract } from './ui-theme.js';
