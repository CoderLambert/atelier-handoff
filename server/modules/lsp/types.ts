/**
 * @file 定义 LSP 服务端适配器、启动规格与 LspManager 领域核心类型。
 * @implementation 聚合服务端与客户端接口，提供运行工具可选工作树校验和按需诊断版本核对选项。
 * @updated 2027-01-01T02:40:18+08:00
 */
import type { MessageConnection } from 'vscode-jsonrpc';
import type {
  LspCodeAction,
  LspColorInformation,
  LspCompletionItem,
  LspCompletionList,
  LspCompletionTriggerKind,
  LspDiagnostic,
  LspDiagnosticsEvent,
  LspDiagnosticsListResponse,
  LspDocumentHighlight,
  LspDocumentSymbol,
  LspExecuteCommandResponse,
  LspHoverResult,
  LspLocation,
  LspOxlintClearResponse,
  LspOxlintScanResponse,
  LspPrepareRenameResponse,
  LspProgressEvent,
  LspRange,
  LspServerStatus,
  LspSeverity,
  LspSignatureHelp,
  LspStatusSummary,
  LspTextEdit,
  LspWorkspaceEdit,
} from '#shared/lsp/index.js';
import type {
  LspBackendClient,
  LspClientCapability,
  LspLogEntry,
  LspNavigationCapability,
} from './types-client.js';

export type { LspBackendClient, LspClientCapability, LspLogEntry, LspNavigationCapability };

export interface LspSessionBridgeContext {
  readonly connection: MessageConnection;
  readonly serverId: string;
  readonly root: string;
  readonly projectRoot: string;
  readonly projectId: string;
}

export interface LspServerSpawnSpec {
  readonly serverId: string;
  readonly backend: 'stdio' | 'ts-native';
  readonly languageIds: readonly string[];
  readonly root: string;
  readonly command?: string;
  readonly args?: readonly string[];
  readonly env?: Readonly<Record<string, string>>;
  readonly resolveLanguageId?: (relativePath: string) => string | null;
  readonly allowExternalLocations?: boolean;
  readonly initializeTimeoutMs?: number;
  readonly initializationOptions?: Readonly<Record<string, unknown>> | readonly unknown[];
  readonly defaultSettings?: Readonly<Record<string, Readonly<Record<string, unknown>>>>;
  readonly attachSessionBridge?: (context: LspSessionBridgeContext) => (() => void) | void;
}

export interface LspServerAdapter {
  readonly id: string;
  readonly languageIds: readonly string[];
  readonly extensions: readonly string[];
  readonly filenames?: readonly string[];
  readonly priority?: number;
  resolveRoot(absoluteFilePath: string, projectRoot: string): Promise<string | null>;
  resolveSpawn(
    root: string,
    projectRoot: string,
    absoluteFilePath?: string,
    projectId?: string,
  ): Promise<LspServerSpawnSpec | null>;
  resolveSettings?(
    root: string,
    projectRoot: string,
    projectId?: string,
  ): Promise<Readonly<Record<string, Readonly<Record<string, unknown>>>> | null>;
}

export interface LspServerStateChangeEvent {
  readonly projectId: string;
  readonly serverId: string;
  readonly state: LspServerStatus['state'];
}

export interface LspExternalLocationResolution {
  readonly path: string;
  readonly displayPath: string;
}

export interface LspExternalReadResult {
  readonly path: string;
  readonly text: string;
  readonly mtimeMs: 0;
  readonly readOnly: true;
}

export interface LspManagerOptions {
  readonly resolveProjectRoot: (projectId: string) => string | null;
  readonly dataDir?: string;
  readonly emitDiagnostics?: (event: LspDiagnosticsEvent) => void;
  readonly emitProgress?: (event: LspProgressEvent) => void;
  readonly slowQueryProgressDelayMs?: number;
  readonly onServerStateChange?: (event: LspServerStateChangeEvent) => void;
  readonly isServerEnabled?: (projectId: string, serverId: string) => boolean;
  readonly getServerSettings?: (
    projectId: string,
    serverId: string,
  ) => Readonly<Record<string, unknown>> | undefined;
  readonly getHostExtensions?: (projectId: string, serverId: string) => readonly string[];
  readonly adapters?: readonly LspServerAdapter[];
  readonly idleTimeoutMs?: number;
  readonly brokenCooldownMs?: number;
  readonly completionSoftTimeoutMs?: number;
  readonly completionHardTimeoutMs?: number;
  readonly createStdioClient?: (options: {
    spec: LspServerSpawnSpec;
    projectId: string;
    projectRoot: string;
    onDiagnostics: (event: LspDiagnosticsEvent) => void;
    onProgress?: (event: LspProgressEvent) => void;
    onBroken: (reason: string) => void;
    resolveExternalLocation?: (uri: string) => Promise<LspExternalLocationResolution | null>;
  }) => Promise<LspBackendClient>;
}

