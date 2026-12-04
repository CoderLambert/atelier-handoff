/**
 * @file 定义桌面端声明式 Typed RPC 的核心契约类型与声明原语。
 * @implementation 基于 Zod schema 声明单条 RPC 过程并推导方法名、入参、出参及预加载窄桥接类型，保持纯声明零运行时副作用。
 * @updated 2026-12-03T22:06:00-06:00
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

export interface DesktopRpcBridge {
  invoke(method: string, input?: unknown): Promise<unknown>;
}
