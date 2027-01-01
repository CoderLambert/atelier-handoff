/**
 * @file 导出服务端工作台插件领域模块公共入口。
 * @implementation 聚合生命周期、存储、插件安装、工具名称冲突分析与服务端插件注册工厂。
 * @updated 2027-01-01T16:51:18+08:00
 */
export type {
  InstalledExternalPluginRecord,
  PluginDisableCheckResult,
  PluginLifecycleHooks,
  PluginLifecycleService,
  PluginPreferenceUpdateResult,
  PluginsRepositoryPort,
  PluginStorageRow,
  PluginStorageService,
} from './types.js';
export {
  createPluginLifecycleService,
  type CreatePluginLifecycleOptions,
} from './lifecycle-service.js';
export { createPluginStorageService, type CreatePluginStorageOptions } from './storage-service.js';
export {
  createExternalPluginInstallerService,
  type CreateExternalPluginInstallerOptions,
  type ExternalPluginInstallerService,
} from './external/installer-service.js';
export {
  bindServerPlugins,
  defineServerPlugin,
  type ServerPluginDefinition,
} from './server-plugin.js';
export {
  createExternalPluginWorkerHost,
  type CreateExternalPluginWorkerHostOptions,
  type ExternalPluginWorkerHost,
  type PluginWorkerStreamHandle,
  type PluginWorkerStreamHandlers,
} from './external/worker-host.js';
export {
  createPluginWsTicketManager,
  type ConsumedPluginWsTicket,
  type PluginWsTicketManager,
} from './external/ws-tickets.js';
export {
  type ExternalPluginMcpApprovalRequest,
  type ExternalPluginMcpHost,
  type ExternalPluginMcpSource,
} from './external/mcp-governance.js';
export { analyzePluginToolConflicts } from './external/tool-conflicts/analyze.js';
export {
  registerExternalPluginStorageTools,
  type ExternalStorageToolRegistrar,
  type ExternalStorageToolRegistrationHost,
} from './external/storage-mcp-tools.js';
export {
  registerExternalPluginWorkerTools,
  type ExternalWorkerToolRegistrar,
  type ExternalWorkerToolRegistrationHost,
} from './external/worker-mcp-tools.js';
export {
  createHostServiceContainer,
  type CreateHostServiceContainerOptions,
  type HostServiceContainer,
  type PluginFsDirEntry,
  type PluginFsListFilesOptions,
  type PluginFsListFilesResult,
  type PluginFsSearchMatch,
  type PluginFsSearchOptions,
  type PluginFsSearchResult,
  type PluginFsStatResult,
  type PluginFsWatchEvent,
  type PluginFsWatchHandle,
  type PluginGitLogEntry,
  type PluginGitStatusResult,
  type PluginHostCredentialsPort,
  type PluginHostFsPort,
  type PluginHostGitPort,
  type PluginHostServiceBindings,
  type PluginDataDirEntry,
  type PluginDataInfo,
  type PluginHostPluginDataPort,
  type PluginHostTerminalPort,
  type PluginHostWorkspacePort,
  type PluginResourceScope,
  type PluginTerminalCreateOptions,
  type PluginTerminalCreateResult,
  type PluginTerminalExitEvent,
  type PluginWorkspaceEvent,
  type PluginWorkspaceProjectInfo,
  type ScopedPluginCredentialsFacade,
  type ScopedPluginFsFacade,
  type ScopedPluginGitFacade,
  type ScopedPluginHostServices,
  type ScopedPluginDataFacade,
  type ScopedPluginTerminalFacade,
  type ScopedPluginWorkspaceFacade,
  assertNonRootPath,
  buildFileManagerRevealCommand,
  createPluginHostCredentialsAdapter,
  createPluginHostFsAdapter,
  createPluginHostPluginDataAdapter,
  createPluginHostWorkspaceAdapter,
  MAX_PLUGIN_FS_READ_BYTES,
  MAX_PLUGIN_FS_RM_DEPTH,
  MAX_PLUGIN_FS_RM_ENTRIES,
  MAX_PLUGIN_WATCHERS_PER_PLUGIN,
  PLUGIN_MASTER_KEY_ENV,
  resolveProjectRoot,
  type FileManagerRevealCommand,
  type PluginHostFsAuditEntry,
  type PluginHostProjectLookup,
} from './host-services/index.js';
export type { PluginTrustPolicyUpdateResult } from './types.js';
export {
  createPluginAgentHooksDispatcher,
  createPluginRunHooks,
  type PluginRunHooksBinding,
  PLUGIN_HOOK_POST_TOOL_TIMEOUT_MS,
  PLUGIN_HOOK_PRE_TOOL_TIMEOUT_MS,
  PLUGIN_HOOK_PROMPT_MAX_CHARS,
  PLUGIN_HOOK_PROMPT_TIMEOUT_MS,
  PLUGIN_HOOK_RUN_COMPLETED_TIMEOUT_MS,
  type CreatePluginAgentHooksOptions,
  type PluginAgentHookRunContext,
  type PluginAgentHooksDispatcher,
  type PluginBeforeToolCallDecision,
} from './external/agent-hooks.js';
export {
  DEFAULT_PLUGIN_DATA_QUOTA_BYTES,
  PLUGIN_DATA_ROOT_SEGMENT,
  ensurePluginDataScopeDir,
  normalizePluginDataProjectSegment,
  resolvePluginDataRoot,
  resolvePluginDataScopeDir,
  resolvePluginGlobalDataDir,
} from './external/plugin-data-paths.js';

export { assertEditorAsset } from './orca/editor-release.js';
export { createMarket, inspectOrcaUrl } from './orca/catalog.js';
