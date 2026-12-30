/**
 * @file 导出服务端代码片段子模块公共 API（SnippetService、四源合并与安全落盘原语）。
 * @implementation 作为 server/modules/editor-extensions/snippets 唯一桶入口。
 * @updated 2026-12-30T15:18:00+08:00
 */
export {
  assertSafeAncestorDirsNoSymlink,
  assertValidPackFilename,
  computeSha256,
  deleteSnippetPackFileSafe,
  ensureSafeSnippetsDir,
  listSafeSnippetFiles,
  readSnippetPackFileSafe,
  resolveProjectSnippetsDir,
  resolveUserSnippetsDir,
  SNIPPET_PACK_FILE_EXT,
  SNIPPET_PACK_MAX_FILE_BYTES,
  withPackWriteLock,
  writeSnippetPackFileSafe,
} from './fs-safety.js';
export { mergeSnippetPacksForLanguage, type LoadedSnippetPackRecord } from './merge.js';
export {
  createSnippetService,
  type SnippetService,
  type SnippetServiceOptions,
  type SnippetUpdatedEvent,
} from './service.js';
export { loadInstalledPluginSnippetPacks } from './plugin-loader.js';
