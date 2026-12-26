/**
 * @file 组合根薄装配层：聚合 Tier 2 受信宿主插件的能力服务适配器（fs / git / credentials / workspace / terminal / pluginData）。
 * @implementation 委托给 #server/modules/{plugins,git,terminal}/index.js 提供的领域适配器并保持对外导出签名 100% 兼容，严禁跨模块内部导入。
 * @updated 2026-12-26T07:25:00-06:00
 */
import {
  createPluginHostGitAdapter,
  type DevelopmentWorktrees,
} from '#server/modules/git/index.js';
import {
  buildFileManagerRevealCommand,
  createHostServiceContainer,
  createPluginHostCredentialsAdapter,
  createPluginHostFsAdapter,
  createPluginHostPluginDataAdapter,
  createPluginHostWorkspaceAdapter,
  MAX_PLUGIN_FS_READ_BYTES,
  MAX_PLUGIN_FS_RM_DEPTH,
  MAX_PLUGIN_FS_RM_ENTRIES,
  MAX_PLUGIN_WATCHERS_PER_PLUGIN,
  PLUGIN_MASTER_KEY_ENV,
  type FileManagerRevealCommand,
  type HostServiceContainer,
  type PluginHostFsAuditEntry,
  type PluginHostProjectLookup,
  type PluginLifecycleService,
} from '#server/modules/plugins/index.js';
import {
  createPluginHostTerminalAdapter,
  type TerminalProcessProvider,
} from '#server/modules/terminal/index.js';

export {
  buildFileManagerRevealCommand,
  createPluginHostCredentialsAdapter,
  createPluginHostFsAdapter,
  createPluginHostGitAdapter,
  createPluginHostWorkspaceAdapter,
  MAX_PLUGIN_FS_READ_BYTES,
  MAX_PLUGIN_FS_RM_DEPTH,
  MAX_PLUGIN_FS_RM_ENTRIES,
  MAX_PLUGIN_WATCHERS_PER_PLUGIN,
  PLUGIN_MASTER_KEY_ENV,
  type FileManagerRevealCommand,
  type PluginHostFsAuditEntry,
  type PluginHostProjectLookup,
};

export interface PluginHostServicesRuntime {
  readonly container: HostServiceContainer;
  readonly credentials: ReturnType<typeof createPluginHostCredentialsAdapter>;
  readonly workspace: ReturnType<typeof createPluginHostWorkspaceAdapter>;
  readonly terminal: ReturnType<typeof createPluginHostTerminalAdapter>;
  readonly pluginData: ReturnType<typeof createPluginHostPluginDataAdapter>;
  dispose(): void;
}

export function createPluginHostServicesRuntime(options: {
  dataDir: string;
  lifecycle: PluginLifecycleService;
  projects: PluginHostProjectLookup;
  worktrees: Pick<DevelopmentWorktrees, 'activeWriteSummary' | 'writeCheckout'> & {
    reserveTerminal?: (path: string) => { isActive(): boolean; release(): void };
  };
  terminalSupported?: boolean;
  terminalProcessProvider?: TerminalProcessProvider;
  masterKey?: Buffer;
  onFsAudit?: (entry: PluginHostFsAuditEntry) => void;
}): PluginHostServicesRuntime {
  const fs = createPluginHostFsAdapter({
    projects: options.projects,
    dataDir: options.dataDir,
    onAudit: options.onFsAudit,
  });
  const git = createPluginHostGitAdapter({
    projects: options.projects,
    worktrees: options.worktrees,
  });
  const credentials = createPluginHostCredentialsAdapter({
    dataDir: options.dataDir,
    masterKey: options.masterKey,
  });
  const workspace = createPluginHostWorkspaceAdapter({
    projects: options.projects,
  });
  const terminal = createPluginHostTerminalAdapter({
    projects: options.projects,
    worktrees: options.worktrees.reserveTerminal
      ? { reserveTerminal: options.worktrees.reserveTerminal }
      : undefined,
    supported: options.terminalSupported,
    processProvider: options.terminalProcessProvider,
  });
  const pluginData = createPluginHostPluginDataAdapter({
    dataDir: options.dataDir,
  });
  const container = createHostServiceContainer({
    lifecycle: options.lifecycle,
    bindings: { fs, git, credentials, workspace, terminal, pluginData },
  });

  return {
    container,
    credentials,
    workspace,
    terminal,
    pluginData,
    dispose() {
      container.disposeAll();
      credentials.dispose();
    },
  };
}
