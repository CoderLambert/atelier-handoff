/**
 * @file 定义 Tier 2 受信宿主扩展（Trusted Host Extension）版本化前端 SDK 与模块激活契约。
 * @implementation 约束插件 ESM 入口的 activate(sdk) 签名、冻结版 AtelierHostSDK 能力边界、Slot/Surface/Toast/共享 UI 原语契约以及宿主单实例 React 桥接全局键名，保持 shared 层零 React 依赖。
 * @updated 2026-12-26T12:30:00+08:00
 */
import type { GitPanelTab, WorkbenchPanelId } from '../actions/types.js';
import type {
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
} from '../editor-extensions/index.js';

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
};
export { CUSTOM_LSP_PRESETS } from '../editor-extensions/custom-lsp-presets.js';
import type {
  DynamicLspLanguageRule,
  LspDiagnostic,
  LspDiagnosticsEvent,
  LspProgressEvent,
  LspProgressItem,
  LspDiagnosticsListResponse,
  LspDocumentSymbol,
  LspHoverResult,
  LspLocation,
  LspLogEntry,
  LspLogsResponse,
  LspSeverity,
  LspStatusSummary,
  ReadProjectFileResponse,
  SaveProjectFileResponse,
} from '../lsp/index.js';

export type {
  DynamicLspLanguageRule,
  LspDiagnostic,
  LspProgressEvent,
  LspProgressItem,
  LspDiagnosticsEvent,
  LspDiagnosticsListResponse,
  LspDocumentSymbol,
  LspHoverResult,
  LspLocation,
  LspLogEntry,
  LspLogsResponse,
  LspSeverity,
  LspStatusSummary,
  SaveProjectFileResponse,
};
export {
  listAvailableLanguageIds,
  resolveExtensionLanguageId,
  resolveMonacoLanguageId,
} from '../lsp/languages.js';
import type { PluginStorageItem } from './external-manifest.js';
import type {
  BuiltinPluginId,
  PluginAvailability,
  PluginIconName,
  PluginSlotId,
  PluginSurfaceHostGroup,
} from './types.js';

export const ATELIER_HOST_SDK_VERSION = 1 as const;
export const ATELIER_PLUGIN_RUNTIME_GLOBAL = '__ATELIER_PLUGIN_RUNTIME__' as const;
export const ATELIER_PLUGIN_RUNTIME_SHIM_BASE = '/api/plugins/runtime-shims' as const;

export interface PluginDisposable {
  dispose(): void;
}

export type PluginDisposeHandle = PluginDisposable | (() => void);

export interface PluginSlotRenderProps {
  readonly pluginId: string;
  readonly slotId: PluginSlotId;
  readonly contributionId: string;
  readonly projectId: string | null;
}

export type PluginSlotComponent = (props: PluginSlotRenderProps) => unknown;

export interface PluginSlotRegistration {
  readonly id: string;
  readonly slot: PluginSlotId;
  readonly title?: string;
  readonly label?: string;
  readonly icon?: PluginIconName;
  readonly order?: number;
  readonly keepAlive?: boolean;
  readonly projectScoped?: boolean;
  readonly badge?: () => number | string | null;
  readonly render: PluginSlotComponent;
}

export interface PluginCommandRegistration {
  readonly id: string;
  readonly title: string;
  readonly shortcut?: string;
  readonly when?: string;
  readonly run: (args?: unknown) => unknown | Promise<unknown>;
}

export type PluginCommandExecuteFailureReason =
  'unavailable' | 'invalid-id' | 'aborted' | 'execution-error';

export type PluginCommandExecuteResult<TResult = unknown> =
  | { readonly ok: true; readonly data?: TResult }
  | {
      readonly ok: false;
      readonly reason: PluginCommandExecuteFailureReason;
      readonly message?: string;
    };

export interface QualifiedPluginCommandSummary {
  readonly qualifiedId: string;
  readonly pluginId: string;
  readonly commandId: string;
  readonly title: string;
  readonly shortcut?: string;
  readonly when?: string;
}