export interface LspManager {
  verifyWorktree?(projectId: string, workingDirectory: string): void;
  getStatus(projectId: string): LspStatusSummary;
  getDiagnostics(
    projectId: string,
    options?: {
      readonly path?: string;
      readonly includeFreshness?: boolean;
      readonly expectedContentVersion?: string;
      readonly severity?: LspSeverity | 'all';
      readonly limit?: number;
      readonly waitMs?: number;
      readonly signal?: AbortSignal;
    },
  ): Promise<LspDiagnosticsListResponse>;
  scanOxlintWorkspace(
    projectId: string,
    options?: { readonly signal?: AbortSignal },
  ): Promise<LspOxlintScanResponse>;
  clearOxlintWorkspace(projectId: string): LspOxlintClearResponse;
  checkVirtualDocumentDiagnostics?(
    projectId: string,
    options: {
      readonly filePath: string;
      readonly virtualPath: string;
      readonly content: string;
      readonly waitMs?: number;
      readonly signal?: AbortSignal;
    },
  ): Promise<readonly LspDiagnostic[]>;
  getDefinition(
    projectId: string,
    relativePath: string,
    line: number,
    column: number,
    signal?: AbortSignal,
  ): Promise<readonly LspLocation[]>;
  getTypeDefinition?(
    projectId: string,
    relativePath: string,
    line: number,
    column: number,
    signal?: AbortSignal,
  ): Promise<readonly LspLocation[]>;
  getImplementation?(
    projectId: string,
    relativePath: string,
    line: number,
    column: number,
    signal?: AbortSignal,
  ): Promise<readonly LspLocation[]>;
  getDocumentHighlights?(
    projectId: string,
    relativePath: string,
    line: number,
    column: number,
    signal?: AbortSignal,
  ): Promise<readonly LspDocumentHighlight[]>;
  getReferences(
    projectId: string,
    relativePath: string,
    line: number,
    column: number,
    includeDeclaration?: boolean,
    signal?: AbortSignal,
  ): Promise<readonly LspLocation[]>;
  getHover(
    projectId: string,
    relativePath: string,
    line: number,
    column: number,
    signal?: AbortSignal,
  ): Promise<LspHoverResult | null>;
  getDocumentSymbols(
    projectId: string,
    relativePath: string,
    signal?: AbortSignal,
  ): Promise<readonly LspDocumentSymbol[]>;
  getDocumentColors(
    projectId: string,
    relativePath: string,
    signal?: AbortSignal,
  ): Promise<readonly LspColorInformation[]>;
  getCompletion(
    projectId: string,
    relativePath: string,
    line: number,
    column: number,
    options?: {
      readonly triggerKind?: LspCompletionTriggerKind;
      readonly triggerCharacter?: string;
      readonly serverId?: string;
      readonly excludeServerIds?: readonly string[];
      readonly signal?: AbortSignal;
    },
  ): Promise<LspCompletionList>;
  resolveCompletionItem(
    projectId: string,
    relativePath: string,
    item: LspCompletionItem,
    signal?: AbortSignal,
  ): Promise<LspCompletionItem>;
  getSignatureHelp(
    projectId: string,
    relativePath: string,
    line: number,
    column: number,
    options?: {
      readonly triggerCharacter?: string;
      readonly isRetrigger?: boolean;
      readonly signal?: AbortSignal;
    },
  ): Promise<LspSignatureHelp | null>;
  getCodeActions(
    projectId: string,
    relativePath: string,
    range: LspRange,
    options?: { readonly only?: readonly string[]; readonly signal?: AbortSignal },
  ): Promise<readonly LspCodeAction[]>;
  executeCommand(
    projectId: string,
    relativePath: string,
    command: string,
    args?: readonly unknown[],
    options?: { readonly serverId?: string; readonly signal?: AbortSignal },
  ): Promise<LspExecuteCommandResponse>;
  prepareRename(
    projectId: string,
    relativePath: string,
    line: number,
    column: number,
    signal?: AbortSignal,
  ): Promise<LspPrepareRenameResponse | null>;
  renameSymbol(
    projectId: string,
    relativePath: string,
    line: number,
    column: number,
    newName: string,
    signal?: AbortSignal,
  ): Promise<LspWorkspaceEdit | null>;
  syncDocument(
    projectId: string,
    relativePath: string,
    content: string,
    version?: number,
  ): Promise<void>;
  notifySaved(projectId: string, relativePath: string, content?: string): Promise<void>;
  closeDocument(projectId: string, relativePath: string): Promise<void>;
  restartServer(projectId: string, serverId: string): Promise<void>;
  disposeServer?(projectId: string | null, serverId: string): Promise<void>;
  setCustomAdapters?(
    adapters: readonly LspServerAdapter[],
    changedOrRemovedIds?: readonly string[],
  ): Promise<void>;
  formatDocument?(
    projectId: string,
    relativePath: string,
    options?: { readonly tabSize?: number; readonly insertSpaces?: boolean },
    signal?: AbortSignal,
  ): Promise<readonly LspTextEdit[] | null>;
  getLogs?(projectId: string, serverId?: string): readonly LspLogEntry[];
  syncServerEnabled(projectId: string | null, serverId: string, enabled: boolean): Promise<void>;
  syncServerSettings?(projectId: string | null, serverId: string): Promise<void>;
  registerExternalReadRoots(projectId: string, roots: readonly string[]): void;
  readExternalFile(projectId: string, virtualPath: string): Promise<LspExternalReadResult>;
  disposeProject(projectId: string): Promise<void>;
  disposeAll(): Promise<void>;
}
