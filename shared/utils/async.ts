/**
 * @file 提供跨端复用的可中断异步睡眠、SSE 帧切分与非 AbortError 告警原语。
 * @implementation 纯 Web/ES 标准实现（零 Node 内置依赖），支持前端与桌面/服务端共享，消除重连循环不可中断定时、仅 LF 切分及静默吞错回归。
 * @updated 2026-12-29T04:53:00-08:00
 */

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
 * Extracts and joins `data:` lines from a single SSE event block.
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
