/**
 * @file 定义宿主工作台子域能力 API 契约（Terminal/Chat/Files/Git/Browser/Diagnostics/EditorExtensions/Shortcuts）。
 * @implementation 约束 sdk.workbench 的请求与返回结果；项目业务预览只复用受限操作契约，宿主无逐次授权时不挂载。
 * @updated 2027-01-02T01:00:00+08:00
 */
import type { GitPanelTab, WorkbenchPanelId } from '#shared/actions/types.js';
import type {
  CustomLspPreset,
  CustomLspServerConfig,
  CustomLspTestResult,
  EditorExtensionRuntimeItem,
  EditorExtensionScope,
  EditorExtensionsSnapshot,
  EditorExtensionsUpdatedEvent,
} from '#shared/editor-extensions/index.js';
import type {
  LspDiagnosticsEvent,
  LspDiagnosticsListResponse,
  LspDocumentSymbol,
  LspHoverResult,
  LspLocation,
  LspLogEntry,
  LspOxlintClearResponse,
  LspOxlintScanResponse,
  LspProgressEvent,
  LspSeverity,
  LspStatusSummary,
  ReadProjectFileResponse,
  SaveProjectFileResponse,
} from '#shared/lsp/index.js';
import type {
  SubagentOperationInput,
  SubagentOperationResult,
} from '#shared/subagents/operations.js';
import type { BuiltinPluginId, PluginAvailability } from '../types.js';

export type WorkbenchActionFailureReason =
  | 'module-disabled'
  | 'module-unavailable'
  | 'permission-denied'
  | 'no-active-session'
  | 'no-active-project'
  | 'invalid-target'
  | 'limit-reached'
  | 'busy'
  | 'conflict'
  | 'timeout'
  | 'aborted';

export type WorkbenchActionResult<TData = undefined> =
  | { readonly ok: true; readonly data: TData }
  | {
      readonly ok: false;
      readonly reason: WorkbenchActionFailureReason;
      readonly message?: string;
      readonly details?: Readonly<Record<string, unknown>>;
    };

export interface WorkbenchModuleStatus {
  readonly enabled: boolean;
  readonly availability: PluginAvailability;
}

export interface RunInWorkbenchTerminalRequest {
  readonly command: string;
  readonly title?: string;
  readonly cwdRelative?: string;
  readonly reuseByTitle?: boolean;
  readonly clearBeforeRun?: boolean;
  readonly focus?: boolean;
  readonly submit?: boolean;
}

export interface RunInWorkbenchTerminalResult {
  readonly terminalId: string;
  readonly reused: boolean;
}

export interface AtelierHostWorkbenchTerminalApi {
  isAvailable(): boolean;
  open(): Promise<WorkbenchActionResult>;
  runInTab(
    request: RunInWorkbenchTerminalRequest,
  ): Promise<WorkbenchActionResult<RunInWorkbenchTerminalResult>>;
}

export interface InsertToComposerFileQuote {
  readonly path: string;
  readonly startLine: number;
  readonly endLine: number;
  readonly text: string;
  readonly version?: 'worktree' | 'index' | 'head';
}

export interface InsertToComposerRequest {
  readonly text?: string;
  readonly quote?: InsertToComposerFileQuote;
  readonly contextPaths?: readonly string[];
  readonly mode?: 'append' | 'replace';
  readonly focus?: boolean;
  /** When true, opens/focuses the Agent Chat composer and submits immediately. */
  readonly submit?: boolean;
}

export interface AtelierHostWorkbenchChatApi {
  insertToComposer(request: InsertToComposerRequest): Promise<WorkbenchActionResult>;
}

export interface OpenFilePreviewRequest {
  readonly path: string;
  readonly line?: number;
  /** Best-effort 1-based column hint (reserved for future horizontal focus). */
  readonly column?: number;
}

export interface ReadWorkspaceFileRequest {
  readonly path: string;
  readonly projectId?: string | null;
}

export interface SaveWorkspaceFileRequest {
  readonly path: string;
  readonly content: string;
  readonly encoding?: 'base64';
  readonly expectedVersion?: string;
  readonly expectedMtimeMs?: number;
  readonly projectId?: string | null;
}

