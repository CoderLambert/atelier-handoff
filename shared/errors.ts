/**
 * @file 定义共享应用错误类型、结构化 errno 守卫和统一时间戳辅助方法。
 * @implementation 保持零第三方与零内部依赖，供仅需抛出、识别 Node 文件系统错误或生成时间的服务端和前端模块直接引用。
 * @updated 2026-12-14T18:45:00+08:00
 */
export class AppError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly status = 400,
    readonly retryable = false,
    readonly details?: Readonly<Record<string, unknown>>,
  ) {
    super(message);
  }
}

export interface ErrnoLike {
  code: string;
}

/** Narrow an unknown thrown value to an object carrying a string `code` (e.g. Node errno errors). */
export function isErrnoException(error: unknown): error is ErrnoLike {
  return (
    typeof error === 'object' && error !== null && 'code' in error && typeof error.code === 'string'
  );
}

/** Compile-time exhaustiveness check for closed discriminated unions. */
export function assertNever(value: never): never {
  throw new Error(`Unexpected variant: ${String(value)}`);
}

export const now = () => new Date().toISOString();
