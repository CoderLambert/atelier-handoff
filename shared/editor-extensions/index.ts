/**
 * @file 导出 shared/editor-extensions 跨端纯契约与内置 Catalog。
 * @implementation 显式命名聚合编辑器扩展类型、Zod Schema 与官方内置扩展清单，保持零 Node/React 依赖。
 * @updated 2026-12-28T11:16:00-08:00
 */
export {
  BUILTIN_EDITOR_EXTENSIONS,
  getBuiltinEditorExtensionManifest,
  findBuiltinEditorExtensionByLspServerId,
  BUILTIN_FEATURE_EXTENSIONS,
  BUILTIN_FORMATTER_EXTENSIONS,
  BUILTIN_LSP_EXTENSIONS,
  BUILTIN_VIM_EXTENSIONS,
} from './catalog.js';

export {
  editorExtensionKinds,
  editorExtensionKindSchema,
  editorExtensionScopes,
  editorExtensionScopeSchema,
  editorExtensionInstallStates,
  editorExtensionInstallStateSchema,
  editorExtensionResolvedSources,
  editorExtensionResolvedSourceSchema,
  editorExtensionRuntimeStates,
  editorExtensionRuntimeStateSchema,
  editorExtensionSettingFieldSchema,
  editorExtensionRegistryModes,
  editorExtensionRegistryModeSchema,
  editorExtensionPlatformBindingSchema,
  editorExtensionPlatformPackageSchema,
  editorExtensionCompanionPackageSchema,
  editorExtensionPackageSpecSchema,
  editorExtensionInstallHintsSchema,
  editorExtensionRecommendWhenSchema,
  lspProbeStrategies,
  lspProbeStrategySchema,
  lspHookIds,
  lspHookIdSchema,
  lspWorkspacePackageSchema,
  lspFallbackBinarySchema,
  lspLaunchSpecSchema,
  editorExtensionManifestSchema,
  editorExtensionRuntimeItemSchema,
  editorExtensionsSnapshotSchema,
  editorExtensionsUpdatedEventSchema,
  setEditorExtensionEnabledRequestSchema,
  updateEditorExtensionSettingsRequestSchema,
  setFileAssociationRequestSchema,
  editorExtensionActionRequestSchema,
  editorExtensionScopeEntrySchema,
  editorExtensionGlobalSettingsFileSchema,
  editorExtensionProjectOverridesFileSchema,
} from './types.js';
export type {
  EditorExtensionKind,
  EditorExtensionScope,
  EditorExtensionInstallState,
  EditorExtensionResolvedSource,
  EditorExtensionRuntimeState,
  EditorExtensionSettingField,
  EditorExtensionRegistryMode,
  EditorExtensionPlatformBinding,
  EditorExtensionPlatformPackage,
  EditorExtensionCompanionPackage,
  EditorExtensionPackageSpec,
  EditorExtensionInstallHints,
  EditorExtensionRecommendWhen,
  LspProbeStrategy,
  LspHookId,
  LspWorkspacePackage,
  LspFallbackBinary,
  LspLaunchSpec,
  EditorExtensionManifest,
  EditorExtensionRuntimeItem,
  EditorExtensionsSnapshot,
  EditorExtensionsUpdatedEvent,
  SetEditorExtensionEnabledRequest,
  UpdateEditorExtensionSettingsRequest,
  SetFileAssociationRequest,
  EditorExtensionActionRequest,
  EditorExtensionScopeEntry,
  EditorExtensionGlobalSettingsFile,
  EditorExtensionProjectOverridesFile,
} from './types.js';

export {
  pluginSnippetItemSchema,
  pluginSnippetPackContributionSchema,
  pluginSchemaCatalogContributionSchema,
  pluginMonacoFeatureContributionSchema,
  pluginEditorExtensionContributionSchema,
  validatePluginEditorExtensions,
} from './contributions.js';
export type {
  EditorExtensionTrustLevel,
  PluginSnippetItem,
  PluginSnippetPackContribution,
  PluginSchemaCatalogContribution,
  PluginMonacoFeatureContribution,
  PluginEditorExtensionContribution,
  ValidatedPluginEditorExtension,
  RejectedPluginEditorExtension,
  PluginEditorExtensionValidationResult,
} from './contributions.js';

export {
  FORBIDDEN_CUSTOM_LSP_ENV_KEYS,
  validateCustomLspCommand,
  validateCustomLspEnv,
  customLspServerSchema,
  customLspFileSchema,
  customLspTestRequestSchema,
  customLspTestResultSchema,
  customLspToManifest,
} from './custom-lsp.js';
export type {
  CustomLspServerConfig,
  CustomLspFile,
  CustomLspTestRequest,
  CustomLspTestResult,
} from './custom-lsp.js';

export { CUSTOM_LSP_PRESETS } from './custom-lsp-presets.js';
export type { CustomLspPreset } from './custom-lsp-presets.js';

export {
  VIM_CHEATSHEET_CATEGORIES,
  buildActiveVimCheatsheet,
  filterVimCheatsheetEntries,
} from './vim-cheatsheet.js';
export type {
  VimCheatsheetCategory,
  VimCheatsheetMode,
  BilingualText,
  VimCheatsheetCategoryMeta,
  VimCheatsheetEntry,
  VimCheatsheetResult,
} from './vim-cheatsheet.js';
