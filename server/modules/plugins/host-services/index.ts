/**
 * @file 导出宿主服务容器纯 Port 类型、容器工厂及插件宿主能力适配器。
 * @implementation 作为 server/modules/plugins/host-services 子目录公共入口，采用显式命名导出（零 export *）并保持零跨模块循环依赖。
 * @updated 2026-12-26T07:25:00-06:00
 */
export type {
  HostServiceContainer,
  PluginDataDirEntry,
  PluginDataInfo,
  PluginFsDirEntry,
  PluginFsListFilesOptions,
  PluginFsListFilesResult,
  PluginFsSearchMatch,
  PluginFsSearchOptions,
  PluginFsSearchResult,
  PluginFsStatResult,
  PluginFsWatchEvent,
  PluginFsWatchHandle,
  PluginGitCommitDiffFile,
  PluginGitCommitDiffOptions,
  PluginGitCommitDiffResult,
  PluginGitLogEntry,
  PluginGitLogOptions,
  PluginGitStatusResult,
  PluginHostCredentialsPort,
  PluginHostFsPort,
  PluginHostGitPort,
  PluginHostPluginDataPort,
  PluginHostServiceBindings,
  PluginHostTerminalPort,
  PluginHostWorkspacePort,
  PluginResourceScope,
  PluginTerminalCreateOptions,
  PluginTerminalCreateResult,
  PluginTerminalExitEvent,
  PluginWorkspaceEvent,
  PluginWorkspaceProjectInfo,
  ScopedPluginCredentialsFacade,
  ScopedPluginDataFacade,
  ScopedPluginFsFacade,
  ScopedPluginGitFacade,
  ScopedPluginHostServices,
  ScopedPluginTerminalFacade,
  ScopedPluginWorkspaceFacade,
} from './types.js';
export { createHostServiceContainer, type CreateHostServiceContainerOptions } from './container.js';
export {
  createPluginHostCredentialsAdapter,
  PLUGIN_MASTER_KEY_ENV,
} from './credentials-adapter.js';
export { createPluginHostFsAdapter } from './fs-adapter.js';
export {
  buildFileManagerRevealCommand,
  MAX_PLUGIN_FS_READ_BYTES,
  MAX_PLUGIN_FS_RM_DEPTH,
  MAX_PLUGIN_FS_RM_ENTRIES,
  MAX_PLUGIN_WATCHERS_PER_PLUGIN,
  type FileManagerRevealCommand,
} from './fs-helpers.js';
export { createPluginHostPluginDataAdapter } from './plugin-data-adapter.js';
export {
  assertNonRootPath,
  resolveProjectRoot,
  type PluginHostFsAuditEntry,
  type PluginHostProjectLookup,
} from './shared.js';
export { createPluginHostWorkspaceAdapter } from './workspace-adapter.js';