export interface AtelierHostCommandsApi {
  execute<TResult = unknown>(
    qualifiedId: string,
    args?: unknown,
  ): Promise<PluginCommandExecuteResult<TResult>>;
  isAvailable(qualifiedId: string): boolean;
  listAvailable(): readonly QualifiedPluginCommandSummary[];
}

export interface PluginCrossEventMeta {
  readonly sourcePluginId: string;
  readonly event: string;
  readonly qualifiedEvent: string;
}

export interface AtelierHostEventsApi {
  emit(eventName: string, payload?: unknown): void;
  on(
    qualifiedEvent: string,
    listener: (payload: unknown, meta: PluginCrossEventMeta) => void,
  ): () => void;
}

export interface PluginSurfaceRenderProps {
  readonly pluginId: string;
  readonly surfaceId: string;
  readonly resourceKey: string;
  readonly title: string;
  readonly params?: Readonly<Record<string, unknown>>;
  readonly projectId: string | null;
  readonly refreshSeq: number;
  readonly close: () => void;
}

export type PluginSurfaceComponent = (props: PluginSurfaceRenderProps) => unknown;

export interface PluginSurfaceRegistration {
  readonly id: string;
  readonly title: string;
  readonly icon?: string;
  readonly singleton?: boolean;
  readonly hostGroup?: PluginSurfaceHostGroup;
  readonly render: PluginSurfaceComponent;
}

export interface OpenPluginSurfaceRequest {
  readonly surfaceId: string;
  readonly resourceKey?: string;
  readonly title?: string;
  readonly params?: Readonly<Record<string, unknown>>;
}

export interface PluginToastOptions {
  readonly message: string;
  readonly tone?: 'info' | 'success' | 'warning' | 'error';
  readonly detail?: string;
  readonly durationMs?: number;
}

export interface AtelierHostDiffBlockProps {
  readonly diff: string;
  readonly filePath?: string;
  readonly defaultMode?: 'unified' | 'split';
  readonly className?: string;
  readonly labels?: {
    readonly unified?: string;
    readonly split?: string;
    readonly empty?: string;
    readonly truncated?: string;
  };
}

export interface AtelierHostCodeViewerProps {
  readonly code: string;
  readonly filePath?: string;
  readonly language?: string;
  readonly showLineNumbers?: boolean;
  readonly highlightLines?: readonly number[];
  readonly wrapLines?: boolean;
  readonly maxHeightClassName?: string;
  readonly className?: string;
  readonly labels?: {
    readonly copy?: string;
    readonly copied?: string;
    readonly truncated?: string;
  };
}

export interface AtelierEditorRevealTarget {
  readonly path: string;
  readonly line: number;
  readonly column?: number;
  readonly endLine?: number;
  readonly endColumn?: number;
  readonly requestId: number;
}

export interface AtelierEditorOpenLocationMeta {
  readonly origin?: {
    readonly path: string;
    readonly line: number;
    readonly column: number;
  };
  readonly fromPeek?: boolean;
}

export type AtelierEditorVimCommand =
  | 'save-all'
  | 'close-tab'
  | 'nav-back'
  | 'nav-forward'
  | 'quick-open'
  | 'workspace-search'
  | 'focus-explorer'
  | 'next-tab'
  | 'prev-tab'
  | 'open-vim-cheatsheet';

