/**
 * @file 定义 Code Explorer IDE 插件共享类型、语言推断与辅助函数。
 * @implementation 包含工作区文件/Git/搜索契约、插件动作接口（含共享诊断与多标签 Store 钩子）及多语言后缀映射。
 * @updated 2027-01-01T16:56:40+08:00
 */
import {
  resolveMonacoLanguageId,
  type AstSearchLanguage,
  type EditorNavigationEntry,
  type LspDiagnostic,
  type LspLocation,
  type ProjectNavigationHistoryState,
} from '@atelier/plugin-sdk';
import type { EditorTabEntry, EditorTabRevealRange, EditorTabsState } from './editor-tabs-store';
import type { EditorGroupsState, SharedFileBuffer, SplitOrientation } from './editor-groups-store';

export const PLUGIN_ID = 'community.code-explorer-ide';
export const STYLE_ATTR = 'data-atelier-plugin';
export const PINNED_STORAGE_KEY = 'pinned-files';
export const OPEN_TABS_STORAGE_KEY = 'open-tabs';
export const CODE_EDITOR_RESOURCE_KEY = 'code-editor';

export interface DirEntry {
  readonly name: string;
  readonly isDirectory?: boolean;
  readonly kind?: string;
}

export interface ListDirResponse {
  readonly dir?: string;
  readonly entries?: readonly DirEntry[];
}

export interface ListDirTreeResponse {
  readonly dir?: string;
  readonly dirs?: Readonly<Record<string, readonly DirEntry[]>>;
  readonly expandedPaths?: readonly string[];
  readonly truncated?: boolean;
  readonly dirCount?: number;
}

export interface ListAllFilesResponse {
  readonly files?: readonly string[];
  readonly truncated?: boolean;
  readonly totalCount?: number;
}

export interface AiTouchedFileEntry {
  readonly path: string;
  readonly toolName: string;
  readonly runId: string | null;
  readonly at: number;
}

export interface AiTouchedFilesResponse {
  readonly files?: readonly AiTouchedFileEntry[];
}

export interface FileStatResponse {
  readonly path?: string;
  readonly size?: number;
  readonly mtimeMs?: number;
  readonly isFile?: boolean;
  readonly isDirectory?: boolean;
}

export interface ReadFileResponse {
  readonly path?: string;
  readonly content?: string;
}

export interface CreateFileResponse {
  readonly path: string;
  readonly created: boolean;
  readonly bytesWritten?: number;
}

export interface CreateDirResponse {
  readonly path: string;
  readonly created: boolean;
}

export interface RenamePathResponse {
  readonly fromPath: string;
  readonly toPath: string;
  readonly unchanged?: boolean;
}

export interface CopyPathResponse {
  readonly fromPath: string;
  readonly toPath: string;
  readonly kind: 'file' | 'directory';
  readonly copiedCount: number;
}

export interface DeletePathResponse {
  readonly path: string;
  readonly deleted: boolean;
  readonly kind: 'file' | 'directory';
}

export interface GitStatusFile {
  readonly path: string;
  readonly indexStatus?: string;
  readonly workingTreeStatus?: string;
}

export interface GitStatusResponse {
  readonly isRepository?: boolean;
  readonly branch?: string;
  readonly files?: readonly GitStatusFile[];
}

export type SearchEngineMode = 'text' | 'ast';

export interface SearchMatch {
  readonly path: string;
  readonly line: number;
  readonly column: number;
  readonly endLine?: number;
  readonly endColumn?: number;
  readonly preview: string;
  readonly matchText?: string;
  readonly matchLength?: number;
  readonly replacement?: string;
}

export interface SearchResult {
  readonly query?: string;
  readonly matches?: readonly SearchMatch[];
  readonly scannedFiles?: number;
  readonly truncated?: boolean;
  readonly truncatedReason?: 'maxFiles' | 'maxMatches' | 'timeout' | null;
  readonly binaryUnavailable?: boolean;
}

export interface ReplacedFileEntry {
  readonly path: string;
  readonly replacements: number;
  readonly content: string;
  readonly mtimeMs?: number;
  readonly fileSize?: number;
}

export interface SkippedFileEntry {
  readonly path: string;
  readonly reason: string;
}

export interface SearchReplaceResult {
  readonly replacedFiles: readonly ReplacedFileEntry[];
  readonly totalReplacements: number;
  readonly skippedFiles: readonly SkippedFileEntry[];
  readonly truncated?: boolean;
  readonly truncatedReason?: 'maxFiles' | 'maxMatches' | 'timeout' | null;
}

