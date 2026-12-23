/**
 * @file 提供固定容量（100 条 / 16 KB）的 LSP 实例内存环形日志缓冲器。
 * @implementation 零写盘、零高频 SSE，按 FIFO 淘汰旧条目，采集 stderr 与 window/logMessage / window/showMessage 供前端按需排障拉取。
 * @updated 2026-12-22T20:50:00-08:00
 */
import type { LspLogEntry } from './types.js';

const DEFAULT_MAX_ENTRIES = 100;
const DEFAULT_MAX_BYTES = 16 * 1024;

export interface LspLogBuffer {
  push(entry: {
    readonly source: LspLogEntry['source'];
    readonly level?: LspLogEntry['level'];
    readonly message: string;
  }): void;
  pushChunk(source: LspLogEntry['source'], rawText: string, level?: LspLogEntry['level']): void;
  getEntries(): readonly LspLogEntry[];
  clear(): void;
}

export function createLspLogBuffer(options?: {
  readonly maxEntries?: number;
  readonly maxBytes?: number;
}): LspLogBuffer {
  const maxEntries = options?.maxEntries ?? DEFAULT_MAX_ENTRIES;
  const maxBytes = options?.maxBytes ?? DEFAULT_MAX_BYTES;
  const entries: LspLogEntry[] = [];
  let totalBytes = 0;

  const push: LspLogBuffer['push'] = (input) => {
    const trimmed = input.message.trimEnd();
    if (!trimmed) return;
    const message =
      Buffer.byteLength(trimmed, 'utf8') > maxBytes
        ? trimmed.slice(0, Math.floor(maxBytes / 2))
        : trimmed;
    const byteLen = Buffer.byteLength(message, 'utf8');
    const record: LspLogEntry = {
      timestamp: new Date().toISOString(),
      source: input.source,
      ...(input.level ? { level: input.level } : {}),
      message,
    };
    entries.push(record);
    totalBytes += byteLen;

    while (entries.length > maxEntries || (totalBytes > maxBytes && entries.length > 1)) {
      const removed = entries.shift();
      if (removed) {
        totalBytes -= Buffer.byteLength(removed.message, 'utf8');
      }
    }
  };

  return {
    push,
    pushChunk(source, rawText, level) {
      for (const line of rawText.split(/\r?\n/u)) {
        if (line.trim()) {
          push({ source, ...(level ? { level } : {}), message: line });
        }
      }
    },
    getEntries() {
      return [...entries];
    },
    clear() {
      entries.length = 0;
      totalBytes = 0;
    },
  };
}
