/**
 * @file 定义受控 shiki/core 词法高亮的双层大文件熔断阈值与只读判定函数。
 * @implementation 保护主线程在高行数或超长单行文件下不卡顿，且绝不降级 Monaco 模型的 languageId，确保后端 LSP 语义能力持续可用。
 * @updated 2026-12-22T04:22:00-08:00
 */

export const SHIKI_MAX_LOAD_LINES = 5_000;
export const SHIKI_MAX_LOAD_CHARS = 300_000;
export const SHIKI_MAX_TOKENIZE_LINE_DEPTH = 5_000;
export const SHIKI_MAX_TOKENIZE_LINE_LENGTH = 1_000;
export const SHIKI_TOKENIZE_TIME_LIMIT_MS = 50;

export interface ShikiModelSizeLike {
  getLineCount(): number;
  getValueLength(): number;
}

export function shouldSkipShikiForModel(model: ShikiModelSizeLike | null | undefined): boolean {
  if (!model) return false;
  return (
    model.getLineCount() > SHIKI_MAX_LOAD_LINES || model.getValueLength() > SHIKI_MAX_LOAD_CHARS
  );
}
