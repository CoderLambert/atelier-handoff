/**
 * @file 提供前端强类型桌面 RPC 调用与类型化事件订阅客户端及纯 Web 环境降级原语。
 * @implementation 基于 shared/desktop-rpc 单源契约自动推导入参、出参与事件载荷类型，在无宿主桥接环境下明确判定并安全降级。
 * @updated 2026-12-03T22:39:00-06:00
 */
import {
  desktopRpcContract,
  desktopRpcEvents,
  type DesktopRpcEventName,
  type DesktopRpcEventPayload,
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

export function isDesktopRpcEventsAvailable(): boolean {
  return typeof window !== 'undefined' && typeof window.atelierRpc?.subscribe === 'function';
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

export function subscribeDesktopRpcEvent<TEvent extends DesktopRpcEventName>(
  event: TEvent,
  listener: (payload: DesktopRpcEventPayload<TEvent>) => void,
): () => void {
  const subscribe = typeof window !== 'undefined' ? window.atelierRpc?.subscribe : undefined;
  if (typeof subscribe !== 'function') {
    return () => undefined;
  }
  const definition = desktopRpcEvents[event];
  return subscribe(event, (rawPayload: unknown) => {
    const parsed = definition.payload.safeParse(rawPayload);
    if (parsed.success) {
      listener(parsed.data as DesktopRpcEventPayload<TEvent>);
    }
  });
}
