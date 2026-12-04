/**
 * @file 提供纯函数形态的桌面 RPC 与事件订阅窄桥接分发工厂。
 * @implementation 封装静态方法/事件白名单检查、入参出参及事件载荷 Zod 校验与幂等退订，供 preload 极薄接线及纯 Node 单测复用。
 * @updated 2026-12-03T22:38:00-06:00
 */
import { desktopRpcEvents, isDesktopRpcEvent } from './events.js';
import { desktopRpcContract, isDesktopRpcMethod } from './contract.js';
import type { DesktopRpcBridge, RpcContract, RpcEventContract } from './types.js';

export type RpcChannelInvoker = (channel: string, input: unknown) => Promise<unknown>;
export type RpcChannelSubscriber = (
  channel: string,
  listener: (payload: unknown) => void,
) => () => void;

export function createDesktopRpcBridge(
  invokeChannel: RpcChannelInvoker,
  subscribeChannel?: RpcChannelSubscriber,
  contract: RpcContract = desktopRpcContract,
  eventContract: RpcEventContract = desktopRpcEvents,
): DesktopRpcBridge {
  const bridge: DesktopRpcBridge = {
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

  if (subscribeChannel) {
    bridge.subscribe = (event: string, listener: (payload: unknown) => void): (() => void) => {
      if (typeof listener !== 'function') {
        throw new TypeError('A desktop RPC event listener function is required.');
      }
      const isAllowed =
        eventContract === desktopRpcEvents
          ? isDesktopRpcEvent(event)
          : typeof event === 'string' && Object.prototype.hasOwnProperty.call(eventContract, event);
      if (!isAllowed) {
        throw new Error(`Unknown desktop RPC event: ${String(event)}`);
      }
      const definition = eventContract[event];
      if (!definition) {
        throw new Error(`Unknown desktop RPC event: ${String(event)}`);
      }
      const rawUnsubscribe = subscribeChannel(definition.channel, (rawPayload: unknown) => {
        const parsed = definition.payload.safeParse(rawPayload);
        if (parsed.success) listener(parsed.data);
      });
      let unsubscribed = false;
      return () => {
        if (unsubscribed) return;
        unsubscribed = true;
        rawUnsubscribe();
      };
    };
  }

  return bridge;
}
