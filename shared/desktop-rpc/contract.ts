/**
 * @file 静态聚合所有桌面端 Typed RPC 方法契约与白名单判定函数。
 * @implementation 从 index.ts 剥离供 bridge.ts 直接引用，消除同模块内反向导入 ./index。
 * @updated 2026-12-04T09:10:00Z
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
    typeof method === 'string' && Object.prototype.hasOwnProperty.call(desktopRpcContract, method)
  );
}