export interface AtelierHostCodeEditorProps {
  readonly value: string;
  readonly filePath?: string;
  readonly language?: string;
  readonly projectId?: string | null;
  readonly readOnly?: boolean;
  readonly wrapLines?: boolean;
  readonly minimap?: boolean;
  readonly height?: string | number;
  readonly className?: string;
  readonly revealTarget?: AtelierEditorRevealTarget;
  readonly contentReady?: boolean;
  readonly revealLine?: number;
  readonly revealColumn?: number;
  readonly revealSeq?: number;
  readonly diagnostics?: readonly LspDiagnostic[];
  readonly onChange?: (nextValue: string) => void;
  readonly onSave?: (content: string) => void | Promise<void>;
  readonly onOpenLocation?: (location: LspLocation, meta?: AtelierEditorOpenLocationMeta) => void;
  readonly onNavigationJump?: (
    origin: { readonly path: string; readonly line: number; readonly column: number },
    target: { readonly path: string; readonly line: number; readonly column: number },
  ) => void;
  readonly onCursorChange?: (position: { readonly line: number; readonly column: number }) => void;
  /** Emits active non-empty selection range & snippet, or null when selection collapses. */
  readonly onSelectionChange?: (
    selection: {
      readonly startLine: number;
      readonly endLine: number;
      readonly text: string;
    } | null,
  ) => void;
  readonly onFindReferences?: (request: {
    readonly path: string;
    readonly line: number;
    readonly column: number;
  }) => void;
  /** Emits client-side Monaco markers (e.g. JSON/CSS/HTML worker diagnostics) excluding backend LSP markers. */
  readonly onMarkersChange?: (markers: readonly LspDiagnostic[]) => void;
  /** Optional imperative editor action trigger (increment seq to re-trigger). */
  readonly editorActionRequest?: {
    readonly action: 'find' | 'replace' | 'format' | 'save' | 'quickFix' | 'autoFixAll';
    readonly seq: number;
  };
  /** Optional workbench command bridge invoked by Vim/Nvim Ex commands and leader mappings. */
  readonly onVimCommand?: (command: AtelierEditorVimCommand) => void;
  /** Keep the underlying Monaco ITextModel alive on unmount so split panes can share it safely. Defaults to true. */
  readonly keepCurrentModel?: boolean;
  /** Per-pane view-state cache key (e.g. `${groupId}::${filePath}`) for independent scroll, cursor, and fold state. */
  readonly viewStateKey?: string;
  /** Invoked when this editor pane receives text or widget focus. */
  readonly onFocus?: () => void;
}

export interface AtelierHostSchemaViewerProps {
  readonly schema: unknown;
  readonly title?: string;
  readonly contentType?: string;
  readonly defaultExpandDepth?: number;
  readonly maxHeightClassName?: string;
  readonly className?: string;
  readonly emptyText?: string;
}

export interface AtelierHostButtonProps {
  readonly variant?: 'default' | 'secondary' | 'outline' | 'ghost' | 'destructive' | 'link';
  readonly size?: 'xs' | 'sm' | 'default' | 'lg' | 'icon-xs' | 'icon-sm' | 'icon' | 'icon-lg';
  readonly type?: 'button' | 'submit' | 'reset';
  readonly disabled?: boolean;
  readonly className?: string;
  readonly title?: string;
  readonly 'aria-label'?: string;
  readonly onClick?: (event: unknown) => void;
  readonly children?: unknown;
}

export interface AtelierHostBadgeProps {
  readonly variant?: 'default' | 'secondary' | 'outline' | 'destructive';
  readonly className?: string;
  readonly children?: unknown;
}

export interface AtelierHostInputProps {
  readonly value?: string;
  readonly defaultValue?: string;
  readonly placeholder?: string;
  readonly type?: string;
  readonly disabled?: boolean;
  readonly readOnly?: boolean;
  readonly spellCheck?: boolean;
  readonly className?: string;
  readonly 'aria-label'?: string;
  readonly onChange?: (event: { target: { value: string } }) => void;
  readonly onKeyDown?: (event: { key: string; preventDefault(): void }) => void;
}

export interface AtelierHostSwitchProps {
  readonly checked?: boolean;
  readonly disabled?: boolean;
  readonly className?: string;
  readonly 'aria-label'?: string;
  readonly onCheckedChange?: (checked: boolean) => void;
}

export interface AtelierHostFilePreviewProps {
  readonly id?: string;
  readonly name: string;
  readonly url?: string;
  readonly text?: string;
  readonly bytes?: ArrayBuffer;
  readonly size?: number;
  readonly mimeType?: string;
  readonly fileType?:
    | 'image'
    | 'svg'
    | 'video'
    | 'audio'
    | 'pdf'
    | 'docx'
    | 'pptx'
    | 'rtf'
    | 'epub'
    | 'zip'
    | 'xlsx'
    | 'xls'
    | 'markdown'
    | 'csv'
    | 'code'
    | 'text';
  readonly className?: string;
  readonly onError?: (error: { readonly code?: string; readonly message: string }) => void;
}

