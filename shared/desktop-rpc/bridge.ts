/**
 * @file 提供纯函数形态的桌面 RPC 窄桥接分发工厂。
 * @implementation 封装静态方法白名单检查与入参出参 Zod 校验，供 preload 极薄接线及纯 Node 单元测试直接复用。
 * @updated 2026-12-03T22:06:00-06:00
 */
import { desktopRpcContract, isDesktopRpcMethod } from './index.js';
import type { DesktopRpcBridge, RpcContract } from './types.js';

export type RpcChannelInvoker = (channel: string, input: unknown) => Promise<unknown>;

export function createDesktopRpcBridge(
  invokeChannel: RpcChannelInvoker,
  contract: RpcContract = desktopRpcContract,
): DesktopRpcBridge {
  return {
    async invoke(method: string, input?: unknown): Promise<unknown> {
      const isAllowed =
        contract === desktopRpcContract
          ? isDesktopRpcMethod(method)
          : typeof method === 'string' && Object.prototype.hasOwnProperty.call(contract, method);
      if (!isAllowed) {
        throw new Error(`Unknown desktop RPC method: ${String(method)}`);
      }
      const procedure = contract[method];
      if (!procedure) {
        throw new Error(`Unknown desktop RPC method: ${String(method)}`);
      }
      const parsedInput = procedure.input.parse(input);
      const response: unknown = await invokeChannel(procedure.channel, parsedInput);
      return procedure.output.parse(response);
    },
  };
}
