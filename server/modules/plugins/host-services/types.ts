/**
 * @file 定义 Tier 2 受信宿主插件能力服务容器（HostServiceContainer）的零跨模块导入纯 Port 契约。
 * @implementation 仅引用共享类型，严禁导入 git/runs/terminal 等其他服务端领域模块以彻底杜绝模块环依赖；所有跨领域实现由 server/runtime/plugin-host-services.ts 组合根装配注入。
 * @updated 2027-01-02T01:00:00+08:00
 */
import type { AtelierHostWorkbenchApi } from '#shared/plugins/host-sdk/workbench.js';
import type { SubagentOperationInput } from '#shared/subagents/operations.js';

interface PluginOperationScope {
  readonly pluginId: string;
  readonly projectId: string;
  readonly packageDigest: string;
  readonly request: SubagentOperationInput;
}

/** Trusted host only. Never derive this identity, activation or consent from plugin messages. */
interface PluginUserAction {
  readonly source: 'foreground-user';
  readonly pluginId: string;
  readonly projectId: string;
  readonly packageDigest: string;
  readonly operationId: SubagentOperationInput['operationId'];
  readonly objectVersion: string;
  /** Abort on focus/project change, close, edit, cancellation or authorization revocation. */
  readonly signal: AbortSignal;
  isCurrent(): boolean;
}

interface PluginHostSubagentPort {
  /** Independent, explicit plugin + digest + project + operation grant, not just file access. */
  isAllowed(scope: PluginOperationScope): boolean;
  /** Atomically consume a fresh, direct user action bound to this exact target and input. */
  consumeUserAction(scope: PluginOperationScope): PluginUserAction | null;
  /** Display the immutable request, plugin, project and model cost in trusted UI each time. */
  confirm(scope: PluginOperationScope, signal: AbortSignal): Promise<boolean>;
  /** Host resolves the approved config and calls invokeSubagentOperation(config, scope.request, signal). */
  invoke(scope: PluginOperationScope, signal: AbortSignal): Promise<unknown>;
}

export interface PluginFsStatResult {
  readonly isFile: boolean;
  readonly isDirectory: boolean;
  readonly size: number;
  readonly mtimeMs: number;
}

export interface PluginFsDirEntry {
  readonly name: string;
  readonly isFile: boolean;
  readonly isDirectory: boolean;
}

export interface PluginFsWatchEvent {
  readonly eventType: 'rename' | 'change';
  readonly path: string;
}

export interface PluginFsWatchHandle {
  close(): void;
}

export interface PluginFsSearchOptions {
  readonly query: string;
  readonly caseSensitive?: boolean;
  readonly regex?: boolean;
  readonly wholeWord?: boolean;
  readonly include?: string;
  readonly exclude?: string;
  readonly maxMatches?: number;
}

export interface PluginFsSearchMatch {
  readonly path: string;
  readonly line: number;
  readonly column: number;
  readonly matchText: string;
  readonly matchLength: number;
  readonly preview: string;
}

export interface PluginFsSearchResult {
  readonly query: string;
  readonly matches: readonly PluginFsSearchMatch[];
  readonly scannedFiles: number;
  readonly truncated: boolean;
  readonly truncatedReason: string | null;
  readonly engine: 'ripgrep';
}

export interface PluginFsListFilesOptions {
  readonly maxFiles?: number;
}

export interface PluginFsListFilesResult {
  readonly files: readonly string[];
  readonly truncated: boolean;
  readonly engine: 'ripgrep' | 'git' | 'walk';
}

export interface PluginResourceScope {
  readonly projectId?: string;
  readonly shouldAffectProject?: (projectId: string) => boolean;
}

export interface PluginHostFsPort {
  readFile(projectId: string, relativePath: string): Promise<string>;
  readdir(projectId: string, relativePath?: string): Promise<PluginFsDirEntry[]>;
  stat(projectId: string, relativePath: string): Promise<PluginFsStatResult>;
  search?(projectId: string, options: PluginFsSearchOptions): Promise<PluginFsSearchResult | null>;
  listAllFiles?(
    projectId: string,
    options?: PluginFsListFilesOptions,
  ): Promise<PluginFsListFilesResult>;
  reveal?(projectId: string, relativePath?: string): Promise<void>;
  watch(
    pluginId: string,
    projectId: string,
    relativePath: string,
    onEvent: (event: PluginFsWatchEvent) => void,
  ): Promise<PluginFsWatchHandle>;
  writeFile(
    pluginId: string,
    projectId: string,
    relativePath: string,
    content: string,
    encoding?: 'utf8' | 'base64',
    createOnly?: boolean,
  ): Promise<{ bytesWritten: number }>;
  mkdir(pluginId: string, projectId: string, relativePath: string): Promise<void>;
  rename(pluginId: string, projectId: string, fromPath: string, toPath: string): Promise<void>;
  copy?(
    pluginId: string,
    projectId: string,
    fromPath: string,
    toPath: string,
  ): Promise<{ readonly kind: 'file' | 'directory'; readonly copiedCount: number }>;
  unlink(pluginId: string, projectId: string, relativePath: string): Promise<void>;
  rm(
    pluginId: string,
    projectId: string,
    relativePath: string,
    options?: { readonly recursive?: boolean },
  ): Promise<void>;
  closeWatchersForPlugin(pluginId: string, scope?: PluginResourceScope): void;
  closeAllWatchers(): void;
}

