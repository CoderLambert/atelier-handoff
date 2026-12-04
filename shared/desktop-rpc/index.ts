/**
 * @file 静态聚合所有桌面端 Typed RPC 域契约并导出方法白名单。
 * @implementation 单源汇总已迁移域的声明式契约，向 preload、主进程与前端提供一致的方法名和入参出参类型推导。
 * @updated 2026-12-03T22:06:00-06:00
 */
import type { RpcInput, RpcMethodName, RpcOutput } from './types.js';
import { uiNotificationsRpcContract } from './ui-notifications.js';

export const desktopRpcContract = {
  ...uiNotificationsRpcContract,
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
  defineRpcProcedure,
  type DesktopRpcBridge,
  type RpcContract,
  type RpcInput,
  type RpcMethodName,
  type RpcOutput,
  type RpcProcedure,
} from './types.js';
export {
  uiNotificationsRpcContract,
  type UiNotificationsRpcContract,
} from './ui-notifications.js';