export interface AtelierFileViewerRenderProps {
  readonly filePath: string;
  readonly fileName: string;
  readonly projectId: string | null;
  readonly rawUrl: string | null;
  readonly mimeType?: string;
  readonly sizeBytes?: number;
  readonly content?: string;
  readonly onReload?: () => void;
}

export interface AtelierFileViewerRegistration {
  readonly id: string;
  readonly label: string;
  readonly extensions?: readonly string[];
  readonly priority?: number;
  readonly match?: (filePath: string) => boolean;
  readonly render: (props: AtelierFileViewerRenderProps) => unknown;
}

export interface AtelierRegisteredFileViewer {
  readonly id: string;
  readonly pluginId: string;
  readonly label: string;
  readonly priority: number;
  readonly render: (props: AtelierFileViewerRenderProps) => unknown;
}

export interface AtelierHostSplitPaneItem {
  readonly id: string;
  /** Percentage size in [0, 100]. */
  readonly defaultSize?: number;
  /** Minimum percentage size in [0, 100]. Defaults to 15. */
  readonly minSize?: number;
  readonly content: unknown;
}

export interface AtelierHostSplitPaneProps {
  readonly orientation: 'horizontal' | 'vertical';
  readonly panes: readonly AtelierHostSplitPaneItem[];
  readonly className?: string;
  /** Called after user-driven resize finishes with percentage sizes aligned to `panes`. */
  readonly onLayoutChanged?: (sizes: readonly number[]) => void;
}

export interface AtelierHostLogStreamStep {
  readonly id: string;
  readonly index: number;
  readonly total: number;
  readonly label: string;
  readonly command?: string;
  readonly status: 'pending' | 'running' | 'succeeded' | 'failed' | 'skipped' | 'cancelled';
  readonly startedAt?: string;
  readonly finishedAt?: string;
  readonly durationMs?: number;
  readonly exitCode?: number;
  readonly timedOut?: boolean;
  readonly startOffset: number;
  readonly endOffset?: number;
}

export interface AtelierHostLogStreamViewerProps {
  readonly text: string;
  readonly status?: 'running' | 'succeeded' | 'failed' | 'cancelled';
  readonly title?: string;
  readonly steps?: readonly AtelierHostLogStreamStep[];
  readonly activeStepIndex?: number;
  readonly truncated?: boolean;
  readonly isLoading?: boolean;
  readonly error?: string | null;
  readonly variant?: 'compact' | 'full';
  readonly maxCompactLines?: number;
  readonly startedAt?: string;
  readonly finishedAt?: string;
  readonly downloadUrl?: string;
  readonly onCancel?: () => void;
  readonly isCancelling?: boolean;
  readonly onExpand?: () => void;
  readonly onRetry?: () => void;
  readonly className?: string;
}

export interface AtelierHostUiPrimitives {
  readonly DiffBlock: (props: AtelierHostDiffBlockProps) => unknown;
  readonly CodeViewer: (props: AtelierHostCodeViewerProps) => unknown;
  readonly CodeEditor: (props: AtelierHostCodeEditorProps) => unknown;
  readonly SchemaViewer: (props: AtelierHostSchemaViewerProps) => unknown;
  readonly FilePreview: (props: AtelierHostFilePreviewProps) => unknown;
  readonly LogStreamViewer: (props: AtelierHostLogStreamViewerProps) => unknown;
  readonly Button: (props: AtelierHostButtonProps) => unknown;
  readonly Badge: (props: AtelierHostBadgeProps) => unknown;
  readonly Input: (props: AtelierHostInputProps) => unknown;
  readonly Switch: (props: AtelierHostSwitchProps) => unknown;
  readonly SplitPane: (props: AtelierHostSplitPaneProps) => unknown;
}

