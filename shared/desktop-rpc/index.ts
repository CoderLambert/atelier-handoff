/**
 * @file 静态聚合所有桌面端 Typed RPC 域契约与类型化事件并导出白名单。
 * @implementation 单源汇总已迁移域的声明式契约及 4 条推送事件，向 preload、主进程与前端提供一致的类型推导。
 * @updated 2026-12-04T09:10:00Z
 */
export {
  desktopRpcContract,
  desktopRpcMethods,
  isDesktopRpcMethod,
  type DesktopRpcContract,
  type DesktopRpcInput,
  type DesktopRpcMethod,
  type DesktopRpcOutput,
} from './contract.js';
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
export { uiNotificationsRpcContract, type UiNotificationsRpcContract } from './ui-notifications.js';
export { uiThemeRpcContract, type UiThemeRpcContract } from './ui-theme.js';
