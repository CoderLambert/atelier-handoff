/**
 * @file 宿主受控多语言代码格式化薄门面（向后兼容导出）。
 * @implementation 转发 server/modules/lsp/formatter/* 子模块的格式化编排、常驻 oxfmt --lsp 客户端池、进程内 Prettier、CLI 执行与最小编辑计算能力。
 * @updated 2026-12-28T10:52:00-08:00
 */
export {
  formatProjectDocument,
  type FormatDocumentOptions,
  type SupportedFormatterId,
} from './formatter/format-document.js';
export { buildFormatterArgs, runFormatterSubprocess } from './formatter/subprocess.js';
export {
  computeFullDocumentTextEdit,
  computeMinimalDocumentTextEdits,
  inferFormatterLanguage,
} from './formatter/text-edits.js';
export { disposeOxfmtLspPool } from './formatter/oxfmt-lsp-pool.js';
