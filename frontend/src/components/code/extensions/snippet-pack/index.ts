/**
 * @file 导出可复用代码片段包引擎（预览渲染、官方文档格式化、CompletionItemProvider 工厂）。
 * @implementation 显式命名重导出 snippet-pack 模块公共 API，供内置片段扩展与外部插件贡献统一复用。
 * @updated 2026-12-29T21:15:00-08:00
 */
export { buildSafeCodeFence, renderSnippetPreview } from './preview';
export { buildSnippetDocumentation } from './documentation';
export { createSnippetPackExtension } from './provider';
