/**
 * @file 组合根薄装配层：聚合 Tier 2 受信宿主插件的能力服务适配器（fs / git / credentials / workspace / terminal / pluginData）。
 * @implementation 将各域适配器委托给 server/runtime/plugin-host/* 子模块并保持对外导出签名 100% 兼容，所有跨模块引用严格通过 #server/modules/<mod>/index.js 入口。
 * @updated 2026-12-26T02:15:00-06:00
 */
import type { DevelopmentWorktrees } from '#server/modules/git/index.js';
import {
  createHostServiceContainer,
  type HostServiceContainer,
  type PluginLifecycleService,
} from '#server/modules/plugins/index.js';
import type { TerminalProcessProvider } from '#server/modules/terminal/index.js';
import { createPluginHostPluginDataAdapter } from './plugin-data-adapter.js';
import { createPluginHostTerminalAdapter } from './plugin-terminal-manager.js';
import {
  createPluginHostCredentialsAdapter,
  PLUGIN_MASTER_KEY_ENV,
} from './plugin-host/credentials-adapter.js';
import { createPluginHostFsAdapter } from './plugin-host/fs-adapter.js';
import {
  buildFileManagerRevealCommand,
  MAX_PLUGIN_FS_READ_BYTES,
  MAX_PLUGIN_FS_RM_DEPTH,
  MAX_PLUGIN_FS_RM_ENTRIES,
  MAX_PLUGIN_WATCHERS_PER_PLUGIN,
  type FileManagerRevealCommand,
} from './plugin-host/fs-helpers.js';
import { createPluginHostGitAdapter } from './plugin-host/git-adapter.js';
import type { PluginHostFsAuditEntry, PluginHostProjectLookup } from './plugin-host/shared.js';
import { createPluginHostWorkspaceAdapter } from './plugin-host/workspace-adapter.js';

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
