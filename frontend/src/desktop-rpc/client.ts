/**
 * @file 提供前端强类型桌面 RPC 调用客户端与纯 Web 环境降级原语。
 * @implementation 基于 shared/desktop-rpc 单源契约自动推导入参出参类型，在无宿主桥接的 Web 或单测环境下明确判定并安全降级。
 * @updated 2026-12-03T22:10:00-06:00
 */
import {
  desktopRpcContract,
  type DesktopRpcInput,
  type DesktopRpcMethod,
  type DesktopRpcOutput,
} from '@shared/desktop-rpc/index';

export class DesktopRpcUnavailableError extends Error {
  readonly method: DesktopRpcMethod;

  constructor(method: DesktopRpcMethod) {
    super(`Desktop RPC bridge is unavailable for method "${method}".`);
    this.name = 'DesktopRpcUnavailableError';
    this.method = method;
  }
}

export function isDesktopRpcAvailable(): boolean {
  return typeof window !== 'undefined' && typeof window.atelierRpc?.invoke === 'function';
}

type RpcCallArgs<TMethod extends DesktopRpcMethod> =
  DesktopRpcInput<TMethod> extends undefined
    ? [input?: undefined]
    : [input: DesktopRpcInput<TMethod>];

export async function callDesktopRpc<TMethod extends DesktopRpcMethod>(
  method: TMethod,
  ...args: RpcCallArgs<TMethod>
): Promise<DesktopRpcOutput<TMethod>> {
  const bridge = typeof window !== 'undefined' ? window.atelierRpc : undefined;
  if (!bridge || typeof bridge.invoke !== 'function') {
    throw new DesktopRpcUnavailableError(method);
  }
  const procedure = desktopRpcContract[method];
  const parsedInput = procedure.input.parse(args[0]);
  const response: unknown = await bridge.invoke(method, parsedInput);
  return procedure.output.parse(response) as DesktopRpcOutput<TMethod>;
}

export async function tryCallDesktopRpc<TMethod extends DesktopRpcMethod>(
  method: TMethod,
  ...args: RpcCallArgs<TMethod>
): Promise<DesktopRpcOutput<TMethod> | undefined> {
  if (!isDesktopRpcAvailable()) return undefined;
  return callDesktopRpc(method, ...args);
}