export interface ExecutedSearchParams {
  readonly engine?: SearchEngineMode;
  readonly query: string;
  readonly caseSensitive: boolean;
  readonly wholeWord: boolean;
  readonly useRegex: boolean;
  readonly includePattern: string;
  readonly excludePattern: string;
  readonly astLanguage?: AstSearchLanguage;
  readonly astReplaceQuery?: string;
  readonly astDeleteMatch?: boolean;
}

export interface WorkerActivityPayload {
  readonly recentToolCalls?: number;
  readonly toolName?: string | null;
  readonly runId?: string | null;
  readonly status?: string;
}

export interface GitBadgeInfo {
  readonly code: 'U' | 'D' | 'A' | 'R' | 'M';
  readonly tone: 'success' | 'destructive' | 'info' | 'warning';
}

export interface ProjectDiagnosticsSnapshot {
  readonly diagnostics: readonly LspDiagnostic[];
  /** Backend LSP diagnostics only (used when pushing markers into Monaco to avoid duplicating client markers). */
  readonly lspDiagnostics: readonly LspDiagnostic[];
  readonly truncated: boolean;
}

export interface EditorTabsActions {
  readonly getBuffer: (filePath: string) => SharedFileBuffer | undefined;
  readonly updateBuffer: (
    filePath: string,
    change: (buffer: SharedFileBuffer) => SharedFileBuffer,
  ) => void;
  readonly state: EditorTabsState;
  readonly openTab: (
    filePath: string,
    revealLine?: number,
    revealColumn?: number,
    range?: EditorTabRevealRange,
  ) => void;
  readonly setActiveTab: (filePath: string) => void;
  readonly clearExternalChange: (filePath: string) => void;
  readonly markLoaded: (
    filePath: string,
    content: string,
    options?: {
      readonly mtimeMs?: number;
      readonly fileSize?: number;
      readonly forceReload?: boolean;
    },
  ) => void;
  readonly updateStat: (
    filePath: string,
    options: { readonly mtimeMs?: number; readonly fileSize?: number },
  ) => void;
  readonly updateDraft: (filePath: string, nextDraft: string) => void;
  readonly markSaved: (
    filePath: string,
    savedContent: string,
    options?: { readonly mtimeMs?: number; readonly fileSize?: number },
  ) => void;
  readonly closeTab: (
    filePath: string,
    cursor?: { readonly line: number; readonly column: number },
  ) => void;
  readonly reopenLastClosedTab: () => string | null;
  readonly cycleTab: (direction: 'next' | 'prev') => void;
  readonly activateTabByIndex: (oneBasedIndex: number) => void;
  readonly closeOtherTabs: (keepPath: string) => void;
  readonly closeTabsToRight: (anchorPath: string) => void;
  readonly closeCleanTabs: () => void;
  readonly renamePath: (fromPath: string, toPath: string) => void;
  readonly closeByPrefix: (targetPath: string) => void;
  readonly findDirtyByPrefix: (targetPath: string) => readonly EditorTabEntry[];
  readonly groupsState: EditorGroupsState;
  readonly focusGroup: (groupId: string) => void;
  readonly focusAdjacentGroup: (direction: 'next' | 'prev') => void;
  readonly splitGroup: (groupId: string, orientation: SplitOrientation, filePath?: string) => void;
  readonly closeGroup: (groupId: string) => void;
  readonly openTabInGroup: (
    groupId: string,
    filePath: string,
    revealLine?: number,
    revealColumn?: number,
    range?: EditorTabRevealRange,
  ) => void;
  readonly closeTabInGroup: (
    groupId: string,
    filePath: string,
    cursor?: { readonly line: number; readonly column: number },
  ) => void;
  readonly closeOtherTabsInGroup: (groupId: string, keepPath: string) => void;
  readonly closeTabsToRightInGroup: (groupId: string, anchorPath: string) => void;
  readonly closeCleanTabsInGroup: (groupId: string) => void;
  readonly moveTabBetweenGroups: (
    fromGroupId: string,
    toGroupId: string,
    filePath: string,
    targetIndex?: number,
  ) => void;
  readonly resizeBranch: (branchId: string, sizes: readonly number[]) => void;
}

