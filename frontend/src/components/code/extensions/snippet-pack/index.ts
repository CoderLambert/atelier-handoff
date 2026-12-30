/**
 * @file 导出通用代码片段包引擎（Provider 工厂、展开预览渲染、声明式自动导入、官方富文档构造与 Surround With 动作）。
 * @implementation 作为 snippet-pack 子域唯一对外入口，避免外部模块直接耦合内部子文件。
 * @updated 2026-12-30T05:32:00-08:00
 */
export { extractImportsForSelection, formatImportSpecPreview } from './auto-import';
export { buildSafeCodeFence, renderSnippetPreview } from './preview';
export { buildSnippetDocumentation } from './documentation';
export { createSnippetPackExtension, resolveSnippetPrefixToken } from './provider';
export { insertSnippetViaController, registerSnippetSurroundCodeActions } from './surround-action';
export type { SurroundSnippetEntry } from './surround-action';