export interface AtelierHostWorkbenchFilesApi {
  openPreview(request: OpenFilePreviewRequest): Promise<WorkbenchActionResult>;
  readContent?(
    request: ReadWorkspaceFileRequest,
  ): Promise<WorkbenchActionResult<ReadProjectFileResponse>>;
  prefetchContent?(request: ReadWorkspaceFileRequest): void;
  saveContent(
    request: SaveWorkspaceFileRequest,
  ): Promise<WorkbenchActionResult<SaveProjectFileResponse>>;
  getRawUrl?(request: {
    readonly path: string;
    readonly projectId?: string | null;
    readonly cacheBust?: string | number;
  }): string | null;
}

export interface AtelierHostWorkbenchDiagnosticsApi {
  getStatus(options?: {
    readonly projectId?: string | null;
  }): Promise<WorkbenchActionResult<LspStatusSummary>>;
  scanOxlintWorkspace?(options?: {
    readonly projectId?: string | null;
  }): Promise<WorkbenchActionResult<LspOxlintScanResponse>>;
  clearOxlintWorkspace?(options?: {
    readonly projectId?: string | null;
  }): Promise<WorkbenchActionResult<LspOxlintClearResponse>>;
  list(options?: {
    readonly projectId?: string | null;
    readonly path?: string;
    readonly severity?: LspSeverity | 'all';
    readonly limit?: number;
    readonly waitMs?: number;
  }): Promise<WorkbenchActionResult<LspDiagnosticsListResponse>>;
  getDefinition(request: {
    readonly path: string;
    readonly line: number;
    readonly column: number;
    readonly projectId?: string | null;
  }): Promise<WorkbenchActionResult<readonly LspLocation[]>>;
  getReferences(request: {
    readonly path: string;
    readonly line: number;
    readonly column: number;
    readonly includeDeclaration?: boolean;
    readonly projectId?: string | null;
  }): Promise<WorkbenchActionResult<readonly LspLocation[]>>;
  getHover(request: {
    readonly path: string;
    readonly line: number;
    readonly column: number;
    readonly projectId?: string | null;
  }): Promise<WorkbenchActionResult<LspHoverResult | null>>;
  getDocumentSymbols?(request: {
    readonly path: string;
    readonly projectId?: string | null;
  }): Promise<WorkbenchActionResult<readonly LspDocumentSymbol[]>>;
  syncDocument(request: {
    readonly path: string;
    readonly content: string;
    readonly version?: number;
    readonly projectId?: string | null;
  }): Promise<WorkbenchActionResult>;
  closeDocument(request: {
    readonly path: string;
    readonly projectId?: string | null;
  }): Promise<WorkbenchActionResult>;
  onDidChange(
    listener: (event: LspDiagnosticsEvent) => void,
    options?: { readonly projectId?: string | null },
  ): () => void;
  onProgress?(
    listener: (event: LspProgressEvent) => void,
    options?: { readonly projectId?: string | null },
  ): () => void;
}

export interface OpenGitPanelRequest {
  readonly tab?: GitPanelTab;
}

export interface OpenGitDiffRequest {
  readonly path?: string;
  /** Optional full 40-character SHA-1 or 64-character SHA-256 commit OID for historical diff/file view. */
  readonly ref?: string;
}

export interface AtelierHostWorkbenchGitApi {
  isAvailable(): boolean;
  openPanel(request?: OpenGitPanelRequest): Promise<WorkbenchActionResult>;
  openDiff(request?: OpenGitDiffRequest): Promise<WorkbenchActionResult>;
}

export interface OpenBrowserUrlRequest {
  readonly url: string;
  readonly target?: 'internal' | 'external';
}

export interface AtelierHostWorkbenchBrowserApi {
  isAvailable(): boolean;
  openUrl(request: OpenBrowserUrlRequest): Promise<WorkbenchActionResult>;
}