export interface PluginGitStatusResult {
  readonly isRepository?: boolean;
  readonly branch: string;
  readonly files: readonly {
    readonly path: string;
    readonly indexStatus: string;
    readonly workingTreeStatus: string;
  }[];
}

export interface PluginGitLogEntry {
  readonly oid: string;
  readonly summary: string;
  readonly author: string;
  readonly authoredAt: string;
}

export interface PluginGitLogOptions {
  readonly path?: string;
  readonly skip?: number;
}

export interface PluginGitCommitDiffOptions {
  readonly path?: string;
  readonly compareWithWorkingTree?: boolean;
}

export interface PluginGitCommitDiffFile {
  readonly status: string;
  readonly path: string;
}

export interface PluginGitCommitDiffResult {
  readonly oid: string;
  readonly diff: string;
  readonly binary: boolean;
  readonly files: readonly PluginGitCommitDiffFile[];
}

export interface PluginHostGitPort {
  status(projectId: string): Promise<PluginGitStatusResult>;
  diff(projectId: string, relativePath?: string): Promise<string>;
  log(
    projectId: string,
    limit?: number,
    options?: PluginGitLogOptions,
  ): Promise<PluginGitLogEntry[]>;
  commitDiff?(
    projectId: string,
    oid: string,
    options?: PluginGitCommitDiffOptions,
  ): Promise<PluginGitCommitDiffResult>;
  stage(pluginId: string, projectId: string, paths: readonly string[]): Promise<void>;
  commit(pluginId: string, projectId: string, message: string): Promise<{ oid: string }>;
  activeWriteCount(pluginId: string, scope?: PluginResourceScope): number;
}

export interface PluginHostCredentialsPort {
  get(pluginId: string, key: string): Promise<string | null>;
  set(pluginId: string, key: string, value: string): Promise<void>;
  delete(pluginId: string, key: string): Promise<boolean>;
  listKeys(pluginId: string): Promise<string[]>;
  clearPlugin(pluginId: string): Promise<void>;
}

export interface PluginWorkspaceProjectInfo {
  readonly id: string;
  readonly name: string;
}

export interface PluginWorkspaceEvent {
  readonly type: string;
  readonly projectId: string;
  readonly payload?: Readonly<Record<string, unknown>>;
}

export interface PluginHostWorkspacePort {
  getActiveProject(projectId: string): Promise<PluginWorkspaceProjectInfo | null>;
  onEvent(
    pluginId: string,
    projectId: string,
    listener: (event: PluginWorkspaceEvent) => void,
  ): () => void;
  clearListenersForPlugin(pluginId: string, scope?: PluginResourceScope): void;
  clearAllListeners(): void;
}

export interface PluginTerminalExitEvent {
  readonly exitCode: number;
  readonly signal: number | null;
}

export interface PluginTerminalCreateOptions {
  readonly cwd?: string;
  readonly cols?: number;
  readonly rows?: number;
  readonly onData?: (chunk: string) => void;
  readonly onExit?: (exit: PluginTerminalExitEvent) => void;
}

export interface PluginTerminalCreateResult {
  readonly terminalId: string;
  readonly pid: number;
  readonly cols: number;
  readonly rows: number;
}

export interface PluginHostTerminalPort {
  create(
    pluginId: string,
    projectId: string,
    options?: PluginTerminalCreateOptions,
  ): Promise<PluginTerminalCreateResult>;
  write(pluginId: string, projectId: string, terminalId: string, data: string): void;
  resize(pluginId: string, projectId: string, terminalId: string, cols: number, rows: number): void;
  pause(pluginId: string, projectId: string, terminalId: string): void;
  resume(pluginId: string, projectId: string, terminalId: string): void;
  close(pluginId: string, projectId: string, terminalId: string): Promise<{ closed: boolean }>;
  activeCountForPlugin(pluginId: string, scope?: PluginResourceScope): number;
  hasActiveProcesses(): boolean;
  closeForPlugin(pluginId: string, scope?: PluginResourceScope): Promise<void>;
  closeAll(options?: { permanent?: boolean }): Promise<void>;
}

export interface PluginDataInfo {
  readonly dataDir: string;
  readonly globalDataDir: string;
  readonly quotaBytes: number;
  readonly usageBytes: number;
}

export interface PluginDataDirEntry {
  readonly name: string;
  readonly isFile: boolean;
  readonly isDirectory: boolean;
  readonly size: number;
}