export interface EditorNavigationHistoryActions {
  readonly state: ProjectNavigationHistoryState;
  readonly backTarget: EditorNavigationEntry | null;
  readonly forwardTarget: EditorNavigationEntry | null;
  readonly recordOrigin: (
    origin: EditorNavigationEntry | null | undefined,
    target?: EditorNavigationEntry | null,
  ) => void;
  readonly goBack: (
    current: EditorNavigationEntry | null | undefined,
  ) => EditorNavigationEntry | null;
  readonly goForward: (
    current: EditorNavigationEntry | null | undefined,
  ) => EditorNavigationEntry | null;
  readonly prunePath: (deletedPath: string) => void;
  readonly remapPath: (fromPath: string, toPath: string) => void;
  readonly rollbackOrigin: (direction: 'back' | 'forward', originPath: string) => void;
  readonly isRecordingSuppressed: () => boolean;
  readonly runWithoutRecording: <T>(fn: () => T) => T;
}

export type BottomDrawerTab = 'problems' | 'references';

export interface ReferencesQueryState {
  readonly path: string;
  readonly line: number;
  readonly column: number;
  readonly loading: boolean;
  readonly error?: string;
  readonly locations: readonly LspLocation[];
}

export interface ReferencesPanelActions {
  readonly activeTab: BottomDrawerTab;
  readonly referencesState: ReferencesQueryState | null;
  readonly setActiveTab: (tab: BottomDrawerTab) => void;
  readonly setReferencesState: (state: ReferencesQueryState | null) => void;
}

export interface SearchEngineSnapshot {
  readonly query: string;
  readonly replaceQuery: string;
  readonly executedParams: ExecutedSearchParams | null;
  readonly result: SearchResult | null;
  readonly error: string;
}

export interface SwitchSearchEngineOptions {
  readonly carryQuery?: string;
  readonly enableRegex?: boolean;
}

export interface WorkspaceSearchState {
  readonly engine: SearchEngineMode;
  readonly astLanguage: AstSearchLanguage;
  readonly astLanguageAuto: boolean;
  readonly astDeleteMatch: boolean;
  readonly query: string;
  readonly replaceQuery: string;
  readonly caseSensitive: boolean;
  readonly wholeWord: boolean;
  readonly useRegex: boolean;
  readonly includePattern: string;
  readonly excludePattern: string;
  readonly showReplace: boolean;
  readonly showFilters: boolean;
  readonly executedParams: ExecutedSearchParams | null;
  readonly result: SearchResult | null;
  readonly error: string;
  readonly engineSnapshots?: Readonly<Partial<Record<SearchEngineMode, SearchEngineSnapshot>>>;
}

export interface WorkspaceSearchActions {
  readonly state: WorkspaceSearchState;
  readonly setEngine: (engine: SearchEngineMode, options?: SwitchSearchEngineOptions) => void;
  readonly setAstLanguage: (lang: AstSearchLanguage, auto?: boolean) => void;
  readonly setAstDeleteMatch: (value: boolean) => void;
  readonly setQuery: (query: string) => void;
  readonly setReplaceQuery: (value: string) => void;
  readonly setCaseSensitive: (value: boolean) => void;
  readonly setWholeWord: (value: boolean) => void;
  readonly setUseRegex: (value: boolean) => void;
  readonly setIncludePattern: (value: string) => void;
  readonly setExcludePattern: (value: string) => void;
  readonly setShowReplace: (value: boolean) => void;
  readonly setShowFilters: (value: boolean) => void;
  readonly setResult: (
    result: SearchResult | null,
    executedParams?: ExecutedSearchParams | null,
  ) => void;
  readonly setError: (error: string) => void;
}

