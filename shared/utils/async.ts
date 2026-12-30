/**
 * @file 提供跨端复用的可中断异步睡眠、SSE 帧切分、条件异常捕获与资源释放原语。
 * @implementation 基于 p-catch-if 封装纯 Web/ES 标准原语（零 Node 内置依赖），支持前端与桌面/服务端共享，消除重连循环不可中断定时、仅 LF 切分与裸空 catch 吞错回归。
 * @updated 2026-12-29T07:37:00-08:00
 */
import pCatchIf from 'p-catch-if';

export { pCatchIf };

/**
 * Sleeps for `ms` milliseconds, resolving immediately if `signal` aborts.
 * Always cleans up both the timer and the abort listener.
 */
export function sleepAbortable(ms: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) return Promise.resolve();
  return new Promise<void>((resolve) => {
    const onAbort = () => {
      clearTimeout(timer);
      resolve();
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

export interface ParsedSseBlocks {
  readonly blocks: string[];
  readonly remainder: string;
}

/**
 * Splits a streaming SSE text buffer into complete event blocks and a trailing remainder,
 * supporting both LF (`\n\n`) and CRLF (`\r\n\r\n`) delimiters.
 */
export function parseSseBlocks(buffer: string): ParsedSseBlocks {
  const parts = buffer.split(/\r?\n\r?\n/);
  const remainder = parts.pop() ?? '';
  return { blocks: parts, remainder };
}

/**
 * Extracts and joins `data:` lines from a single SSE event block per WHATWG SSE rules
 * (stripping only a single leading space after `data:`).
 * Returns `undefined` when the block contains no `data:` lines (e.g. comments or heartbeats).
 */
export function extractSseData(block: string): string | undefined {
  const dataLines = block
    .split(/\r?\n/)
    .filter((line) => line.startsWith('data:'))
    .map((line) => (line.startsWith('data: ') ? line.slice(6) : line.slice(5)));
  return dataLines.length > 0 ? dataLines.join('\n') : undefined;
}

/**
 * Returns true when `error` represents an expected AbortController cancellation.
 */
export function isAbortError(error: unknown): boolean {
  if (error instanceof Error && error.name === 'AbortError') return true;
  if (typeof DOMException !== 'undefined' && error instanceof DOMException) {
    return error.name === 'AbortError';
  }
  return false;
}

/**
 * Returns true when `error` carries a matching `code` property (e.g. `ENOENT`, `ENOTDIR`).
 */
export function hasErrorCode(
  error: unknown,
  ...codes: string[]
): error is Error & { code: string } {
  if (error === null || typeof error !== 'object' || !('code' in error)) return false;
  const code = (error as { code?: unknown }).code;
  return typeof code === 'string' && codes.includes(code);
}

/**
 * Returns true for expected missing-path filesystem errors (`ENOENT`, `ENOTDIR`).
 */
export function isMissingFileError(error: unknown): error is Error & { code: string } {
  return hasErrorCode(error, 'ENOENT', 'ENOTDIR');
}

/**
 * Wraps `p-catch-if` to handle only rejections matching the given error code(s),
 * rethrowing all unexpected errors (e.g. `EACCES`, `TypeError`).
 */
export function catchIfErrorCode<T>(
  codes: string | readonly string[],
  fallback: T | ((error: Error) => T),
): (error: Error) => T {
  const list = typeof codes === 'string' ? [codes] : codes;
  const handler =
    typeof fallback === 'function' ? (fallback as (error: Error) => T) : () => fallback;
  return pCatchIf((error) => hasErrorCode(error, ...list), handler);
}

/**
 * Wraps `p-catch-if` to handle only `ENOENT` / `ENOTDIR` rejections,
 * rethrowing permission, I/O, and programmer errors.
 */
export function catchMissingFile<T>(fallback: T | ((error: Error) => T)): (error: Error) => T {
  return catchIfErrorCode(['ENOENT', 'ENOTDIR'], fallback);
}

/**
 * Cancels a Web ReadableStream or reader best-effort without leaking unhandled rejections.
 */
export function cancelQuietly(
  stream: { cancel(): Promise<unknown> } | null | undefined,
): Promise<void> {
  if (!stream) return Promise.resolve();
  return stream.cancel().then(
    () => undefined,
    () => undefined,
  );
}

/**
 * Closes a file handle, socket, or disposable resource best-effort without leaking unhandled rejections.
 */
export function closeQuietly(
  resource: { close(): Promise<unknown> } | null | undefined,
): Promise<void> {
  if (!resource) return Promise.resolve();
  return resource.close().then(
    () => undefined,
    () => undefined,
  );
}

/**
 * Keeps a serialized promise queue tail settled while callers still await the original promise.
 */
export function settleForQueue(promise: Promise<unknown>): Promise<void> {
  return promise.then(
    () => undefined,
    () => undefined,
  );
}

export interface IgnoreAbortErrorOptions {
  readonly signal?: AbortSignal;
  readonly disposed?: boolean;
  readonly warn?: (message: string, error: unknown) => void;
}

/**
 * Suppresses expected aborts/teardowns while logging unexpected rejections with a scoped prefix.
 */
export function ignoreAbortError(
  scope: string,
  error: unknown,
  options: IgnoreAbortErrorOptions = {},
): void {
  if (options.disposed || options.signal?.aborted || isAbortError(error)) return;
  const warn = options.warn ?? console.warn;
  warn(`${scope} failed:`, error);
}
