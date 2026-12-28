/**
 * @file 定义宿主编辑器扩展体系（5 类正交扩展点、双层配置与运行时状态）的跨端纯契约与 Zod Schema。
 * @implementation 零 Node/React 依赖，供服务端 EditorExtensionService、前端 MonacoExtensionHost、sdk.workbench.editorExtensions 桥接与 Code Explorer IDE 插件共享。
 * @updated 2026-12-28T13:54:00-08:00
 */
import { z } from 'zod';

export const editorExtensionKinds = [
  'monaco-feature',
  'vim-extension',
  'lsp-server',
  'formatter',
  'schema-catalog',
  'snippet-pack',
] as const;
export type EditorExtensionKind = (typeof editorExtensionKinds)[number];
export const editorExtensionKindSchema = z.enum(editorExtensionKinds);

export const editorExtensionScopes = ['global', 'project'] as const;
export type EditorExtensionScope = (typeof editorExtensionScopes)[number];
export const editorExtensionScopeSchema = z.enum(editorExtensionScopes);

export const editorExtensionInstallStates = [
  'builtin',
  'not-installed',
  'installing',
  'installed',
  'workspace-local',
  'failed',
] as const;
export type EditorExtensionInstallState = (typeof editorExtensionInstallStates)[number];
export const editorExtensionInstallStateSchema = z.enum(editorExtensionInstallStates);

export const editorExtensionResolvedSources = [
  'builtin',
  'workspace',
  'managed',
  'system-path',
] as const;
export type EditorExtensionResolvedSource = (typeof editorExtensionResolvedSources)[number];
export const editorExtensionResolvedSourceSchema = z.enum(editorExtensionResolvedSources);

export const editorExtensionRuntimeStates = [
  'idle',
  'starting',
  'ready',
  'unavailable',
  'broken',
] as const;
export type EditorExtensionRuntimeState = (typeof editorExtensionRuntimeStates)[number];
export const editorExtensionRuntimeStateSchema = z.enum(editorExtensionRuntimeStates);

export const editorExtensionSettingFieldSchema = z.looseObject({
  key: z.string().min(1),
  type: z.enum(['boolean', 'string', 'number', 'enum', 'string-array']),
  labelKey: z.string().min(1),
  descriptionKey: z.string().optional(),
  defaultValue: z.union([z.boolean(), z.string(), z.number(), z.array(z.string())]),
  enumValues: z.array(z.string()).optional(),
  min: z.number().optional(),
  max: z.number().optional(),
});
export type EditorExtensionSettingField = z.infer<typeof editorExtensionSettingFieldSchema>;

export const editorExtensionRegistryModes = ['auto', 'npmjs', 'npmmirror', 'custom'] as const;
export type EditorExtensionRegistryMode = (typeof editorExtensionRegistryModes)[number];
export const editorExtensionRegistryModeSchema = z.enum(editorExtensionRegistryModes);

export const editorExtensionPlatformPackageSchema = z.looseObject({
  packageName: z.string().min(1),
  binaryRelativePath: z.string().min(1),
});
export type EditorExtensionPlatformPackage = z.infer<typeof editorExtensionPlatformPackageSchema>;

export const editorExtensionPlatformBindingSchema = z.looseObject({
  packageName: z.string().min(1),
  targetSubdir: z.string().min(1),
});
export type EditorExtensionPlatformBinding = z.infer<typeof editorExtensionPlatformBindingSchema>;

export const editorExtensionCompanionPackageSchema = z.looseObject({
  packageName: z.string().min(1),
  versionTag: z.string().min(1).optional(),
  targetSubdir: z.string().min(1),
});
export type EditorExtensionCompanionPackage = z.infer<typeof editorExtensionCompanionPackageSchema>;

export const editorExtensionPackageSpecSchema = z.looseObject({
  packageName: z.string().min(1),
  versionTag: z.string().min(1).optional(),
  binName: z.string().min(1),
  defaultEntryRelativePath: z.string().min(1).optional(),
  platformPackages: z.record(z.string(), editorExtensionPlatformPackageSchema).optional(),
  optionalPlatformBindings: z.record(z.string(), editorExtensionPlatformBindingSchema).optional(),
  companionPackages: z.array(editorExtensionCompanionPackageSchema).optional(),
});
export type EditorExtensionPackageSpec = z.infer<typeof editorExtensionPackageSpecSchema>;

