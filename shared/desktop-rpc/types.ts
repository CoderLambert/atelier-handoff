/**
 * @file 定义桌面端声明式 Typed RPC 与类型化事件订阅的核心契约类型及原语。
 * @implementation 基于 Zod schema 声明请求-响应过程与主进程推送事件，并推导方法名、事件名、入参出参及预加载窄桥接类型。
 * @updated 2026-12-03T22:38:00-06:00
 */
import type { z } from 'zod';

export interface RpcProcedure<
  TInput extends z.ZodType = z.ZodType,
  TOutput extends z.ZodType = z.ZodType,
> {
  readonly channel: string;
  readonly input: TInput;
  readonly output: TOutput;
}

export type RpcContract = Readonly<Record<string, RpcProcedure>>;

export type RpcMethodName<TContract extends RpcContract> = keyof TContract & string;

export type RpcInput<
  TContract extends RpcContract,
  TMethod extends RpcMethodName<TContract>,
> = z.infer<TContract[TMethod]['input']>;

export type RpcOutput<
  TContract extends RpcContract,
  TMethod extends RpcMethodName<TContract>,
> = z.infer<TContract[TMethod]['output']>;

export function defineRpcProcedure<
  TInput extends z.ZodType,
  TOutput extends z.ZodType,
>(procedure: {
  readonly channel: string;
  readonly input: TInput;
  readonly output: TOutput;
}): RpcProcedure<TInput, TOutput> {
  return Object.freeze({ ...procedure });
}

export interface RpcEvent<TPayload extends z.ZodType = z.ZodType> {
  readonly channel: string;
  readonly payload: TPayload;
}

export type RpcEventContract = Readonly<Record<string, RpcEvent>>;

export type RpcEventName<TContract extends RpcEventContract> = keyof TContract & string;

export type RpcEventPayload<
  TContract extends RpcEventContract,
  TEvent extends RpcEventName<TContract>,
> = z.infer<TContract[TEvent]['payload']>;

export function defineRpcEvent<TPayload extends z.ZodType>(event: {
  readonly channel: string;
  readonly payload: TPayload;
}): RpcEvent<TPayload> {
  return Object.freeze({ ...event });
}

export interface DesktopRpcBridge {
  invoke(method: string, input?: unknown): Promise<unknown>;
  subscribe?(event: string, listener: (payload: unknown) => void): () => void;
}
