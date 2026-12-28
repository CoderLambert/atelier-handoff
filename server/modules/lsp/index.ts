/**
 * @file 导出 server/modules/lsp 领域统一接口（显式命名导出，零 export *）。
 * @implementation 聚合 LSP 管理器、适配器注册表、Tailwind CSS v3/v4 适配器、stdio JSON-RPC 客户端、格式化器、相对路径列举及带乐观锁的受控文件保存模块。
 * @updated 2026-12-28T11:04:00-08:00
 */
export { isAstDryRunVirtualPath } from './aggregation.js';
export {
  MAX_EDITABLE_FILE_BYTES,
  readProjectFileRawWithMeta,
  readProjectFileWithMeta,
  saveProjectFile,
  type ProjectFileRawWithMeta,
  type ProjectFileWithMeta,
} from './file-save.js';
export {
  buildFormatterArgs,
  computeFullDocumentTextEdit,
  computeMinimalDocumentTextEdits,
  disposeOxfmtLspPool,
  formatProjectDocument,
  inferFormatterLanguage,
  runFormatterSubprocess,
  type FormatDocumentOptions,
  type SupportedFormatterId,
} from './formatter.js';
export {
  createGenericLspAdapter,
  deepMergeSettings,
  type GenericLspAdapterContext,
} from './generic-adapter.js';
export { createStdioLspClient } from './jsonrpc-client.js';
export { createLspManager } from './manager.js';
export { listRelativePathEntries } from './path-entries.js';
export {
  createDefaultLspAdapters,
  createGoServerAdapter,
  createPythonServerAdapter,
  createRustServerAdapter,
  createTypeScriptServerAdapter,
  findExecutableInDirs,
  findNearestRoot,
  getPathDirs,
  getPythonProbeDirs,
  GO_EXTENSIONS,
  GO_LANGUAGE_IDS,
  languageIdForPath,
  PYTHON_EXTENSIONS,
  PYTHON_LANGUAGE_IDS,
  RUST_EXTENSIONS,
  RUST_LANGUAGE_IDS,
  TS_JS_EXTENSIONS,
  TS_JS_LANGUAGE_IDS,
  type DefaultLspAdapterRuntimeOptions,
  type LspProbeEnv,
  type TypeScriptAdapterRuntimeOptions,
} from './registry.js';
export {
  buildTailwindLspSettings,
  createTailwindCssServerAdapter,
  DEFAULT_TAILWIND_CLASS_FUNCTIONS,
  DEFAULT_TAILWIND_LSP_SETTINGS,
  detectPrimaryTailwindCssEntry,
  isTailwindProjectRoot,
  parseTailwindClassFunctionsSetting,
  sanitizeTailwindConfigFileSetting,
  TAILWIND_EXTENSIONS,
  TAILWIND_LANGUAGE_IDS,
  type TailwindAdapterOptions,
} from './tailwindcss-adapter.js';
export type {
  LspBackendClient,
  LspClientCapability,
  LspExternalLocationResolution,
  LspExternalReadResult,
  LspLogEntry,
  LspManager,
  LspManagerOptions,
  LspNavigationCapability,
  LspServerAdapter,
  LspServerSpawnSpec,
  LspServerStateChangeEvent,
  LspSessionBridgeContext,
} from './types.js';
export {
  applyTextEditsToContent,
  applyWorkspaceEditToDisk,
  normalizeProtocolCodeActions,
  normalizeProtocolPrepareRename,
  normalizeProtocolWorkspaceEdit,
  normalizeProtocolWorkspaceEditStrict,
} from './workspace-edit.js';