export interface AtelierHostWorkbenchEditorExtensionsApi {
  list(options?: {
    readonly projectId?: string | null;
  }): Promise<WorkbenchActionResult<EditorExtensionsSnapshot>>;
  setEnabled(request: {
    readonly extensionId: string;
    readonly enabled: boolean | null;
    readonly scope: EditorExtensionScope;
    readonly projectId?: string | null;
  }): Promise<WorkbenchActionResult<EditorExtensionRuntimeItem>>;
  updateSettings(request: {
    readonly extensionId: string;
    readonly patch: Readonly<Record<string, unknown>>;
    readonly scope: EditorExtensionScope;
    readonly projectId?: string | null;
  }): Promise<WorkbenchActionResult<EditorExtensionRuntimeItem>>;
  install(request: {
    readonly extensionId: string;
    readonly projectId?: string | null;
  }): Promise<WorkbenchActionResult<EditorExtensionRuntimeItem>>;
  uninstall(request: {
    readonly extensionId: string;
    readonly projectId?: string | null;
  }): Promise<WorkbenchActionResult<EditorExtensionRuntimeItem>>;
  restart(request: {
    readonly extensionId: string;
    readonly projectId?: string | null;
  }): Promise<WorkbenchActionResult<EditorExtensionRuntimeItem>>;
  listCustomLsps?(): Promise<
    WorkbenchActionResult<{
      readonly servers: readonly CustomLspServerConfig[];
      readonly presets: readonly CustomLspPreset[];
    }>
  >;
  upsertCustomLsp?(
    server: CustomLspServerConfig,
  ): Promise<WorkbenchActionResult<CustomLspServerConfig>>;
  deleteCustomLsp?(request: {
    readonly id: string;
  }): Promise<WorkbenchActionResult<{ readonly id: string; readonly removed: boolean }>>;
  testCustomLsp?(request: {
    readonly server: CustomLspServerConfig;
    readonly projectId?: string | null;
  }): Promise<WorkbenchActionResult<CustomLspTestResult>>;
  getLspLogs?(request: {
    readonly serverId: string;
    readonly projectId?: string | null;
  }): Promise<WorkbenchActionResult<readonly LspLogEntry[]>>;
  setFileAssociation?(request: {
    readonly pattern: string;
    readonly languageId: string | null;
    readonly scope: EditorExtensionScope;
    readonly projectId?: string | null;
  }): Promise<WorkbenchActionResult<Readonly<Record<string, string>>>>;
  openSnippetStudio?(options?: { readonly packId?: string; readonly language?: string }): void;
  onDidChange(
    listener: (event: EditorExtensionsUpdatedEvent) => void,
    options?: { readonly projectId?: string | null },
  ): () => void;
}

export interface AtelierHostShortcutBinding {
  readonly code: string;
  readonly modifiers: readonly ('Mod' | 'Control' | 'Meta' | 'Alt' | 'Shift')[];
}

export interface AtelierHostShortcutPreferencesSnapshot {
  readonly enabled: boolean;
  readonly editorKeymapMode: 'default' | 'vim';
  readonly editorBindings: Readonly<Record<string, AtelierHostShortcutBinding | null>>;
}

export interface AtelierHostWorkbenchApi {
  /** Foreground-only preview. No project selector, model settings, consent flag or tool access. */
  readonly subagents?: Readonly<{
    invoke(
      request: SubagentOperationInput,
    ): Promise<WorkbenchActionResult<SubagentOperationResult>>;
  }>;
  getModuleStatus(moduleId: BuiltinPluginId): WorkbenchModuleStatus;
  openPanel(panelId: WorkbenchPanelId): Promise<WorkbenchActionResult>;
  readonly terminal: Readonly<AtelierHostWorkbenchTerminalApi>;
  readonly chat: Readonly<AtelierHostWorkbenchChatApi>;
  readonly files: Readonly<AtelierHostWorkbenchFilesApi>;
  readonly git: Readonly<AtelierHostWorkbenchGitApi>;
  readonly browser: Readonly<AtelierHostWorkbenchBrowserApi>;
  readonly diagnostics: Readonly<AtelierHostWorkbenchDiagnosticsApi>;
  readonly editorExtensions?: Readonly<AtelierHostWorkbenchEditorExtensionsApi>;
  getShortcutPreferences?(): AtelierHostShortcutPreferencesSnapshot;
  onDidChangeShortcutPreferences?(
    listener: (snapshot: AtelierHostShortcutPreferencesSnapshot) => void,
  ): () => void;
  setEditorKeymapMode?(mode: 'default' | 'vim'): Promise<WorkbenchActionResult>;
}
