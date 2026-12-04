/**
 * @file 定义桌面主进程跨子模块共享的 Typed RPC 绑定器类型。
 * @implementation 位于 desktop/ 顶层仅含类型声明，允许 desktop/channels 与 desktop/browser 接收主进程注入的绑定器而不触碰 desktop/host 私有边界。
 * @updated 2026-12-03T22:29:00-06:00
 */
import type { BrowserWindow, IpcMainInvokeEvent } from 'electron';
import type {
  RpcContract,
  RpcInput,
  RpcMethodName,
  RpcOutput,
} from '../shared/desktop-rpc/types.js';

export interface TrustedRpcContext<Connection extends { origin: string }> {
  readonly event: IpcMainInvokeEvent;
  readonly owner: BrowserWindow;
  readonly connection: Connection;
  assertCurrentConnection(): void;
}

export type TrustedRpcHandlers<
  TContract extends RpcContract,
  Connection extends { origin: string },
> = {
  [TMethod in RpcMethodName<TContract>]: (
    input: RpcInput<TContract, TMethod>,
    context: TrustedRpcContext<Connection>,
  ) => Promise<RpcOutput<TContract, TMethod>> | RpcOutput<TContract, TMethod>;
};

export interface TrustedRpcErrorMessages {
  readonly invalidSource?: () => string;
  readonly connectionChanged?: () => string;
  readonly invalidInput?: () => string;
  readonly invalidOutput?: () => string;
}

export type TrustedRpcBinder<Connection extends { origin: string }> = <
  TContract extends RpcContract,
>(options: {
  contract: TContract;
  handlers: TrustedRpcHandlers<TContract, Connection>;
  messages?: TrustedRpcErrorMessages;
}) => { unbind: () => void };