export const editorExtensionInstallHintsSchema = z.looseObject({
  macos: z.string().min(1).optional(),
  linux: z.string().min(1).optional(),
  windows: z.string().min(1).optional(),
});
export type EditorExtensionInstallHints = z.infer<typeof editorExtensionInstallHintsSchema>;

export const editorExtensionRecommendWhenSchema = z.looseObject({
  anyFiles: z.array(z.string()).optional(),
  anyPackageDeps: z.array(z.string()).optional(),
});
export type EditorExtensionRecommendWhen = z.infer<typeof editorExtensionRecommendWhenSchema>;

export const lspProbeStrategies = [
  'node',
  'python',
  'go',
  'rust',
  'jvm',
  'c-cpp',
  'system',
] as const;
export type LspProbeStrategy = (typeof lspProbeStrategies)[number];
export const lspProbeStrategySchema = z.enum(lspProbeStrategies);

export const lspHookIds = [
  'typescript',
  'go',
  'rust',
  'java',
  'vue',
  'json-yaml',
  'ast-grep',
  'oxlint',
] as const;
export type LspHookId = (typeof lspHookIds)[number];
export const lspHookIdSchema = z.enum(lspHookIds);

export const lspWorkspacePackageSchema = z.looseObject({
  packageName: z.string().min(1),
  binName: z.string().min(1),
  defaultEntryRelativePath: z.string().min(1).optional(),
});
export type LspWorkspacePackage = z.infer<typeof lspWorkspacePackageSchema>;

export const lspFallbackBinarySchema = z.looseObject({
  binary: z.string().min(1),
  args: z.array(z.string()),
  beforeManaged: z.boolean().optional(),
  applyDefaultSettings: z.boolean().optional(),
});
export type LspFallbackBinary = z.infer<typeof lspFallbackBinarySchema>;

export const lspLaunchSpecSchema = z.looseObject({
  binary: z.string().min(1),
  args: z.array(z.string()),
  fallbackBinaries: z.array(lspFallbackBinarySchema).optional(),
  rootMarkers: z.array(z.string()),
  excludeMarkers: z.array(z.string()).optional(),
  workspacePackage: lspWorkspacePackageSchema.optional(),
  probeStrategy: lspProbeStrategySchema.optional(),
  initializeTimeoutMs: z.number().int().positive().optional(),
  initializationOptions: z.record(z.string(), z.unknown()).optional(),
  defaultSettings: z.record(z.string(), z.unknown()).optional(),
  hookId: lspHookIdSchema.optional(),
  hostExtensions: z.record(z.string(), z.array(z.string())).optional(),
  extensions: z.array(z.string()).optional(),
  filenames: z.array(z.string()).optional(),
  requireRootMarker: z.boolean().optional(),
  languageIdByExtension: z.record(z.string(), z.string()).optional(),
  env: z.record(z.string(), z.string()).optional(),
});
export type LspLaunchSpec = z.infer<typeof lspLaunchSpecSchema>;

export const editorExtensionManifestSchema = z.looseObject({
  id: z.string().regex(/^[a-z0-9][a-z0-9._-]{1,79}$/u),
  kind: editorExtensionKindSchema,
  nameKey: z.string().min(1),
  descriptionKey: z.string().min(1),
  languages: z.array(z.string()),
  defaultEnabled: z.boolean(),
  installable: z.boolean(),
  lspServerId: z.string().min(1).optional(),
  sourcePluginId: z.string().min(1).optional(),
  custom: z.boolean().optional(),
  packageSpec: editorExtensionPackageSpecSchema.optional(),
  launchSpec: lspLaunchSpecSchema.optional(),
  recommendWhen: editorExtensionRecommendWhenSchema.optional(),
  installHints: editorExtensionInstallHintsSchema.optional(),
  settingsSchema: z.array(editorExtensionSettingFieldSchema).optional(),
});
export type EditorExtensionManifest = z.infer<typeof editorExtensionManifestSchema>;