export interface PluginHostPluginDataPort {
  getInfo(pluginId: string, projectId: string | null): Promise<PluginDataInfo>;
  readFile(pluginId: string, projectId: string | null, relativePath: string): Promise<string>;
  writeFileAtomic(
    pluginId: string,
    projectId: string | null,
    relativePath: string,
    content: string,
  ): Promise<{ bytesWritten: number }>;
  deleteFile(
    pluginId: string,
    projectId: string | null,
    relativePath: string,
  ): Promise<{ deleted: boolean }>;
  listFiles(
    pluginId: string,
    projectId: string | null,
    relativePath?: string,
  ): Promise<PluginDataDirEntry[]>;
  clearPlugin(pluginId: string): Promise<void>;
}

export interface ScopedPluginDataFacade {
  getInfo(): Promise<PluginDataInfo>;
  readFile(relativePath: string): Promise<string>;
  writeFileAtomic(relativePath: string, content: string): Promise<{ bytesWritten: number }>;
  deleteFile(relativePath: string): Promise<{ deleted: boolean }>;
  listFiles(relativePath?: string): Promise<PluginDataDirEntry[]>;
}

export interface PluginHostServiceBindings {
  readonly subagents?: PluginHostSubagentPort;
  readonly fs: PluginHostFsPort;
  readonly git: PluginHostGitPort;
  readonly credentials: PluginHostCredentialsPort;
  readonly workspace: PluginHostWorkspacePort;
  readonly terminal?: PluginHostTerminalPort;
  readonly pluginData?: PluginHostPluginDataPort;
}

export interface ScopedPluginFsFacade {
  readFile(relativePath: string): Promise<string>;
  readdir(relativePath?: string): Promise<PluginFsDirEntry[]>;
  stat(relativePath: string): Promise<PluginFsStatResult>;
  search?(options: PluginFsSearchOptions): Promise<PluginFsSearchResult | null>;
  listAllFiles?(options?: PluginFsListFilesOptions): Promise<PluginFsListFilesResult | null>;
  reveal?(relativePath?: string): Promise<void>;
  watch(
    relativePath: string,
    onEvent: (event: PluginFsWatchEvent) => void,
  ): Promise<PluginFsWatchHandle>;
  writeFile(
    relativePath: string,
    content: string,
    encoding?: 'utf8' | 'base64',
    createOnly?: boolean,
  ): Promise<{ bytesWritten: number }>;
  mkdir(relativePath: string): Promise<void>;
  rename(fromPath: string, toPath: string): Promise<void>;
  copy?(
    fromPath: string,
    toPath: string,
  ): Promise<{ readonly kind: 'file' | 'directory'; readonly copiedCount: number }>;
  unlink(relativePath: string): Promise<void>;
  rm(relativePath: string, options?: { readonly recursive?: boolean }): Promise<void>;
}

export interface ScopedPluginGitFacade {
  status(): Promise<PluginGitStatusResult>;
  diff(relativePath?: string): Promise<string>;
  log(limit?: number, options?: PluginGitLogOptions): Promise<PluginGitLogEntry[]>;
  commitDiff?(
    oid: string,
    options?: PluginGitCommitDiffOptions,
  ): Promise<PluginGitCommitDiffResult>;
  stage(paths: readonly string[]): Promise<void>;
  commit(message: string): Promise<{ oid: string }>;
}

export interface ScopedPluginCredentialsFacade {
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<void>;
  delete(key: string): Promise<boolean>;
  listKeys(): Promise<string[]>;
}

export interface ScopedPluginWorkspaceFacade {
  getActiveProject(): Promise<PluginWorkspaceProjectInfo | null>;
  onEvent(listener: (event: PluginWorkspaceEvent) => void): () => void;
}

export interface ScopedPluginTerminalFacade {
  create(options?: PluginTerminalCreateOptions): Promise<PluginTerminalCreateResult>;
  write(terminalId: string, data: string): void;
  resize(terminalId: string, cols: number, rows: number): void;
  pause(terminalId: string): void;
  resume(terminalId: string): void;
  close(terminalId: string): Promise<{ closed: boolean }>;
}

export interface ScopedPluginHostServices {
  readonly subagents?: AtelierHostWorkbenchApi['subagents'];
  readonly pluginId: string;
  readonly projectId: string;
  readonly fs: ScopedPluginFsFacade;
  readonly git: ScopedPluginGitFacade;
  readonly credentials: ScopedPluginCredentialsFacade;
  readonly workspace: ScopedPluginWorkspaceFacade;
  readonly terminal: ScopedPluginTerminalFacade;
  readonly pluginData: ScopedPluginDataFacade;
}

export interface HostServiceContainer {
  forPlugin(pluginId: string, projectId: string): ScopedPluginHostServices;
  hasActivePluginTerminals(pluginId: string, projectId?: string): boolean;
  closePluginTerminalDirect(pluginId: string, projectId: string, terminalId: string): Promise<void>;
  disposePluginResources(pluginId: string, projectId?: string): void;
  clearPluginCredentials(pluginId: string): Promise<void>;
  clearPluginData(pluginId: string): Promise<void>;
  disposeAll(): void;
}
