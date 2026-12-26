/**
 * @file Monaco 与 Atelier 后端统一 LSP 服务的公共桥接入口。
 * @implementation 聚合导出 monaco-lsp/ 下的状态上下文、补全悬浮、诊断修复、跳转重命名与生命周期子模块，保持调用方兼容。
 * @updated 2026-12-26T03:22:00-06:00
 */
export {
  ATELIER_LSP_MARKER_OWNER,
  MONACO_FORMATTABLE_LANGUAGES,
  getModelLspContext,
  isBackendLspFile,
  mapFilePathToMonacoLanguage,
  partitionWorkspaceEditByOpenModels,
  type MarkerSeverityLike,
  type MonacoModelLspContext,
  type OpenLocationMeta,
} from './monaco-lsp/state';
export {
  getDefaultCompletionTriggerCharacters,
  isCompletionServerDelegated,
  registerDelegatedCompletionServer,
  syncLspCompletionTriggerCharacters,
} from './monaco-lsp/completion-hover';
export {
  mapLspDiagnosticsToMarkers,
  mapMonacoMarkersToLspDiagnostics,
  type MonacoMarkerInput,
} from './monaco-lsp/diagnostics';
export {
  ensureMonacoFormattingProviderForLanguage,
  mapLspDocumentHighlightsToMonaco,
  mapLspDocumentSymbolsToMonaco,
} from './monaco-lsp/navigation';
export {
  attachModelToBackendLsp,
  ensureMonacoLspProviders,
  ensureMonacoLspProvidersForLanguage,
  type AttachModelLspDeps,
  type AttachedModelLspHandle,
} from './monaco-lsp/lifecycle';