export const editorExtensionRuntimeItemSchema = z.looseObject({
  manifest: editorExtensionManifestSchema,
  globalEnabled: z.boolean(),
  projectOverride: z.boolean().nullable(),
  effectiveEnabled: z.boolean(),
  recommended: z.boolean(),
  installState: editorExtensionInstallStateSchema,
  resolvedVersion: z.string().optional(),
  resolvedSource: editorExtensionResolvedSourceSchema.optional(),
  runtimeState: editorExtensionRuntimeStateSchema.optional(),
  lastError: z.string().optional(),
  effectiveSettings: z.record(z.string(), z.unknown()),
});
export type EditorExtensionRuntimeItem = z.infer<typeof editorExtensionRuntimeItemSchema>;

export const editorExtensionsSnapshotSchema = z.looseObject({
  projectId: z.string().nullable(),
  items: z.array(editorExtensionRuntimeItemSchema),
  fileAssociations: z.record(z.string(), z.string()).optional(),
  updatedAt: z.string(),
});
export type EditorExtensionsSnapshot = z.infer<typeof editorExtensionsSnapshotSchema>;

export const editorExtensionsUpdatedEventSchema = z.looseObject({
  projectId: z.string().nullable(),
  extensionId: z.string().optional(),
  reason: z.enum([
    'toggle',
    'settings',
    'install',
    'uninstall',
    'restart',
    'runtime-state',
    'custom-lsp',
    'file-associations',
  ]),
  updatedAt: z.string(),
});
export type EditorExtensionsUpdatedEvent = z.infer<typeof editorExtensionsUpdatedEventSchema>;

export const setEditorExtensionEnabledRequestSchema = z.object({
  extensionId: z.string().trim().min(1).max(80),
  enabled: z.boolean().nullable(),
  scope: editorExtensionScopeSchema,
  projectId: z.string().trim().min(1).max(160).nullable().optional(),
});
export type SetEditorExtensionEnabledRequest = z.infer<
  typeof setEditorExtensionEnabledRequestSchema
>;

export const updateEditorExtensionSettingsRequestSchema = z.object({
  extensionId: z.string().trim().min(1).max(80),
  patch: z.record(z.string(), z.unknown()),
  scope: editorExtensionScopeSchema,
  projectId: z.string().trim().min(1).max(160).nullable().optional(),
});
export type UpdateEditorExtensionSettingsRequest = z.infer<
  typeof updateEditorExtensionSettingsRequestSchema
>;

export const setFileAssociationRequestSchema = z.object({
  pattern: z.string().trim().min(1).max(64),
  languageId: z.string().trim().min(1).max(64).nullable(),
  scope: editorExtensionScopeSchema,
  projectId: z.string().trim().min(1).max(160).nullable().optional(),
});
export type SetFileAssociationRequest = z.infer<typeof setFileAssociationRequestSchema>;

export const editorExtensionActionRequestSchema = z.object({
  extensionId: z.string().trim().min(1).max(80),
  projectId: z.string().trim().min(1).max(160).nullable().optional(),
});
export type EditorExtensionActionRequest = z.infer<typeof editorExtensionActionRequestSchema>;

export const editorExtensionScopeEntrySchema = z.looseObject({
  enabled: z.boolean().optional(),
  settings: z.record(z.string(), z.unknown()).optional(),
});
export type EditorExtensionScopeEntry = z.infer<typeof editorExtensionScopeEntrySchema>;

export const editorExtensionGlobalSettingsFileSchema = z.looseObject({
  version: z.literal(1).default(1),
  extensions: z.record(z.string(), editorExtensionScopeEntrySchema).default({}),
  defaultFormatters: z.record(z.string(), z.string()).default({}),
  fileAssociations: z.record(z.string(), z.string()).default({}),
});
export type EditorExtensionGlobalSettingsFile = z.infer<
  typeof editorExtensionGlobalSettingsFileSchema
>;

export const editorExtensionProjectOverridesFileSchema = z.looseObject({
  version: z.literal(1).default(1),
  projectId: z.string(),
  extensions: z.record(z.string(), editorExtensionScopeEntrySchema).default({}),
  defaultFormatters: z.record(z.string(), z.string()).default({}),
  fileAssociations: z.record(z.string(), z.string()).default({}),
});
export type EditorExtensionProjectOverridesFile = z.infer<
  typeof editorExtensionProjectOverridesFileSchema
>;