export interface AtelierHostStorageApi {
  get(key: string, scope?: string): Promise<PluginStorageItem | null>;
  list(scope?: string, prefix?: string): Promise<PluginStorageItem[]>;
  put(key: string, value: unknown, scope?: string): Promise<PluginStorageItem>;
  delete(key: string, scope?: string): Promise<{ deleted: boolean }>;
}

export interface AtelierHostWorkerStreamHandlers<TChunk = unknown, TResult = unknown> {
  onOpened?(): void;
  onChunk(chunk: TChunk): void | Promise<void>;
  onEnd?(result?: TResult): void;
  onError?(error: { readonly code: string; readonly message: string }): void;
}

export interface AtelierHostWorkerStreamSubscription {
  readonly streamId: string;
  cancel(): void;
}

export interface AtelierHostWorkerApi {
  call<TResult = unknown>(
    method: string,
    params?: unknown,
    options?: { projectId?: string | null },
  ): Promise<TResult>;
  openStream<TChunk = unknown, TResult = unknown>(
    method: string,
    params: unknown,
    handlers: AtelierHostWorkerStreamHandlers<TChunk, TResult>,
    options?: { projectId?: string | null },
  ): Promise<AtelierHostWorkerStreamSubscription>;
  onEvent(
    listener: (event: { readonly event: string; readonly payload?: unknown }) => void,
    options?: { projectId?: string | null },
  ): Promise<() => void>;
}

export interface AtelierHostContextApi {
  getActiveProjectId(): string | null;
  onActiveProjectChange(listener: (projectId: string | null) => void): () => void;
}

export interface AtelierHostUiApi {
  registerSlot(registration: PluginSlotRegistration): () => void;
  registerCommand(registration: PluginCommandRegistration): () => void;
  registerSurface(registration: PluginSurfaceRegistration): () => void;
  openSurface(request: OpenPluginSurfaceRequest): string;
  closeSurface(surfaceId: string, resourceKey?: string): void;
  focusSlot?(slot: 'ide-sidebar' | 'ide-bottom-panel', contributionId?: string): boolean;
  registerFileViewer?(registration: AtelierFileViewerRegistration): () => void;
  getFileViewers?(filePath: string): readonly AtelierRegisteredFileViewer[];
  subscribeFileViewers?(listener: () => void): () => void;
  getPreferredFileViewer?(extension: string): string | null;
  setPreferredFileViewer?(extension: string, viewerId: string | null): void;
  toast(options: PluginToastOptions): () => void;
  readonly components: Readonly<AtelierHostUiPrimitives>;
}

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
  readonly expectedMtimeMs?: number;
  readonly projectId?: string | null;
}

export interface AtelierHostWorkbenchFilesApi {
  openPreview(request: OpenFilePreviewRequest): Promise<WorkbenchActionResult>;
  readContent?(
    request: ReadWorkspaceFileRequest,
  ): Promise<WorkbenchActionResult<ReadProjectFileResponse>>;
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

export interface AtelierHostSDK {
  readonly sdkVersion: typeof ATELIER_HOST_SDK_VERSION;
  readonly pluginId: string;
  readonly pluginVersion: string;
  readonly context: Readonly<AtelierHostContextApi>;
  readonly storage: Readonly<AtelierHostStorageApi>;
  readonly worker: Readonly<AtelierHostWorkerApi>;
  readonly ui: Readonly<AtelierHostUiApi>;
  readonly commands: Readonly<AtelierHostCommandsApi>;
  readonly events: Readonly<AtelierHostEventsApi>;
  readonly workbench: Readonly<AtelierHostWorkbenchApi>;
}

export interface AtelierTrustedPluginModule {
  activate(sdk: AtelierHostSDK): void | PluginDisposeHandle | Promise<void | PluginDisposeHandle>;
  deactivate?(): void | Promise<void>;
}

export interface AtelierPluginReactRuntime {
  readonly React: unknown;
  readonly ReactDOM?: unknown;
  readonly jsxRuntime: unknown;
  readonly jsxDevRuntime: unknown;
}

export * from './editor-navigation-history.js';
