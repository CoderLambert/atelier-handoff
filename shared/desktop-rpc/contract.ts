/**
 * @file 静态聚合所有桌面端 Typed RPC 方法契约与白名单判定函数。
 * @implementation 从 index.ts 剥离供 bridge.ts 直接引用，消除同模块内反向导入 ./index。
 * @updated 2026-12-26T06:14:00-06:00
 */
import type { RpcInput, RpcMethodName, RpcOutput } from './types.js';
import { browserExtensionsRpcContract } from './domains/browser-extensions.js';
import { channelsRpcContract } from './domains/channels.js';
import { clipboardRpcContract } from './domains/clipboard.js';
import { filesRpcContract } from './domains/files.js';
import { gitRpcContract } from './domains/git.js';
import { uiLanguageRpcContract } from './domains/ui/language.js';
import { uiNotificationsRpcContract } from './domains/ui/notifications.js';
import { uiThemeRpcContract } from './domains/ui/theme.js';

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
    typeof method === 'string' && Object.prototype.hasOwnProperty.call(desktopRpcContract, method)
  );
}