export interface CodeExplorerActions {
  readonly openFileSurface: (
    filePath: string,
    highlightLine?: number,
    highlightColumn?: number,
    projectId?: string | null,
  ) => void;
  readonly prefetchFileContent?: (filePath: string, projectId?: string | null) => void;
  readonly openDiffSurface: (filePath?: string) => void;
  readonly openSearchSurface: () => void;
  readonly usePinnedFiles: (
    projectId: string | null,
  ) => readonly [readonly string[], (filePath: string) => void];
  readonly renamePinnedPath: (projectId: string | null, fromPath: string, toPath: string) => void;
  readonly removePinnedByPrefix: (projectId: string | null, targetPath: string) => void;
  readonly useProjectDiagnostics: (projectId: string | null) => ProjectDiagnosticsSnapshot;
  readonly reportEditorDiagnostics: (
    projectId: string | null,
    filePath: string,
    diagnostics: readonly LspDiagnostic[],
  ) => void;
  readonly useEditorTabs: (projectId: string | null) => EditorTabsActions;
  readonly useNavigationHistory: (projectId: string | null) => EditorNavigationHistoryActions;
  readonly useReferencesPanel: (projectId: string | null) => ReferencesPanelActions;
  readonly useWorkspaceSearch: (projectId: string | null) => WorkspaceSearchActions;
  readonly subscribeQuickOpen: (listener: () => void) => () => void;
  readonly subscribeFocusSearch: (
    listener: (options?: { readonly showReplace?: boolean }) => void,
  ) => () => void;
  readonly subscribeFocusOutline: (listener: () => void) => () => void;
  readonly revealPathInExplorer: (filePath: string) => void;
  readonly subscribeRevealInExplorer: (listener: (filePath: string) => void) => () => void;
  readonly useAiTouchedFiles: (projectId: string | null) => readonly AiTouchedFileEntry[];
  readonly clearAiTouchedFiles: (projectId: string | null) => Promise<void>;
  readonly requestAiInlineFix: (
    projectId: string | null,
    filePath: string,
    diagnostic: LspDiagnostic,
  ) => void;
  readonly subscribeAiInlineFix: (listener: (request: AiInlineFixRequest) => void) => () => void;
}

export interface AiInlineFixRequest {
  readonly projectId: string | null;
  readonly filePath: string;
  readonly diagnostic: LspDiagnostic;
}

export { scopeKey } from './project-scoped-store';

export function inferLanguage(filePath: string): string {
  const lang = resolveMonacoLanguageId(filePath);
  return lang === 'plaintext' ? 'text' : lang;
}

export function fileAccentClass(name: string): string {
  const lower = String(name || '').toLowerCase();
  if (
    lower.endsWith('.ts') ||
    lower.endsWith('.tsx') ||
    lower.endsWith('.mts') ||
    lower.endsWith('.cts')
  )
    return 'ce-file-icon--ts';
  if (
    lower.endsWith('.js') ||
    lower.endsWith('.mjs') ||
    lower.endsWith('.jsx') ||
    lower.endsWith('.cjs')
  ) {
    return 'ce-file-icon--js';
  }
  if (lower.endsWith('.json') || lower.endsWith('.jsonc')) return 'ce-file-icon--json';
  if (lower.endsWith('.css') || lower.endsWith('.scss')) return 'ce-file-icon--css';
  if (lower.endsWith('.md') || lower.endsWith('.mdx')) return 'ce-file-icon--md';
  if (lower.endsWith('.py') || lower.endsWith('.pyi')) return 'ce-file-icon--py';
  if (lower.endsWith('.rs')) return 'ce-file-icon--rs';
  if (lower.endsWith('.go')) return 'ce-file-icon--go';
  return 'ce-file-icon--default';
}

export function formatBytes(bytes: number): string {
  const n = Number(bytes || 0);
  if (!Number.isFinite(n) || n <= 0) return '0 B';
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

export function gitStatusBadge(file: GitStatusFile): GitBadgeInfo {
  const idx = String(file.indexStatus ?? '').trim();
  const wt = String(file.workingTreeStatus ?? '').trim();
  if (idx === '?' || wt === '?') return { code: 'U', tone: 'success' };
  if (idx === 'D' || wt === 'D') return { code: 'D', tone: 'destructive' };
  if (idx === 'A' || wt === 'A') return { code: 'A', tone: 'success' };
  if (idx === 'R' || wt === 'R') return { code: 'R', tone: 'info' };
  return { code: 'M', tone: 'warning' };
}

export function copyText(text: string): Promise<void> {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    return navigator.clipboard.writeText(text);
  }
  return Promise.reject(new Error('Clipboard unavailable'));
}

export function basename(filePath: string): string {
  const idx = filePath.lastIndexOf('/');
  return idx >= 0 ? filePath.slice(idx + 1) : filePath;
}

export function resolvePlatformInstallHint(hints?: {
  readonly macos?: string;
  readonly linux?: string;
  readonly windows?: string;
}): string | null {
  if (!hints) return null;
  const ua = typeof navigator !== 'undefined' ? (navigator.userAgent || '').toLowerCase() : '';
  if (ua.includes('win')) return hints.windows ?? hints.macos ?? hints.linux ?? null;
  if (ua.includes('mac')) return hints.macos ?? hints.linux ?? hints.windows ?? null;
  if (ua.includes('linux')) return hints.linux ?? hints.macos ?? hints.windows ?? null;
  return hints.macos ?? hints.linux ?? hints.windows ?? null;
}
