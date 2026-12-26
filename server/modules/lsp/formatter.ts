/**
 * @file 宿主受控多语言代码格式化薄门面（向后兼容导出）。
 * @implementation 转发 server/modules/lsp/formatter/* 子模块的格式化编排、进程内 Prettier、CLI 执行与最小编辑计算能力。
 * @updated 2026-12-26T08:08:00-06:00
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
