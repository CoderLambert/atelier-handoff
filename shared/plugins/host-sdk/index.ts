/**
 * @file 显式命名聚合导出 @atelier/plugin-sdk 宿主前端扩展契约。
 * @implementation 汇总 core、ui-primitives、workbench、sdk、editor-navigation-history 以及面向插件透传的 editor-extensions/lsp 契约；纯运行时函数直连无 Zod 模块以避免插件产物间接打入 Zod 运行时，零 export *。
 * @updated 2026-12-29T22:45:00-08:00
 */
export { CUSTOM_LSP_PRESETS } from '#shared/editor-extensions/custom-lsp-presets.js';
export {
  buildActiveVimCheatsheet,
  filterVimCheatsheetEntries,
} from '#shared/editor-extensions/vim-cheatsheet.js';
export type {
  CustomLspPreset,
  CustomLspServerConfig,
  CustomLspTestResult,
  EditorExtensionInstallState,
  EditorExtensionKind,
  EditorExtensionManifest,
  EditorExtensionRuntimeItem,
  EditorExtensionRuntimeState,
  EditorExtensionScope,
  EditorExtensionsSnapshot,
  EditorExtensionsUpdatedEvent,
  VimCheatsheetCategory,
} from '#shared/editor-extensions/index.js';

export {
  listAvailableLanguageIds,
  resolveExtensionLanguageId,
  resolveMonacoLanguageId,
} from '#shared/lsp/languages.js';
export type {
  DynamicLspLanguageRule,
  LspDiagnostic,
  LspDiagnosticsEvent,
  LspDiagnosticsListResponse,
  LspDocumentSymbol,
  LspHoverResult,
  LspLocation,
  LspLogEntry,
  LspLogsResponse,
  LspProgressEvent,
  LspProgressItem,
  LspSeverity,
  LspStatusSummary,
  SaveProjectFileResponse,
} from '#shared/lsp/index.js';

export {
  ATELIER_HOST_SDK_VERSION,
  ATELIER_PLUGIN_RUNTIME_GLOBAL,
  ATELIER_PLUGIN_RUNTIME_SHIM_BASE,
  type AtelierHostCommandsApi,
  type AtelierHostEventsApi,
  type OpenPluginSurfaceRequest,
  type PluginCommandExecuteFailureReason,
  type PluginCommandExecuteResult,
  type PluginCommandRegistration,
  type PluginCrossEventMeta,
  type PluginDisposable,
  type PluginDisposeHandle,
  type PluginSlotComponent,
  type PluginSlotRegistration,
  type PluginSlotRenderProps,
  type PluginSurfaceComponent,
  type PluginSurfaceRegistration,
  type PluginSurfaceRenderProps,
  type PluginToastOptions,
  type QualifiedPluginCommandSummary,
} from './core.js';

export {
  type AtelierEditorOpenLocationMeta,
  type AtelierEditorRevealTarget,
  type AtelierEditorVimCommand,
  type AtelierFileViewerRegistration,
  type AtelierFileViewerRenderProps,
  type AtelierHostBadgeProps,
  type AtelierHostButtonProps,
  type AtelierHostCodeEditorProps,
  type AtelierInlineDiffPreview,
  type AtelierHostCodeViewerProps,
  type AtelierHostDiffBlockProps,
  type AtelierHostFilePreviewProps,
  type AtelierHostInputProps,
  type AtelierHostLogStreamStep,
  type AtelierHostLogStreamViewerProps,
  type AtelierHostSchemaViewerProps,
  type AtelierHostSplitPaneItem,
  type AtelierHostSplitPaneProps,
  type AtelierHostCheckboxProps,
  type AtelierHostSwitchProps,
  type AtelierHostTextareaProps,
  type AtelierHostTooltipProps,
  type AtelierHostUiPrimitives,
  type AtelierRegisteredFileViewer,
} from './ui-primitives.js';

export {
  type AtelierHostShortcutBinding,
  type AtelierHostShortcutPreferencesSnapshot,
  type AtelierHostWorkbenchApi,
  type AtelierHostWorkbenchBrowserApi,
  type AtelierHostWorkbenchChatApi,
  type AtelierHostWorkbenchDiagnosticsApi,
  type AtelierHostWorkbenchEditorExtensionsApi,
  type AtelierHostWorkbenchFilesApi,
  type AtelierHostWorkbenchGitApi,
  type AtelierHostWorkbenchTerminalApi,
  type InsertToComposerFileQuote,
  type InsertToComposerRequest,
  type OpenBrowserUrlRequest,
  type OpenFilePreviewRequest,
  type OpenGitDiffRequest,
  type OpenGitPanelRequest,
  type ReadWorkspaceFileRequest,
  type RunInWorkbenchTerminalRequest,
  type RunInWorkbenchTerminalResult,
  type SaveWorkspaceFileRequest,
  type WorkbenchActionFailureReason,
  type WorkbenchActionResult,
  type WorkbenchModuleStatus,
} from './workbench.js';

export {
  type AtelierHostContextApi,
  type AtelierHostSDK,
  type AtelierHostStorageApi,
  type AtelierHostUiApi,
  type AtelierHostWorkerApi,
  type AtelierHostWorkerStreamHandlers,
  type AtelierHostWorkerStreamSubscription,
  type AtelierPluginReactRuntime,
  type AtelierTrustedPluginModule,
} from './sdk.js';

export {
  createEditorNavigationHistoryStore,
  EMPTY_NAVIGATION_HISTORY,
  isSameFileNearby,
  MAX_NAVIGATION_HISTORY_ENTRIES,
  navigateBack,
  navigateForward,
  normalizeNavigationEntry,
  peekBackTarget,
  peekForwardTarget,
  pruneNavigationPath,
  recordNavigationOrigin,
  remapNavigationPath,
  rollbackNavigationOrigin,
  SAME_FILE_MERGE_LINE_THRESHOLD,
  type EditorNavigationEntry,
  type EditorNavigationHistoryStore,
  type NavigationStepResult,
  type ProjectNavigationHistoryState,
} from '../editor-navigation-history.js';

export type {
  AstFixStrategy,
  AstRuleBlastRadiusMatch,
  AstRuleExamplePreview,
  AstRuleLanguage,
  AstRulePreference,
  AstRulePreferencesResponse,
  AstRulePreferenceUpsert,
  AstRulePreviewRequest,
  AstRulePreviewResponse,
  AstRulesCatalogResponse,
  AstReplaceRequest,
  AstReplaceResponse,
  AstReplaceSingleMatch,
  AstRuleSummary,
  AstSearchLanguage,
  AstSearchMatch,
  AstSearchRequest,
  AstSearchResponse,
} from '#shared/ast-rules/index.js';
export type { AstFixRequest, AstFixSseEvent, AstFixStep } from '#shared/code-actions/ast-fix.js';

export type { LspTextEdit } from '#shared/lsp/types.js';
