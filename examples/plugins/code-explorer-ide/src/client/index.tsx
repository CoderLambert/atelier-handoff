/**
 * @file Code Explorer IDE 插件入口：接入宿主工作台 ide-sidebar / ide-main / ide-bottom-panel / status-bar 槽位并管理项目级共享 Store。
 * @implementation 移除寄生的 sidebar-section 与重复的 GitInspectorSurface，将文件树与全局搜索接入 ide-sidebar、源码编辑器接入 hostGroup='ide-main'、问题与引用接入 ide-bottom-panel，并通过 sdk.commands.execute 跨插件委托 open-diff。
 * @updated 2026-12-23T04:05:00-08:00
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import type {
  AtelierHostSDK,
  LspDiagnostic,
  PluginSlotRenderProps,
  PluginSurfaceRenderProps,
} from '@atelier/plugin-sdk';
import stylesText from './styles.css';
import { BranchStatusBar } from './BranchStatusBar';
import { CodeViewerSurface } from './CodeViewerSurface';
import { formatPluginMessage, resolvePluginLocale } from './i18n';
import {
  isModalDialogOpenInDom,
  isWorkbenchVisibleInDom,
  matchIdeShortcut,
} from './keyboard-navigation';
import { executeOpenDiffDelegation } from './cross-plugin-diff';
import { mergeFileDiagnostics } from './diagnostics-tree-counts';
import {
  activateTabByIndex,
  clearTabExternalChange,
  closeCleanTabs,
  closeEditorTab,
  cycleEditorTab,
  closeOtherTabs,
  closeTabsToRight,
  closeTabsByPrefix,
  editorTabsPersistenceKey,
  EMPTY_EDITOR_TABS_STATE,
  findDirtyTabsByPrefix,
  getEditorTab,
  hydrateEditorTabs,
  markTabExternalChange,
  markTabLoaded,
  markTabSaved,
  openOrActivateTab,
  parsePersistedEditorTabs,
  renameTabPath,
  reopenLastClosedTab,
  serializeEditorTabs,
  updateTabDraft,
  updateTabStat,
  type EditorTabsState,
} from './editor-tabs-store';
import { remapPinnedPaths, removePinnedByPrefix } from './file-tree-navigation';
import { ExtensionsSidebar } from './ExtensionsSidebar';
import { FileTreeSidebar } from './FileTreeSidebar';
import { ProblemsPanelSlot } from './ProblemsPanelSlot';
import { ProjectScopedStore } from './project-scoped-store';
import {
  createEditorNavigationHistoryStore,
  peekBackTarget,
  peekForwardTarget,
  type ProjectNavigationHistoryState,
} from '@atelier/plugin-sdk';
import { QuickOpenPalette } from './QuickOpenPalette';
import { WorkspaceSearchSurface } from './WorkspaceSearchSurface';
import {
  CODE_EDITOR_RESOURCE_KEY,
  OPEN_TABS_STORAGE_KEY,
  PINNED_STORAGE_KEY,
  PLUGIN_ID,
  scopeKey,
  STYLE_ATTR,
  type AiTouchedFileEntry,
  type AiTouchedFilesResponse,
  type BottomDrawerTab,
  type CodeExplorerActions,
  type EditorNavigationHistoryActions,
  type EditorTabsActions,
  type FileStatResponse,
  type ProjectDiagnosticsSnapshot,
  type ReadFileResponse,
  type ReferencesPanelActions,
  type ReferencesQueryState,
  type WorkspaceSearchActions,
  type WorkspaceSearchState,
} from './types';

function injectStyles(): () => void {
  if (typeof document === 'undefined') return () => {};
  const selector = `style[${STYLE_ATTR}="${PLUGIN_ID}"]`;
  let styleEl = document.head.querySelector<HTMLStyleElement>(selector);
  if (!styleEl) {
    styleEl = document.createElement('style');
    styleEl.setAttribute(STYLE_ATTR, PLUGIN_ID);
    styleEl.textContent = stylesText;
    document.head.appendChild(styleEl);
  }
  return () => {
    const existing = document.head.querySelector<HTMLStyleElement>(selector);
    existing?.remove();
  };
}

let cleanupStyles: (() => void) | null = null;
let cleanupDisposables: Array<() => void> = [];
const quickOpenListeners = new Set<() => void>();
const focusSearchListeners = new Set<(options?: { readonly showReplace?: boolean }) => void>();
const focusOutlineListeners = new Set<() => void>();
const revealInExplorerListeners = new Set<(filePath: string) => void>();

const EMPTY_DIAGNOSTICS: ProjectDiagnosticsSnapshot = {
  diagnostics: [],
  lspDiagnostics: [],
  truncated: false,
};

function buildMergedProjectDiagnostics(
  lspDiagnostics: readonly LspDiagnostic[],
  editorDiagnosticsByPath: ReadonlyMap<string, readonly LspDiagnostic[]>,
): readonly LspDiagnostic[] {
  if (editorDiagnosticsByPath.size === 0) return lspDiagnostics;
  const merged: LspDiagnostic[] = [...lspDiagnostics];
  const seen = new Set<string>(
    lspDiagnostics.map((d) => `${d.path}:${d.line}:${d.column}:${d.severity}:${d.message}`),
  );
  for (const items of editorDiagnosticsByPath.values()) {
    for (const item of items) {
      const key = `${item.path}:${item.line}:${item.column}:${item.severity}:${item.message}`;
      if (!seen.has(key)) {
        seen.add(key);
        merged.push(item);
      }
    }
  }
  return merged;
}

function diagnosticsListEqual(a: readonly LspDiagnostic[], b: readonly LspDiagnostic[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    const x = a[i];
    const y = b[i];
    if (
      !x ||
      !y ||
      x.path !== y.path ||
      x.line !== y.line ||
      x.column !== y.column ||
      x.endLine !== y.endLine ||
      x.endColumn !== y.endColumn ||
      x.severity !== y.severity ||
      x.message !== y.message ||
      x.source !== y.source ||
      x.code !== y.code
    ) {
      return false;
    }
  }
  return true;
}

interface ProjectReferencesPanelState {
  readonly activeTab: BottomDrawerTab;
  readonly referencesState: ReferencesQueryState | null;
}

const EMPTY_REFERENCES_PANEL: ProjectReferencesPanelState = {
  activeTab: 'problems',
  referencesState: null,
};

const EMPTY_WORKSPACE_SEARCH: WorkspaceSearchState = {
  query: '',
  replaceQuery: '',
  caseSensitive: false,
  wholeWord: false,
  useRegex: false,
  includePattern: '',
  excludePattern: '',
  showReplace: false,
  showFilters: false,
  executedParams: null,
  result: null,
  error: '',
};

export function activate(sdk: AtelierHostSDK): void {
  cleanupStyles = injectStyles();
  cleanupDisposables = [];

  /* ── Shared Pinned Files Store (persisted in sdk.storage per project) ── */
  const pinnedListeners = new Set<(changedScope: string, list: readonly string[]) => void>();
  const pinnedByProject = new Map<string, readonly string[]>();

  async function loadPinned(projectId: string | null): Promise<readonly string[]> {
    const scope = scopeKey(projectId);
    try {
      const item = await sdk.storage.get(PINNED_STORAGE_KEY, scope);
      const list = Array.isArray(item?.value)
        ? item.value.filter((x): x is string => typeof x === 'string')
        : [];
      pinnedByProject.set(scope, list);
      for (const fn of pinnedListeners) fn(scope, list);
      return list;
    } catch {
      return pinnedByProject.get(scope) ?? [];
    }
  }

  async function togglePinned(projectId: string | null, filePath: string): Promise<void> {
    const scope = scopeKey(projectId);
    const current = pinnedByProject.get(scope) ?? [];
    const exists = current.includes(filePath);
    const next = exists
      ? current.filter((p) => p !== filePath)
      : [filePath, ...current].slice(0, 30);
    pinnedByProject.set(scope, next);
    for (const fn of pinnedListeners) fn(scope, next);
    try {
      await sdk.storage.put(PINNED_STORAGE_KEY, next, scope);
      sdk.ui.toast({
        message: exists ? `Unpinned ${filePath}` : `Pinned ${filePath}`,
        tone: 'info',
        durationMs: 1800,
      });
    } catch {
      /* Ignore transient storage failures. */
    }
  }

  async function updatePinnedList(
    projectId: string | null,
    updater: (prev: readonly string[]) => readonly string[],
  ): Promise<void> {
    const scope = scopeKey(projectId);
    const current = pinnedByProject.get(scope) ?? [];
    const next = updater(current);
    if (next === current) return;
    pinnedByProject.set(scope, next);
    for (const fn of pinnedListeners) fn(scope, next);
    try {
      await sdk.storage.put(PINNED_STORAGE_KEY, next, scope);
    } catch {
      /* Ignore transient storage failures. */
    }
  }

  function usePinnedFiles(
    projectId: string | null,
  ): readonly [readonly string[], (filePath: string) => void] {
    const scope = scopeKey(projectId);
    const [entry, setEntry] = useState(() => ({
      scope,
      value: pinnedByProject.get(scope) ?? ([] as readonly string[]),
    }));
    const pinned = entry.scope === scope ? entry.value : (pinnedByProject.get(scope) ?? []);

    useEffect(() => {
      let alive = true;
      setEntry({ scope, value: pinnedByProject.get(scope) ?? [] });
      const onChange = (changedScope: string, nextList: readonly string[]) => {
        if (alive && changedScope === scope) setEntry({ scope, value: nextList });
      };
      pinnedListeners.add(onChange);
      void loadPinned(projectId);
      return () => {
        alive = false;
        pinnedListeners.delete(onChange);
      };
    }, [projectId, scope]);

    const toggle = useCallback(
      (filePath: string) => {
        void togglePinned(projectId, filePath);
      },
      [projectId],
    );

    return [pinned, toggle] as const;
  }

  /* ── Shared Project-Scoped Diagnostics Store (single subscription per project) ── */
  interface ProjectDiagChannel {
    lspDiagnostics: readonly LspDiagnostic[];
    editorDiagnosticsByPath: Map<string, readonly LspDiagnostic[]>;
    truncated: boolean;
    snapshot: ProjectDiagnosticsSnapshot;
    listeners: Set<(snap: ProjectDiagnosticsSnapshot) => void>;
    unsubscribe: (() => void) | null;
    disposed: boolean;
  }

  const diagChannels = new Map<string, ProjectDiagChannel>();

  function publishDiagChannel(channel: ProjectDiagChannel): void {
    channel.snapshot = {
      diagnostics: buildMergedProjectDiagnostics(
        channel.lspDiagnostics,
        channel.editorDiagnosticsByPath,
      ),
      lspDiagnostics: channel.lspDiagnostics,
      truncated: channel.truncated,
    };
    for (const listener of channel.listeners) listener(channel.snapshot);
  }

  function getOrCreateDiagChannel(projectId: string): ProjectDiagChannel {
    const existing = diagChannels.get(projectId);
    if (existing) return existing;

    const channel: ProjectDiagChannel = {
      lspDiagnostics: [],
      editorDiagnosticsByPath: new Map(),
      truncated: false,
      snapshot: EMPTY_DIAGNOSTICS,
      listeners: new Set(),
      unsubscribe: null,
      disposed: false,
    };
    diagChannels.set(projectId, channel);

    const diagApi = sdk.workbench?.diagnostics;
    if (diagApi) {
      const pushedPaths = new Set<string>();
      void diagApi
        .list({ projectId, limit: 200 })
        .then((res) => {
          if (channel.disposed || !res.ok) return;
          const preserved =
            pushedPaths.size > 0
              ? channel.lspDiagnostics.filter((item) => pushedPaths.has(item.path))
              : [];
          const freshFromList =
            pushedPaths.size > 0
              ? res.data.diagnostics.filter((item) => !pushedPaths.has(item.path))
              : res.data.diagnostics;
          channel.lspDiagnostics = [...freshFromList, ...preserved];
          channel.truncated = Boolean(res.data.truncated);
          publishDiagChannel(channel);
        })
        .catch(() => undefined);

      channel.unsubscribe = diagApi.onDidChange(
        (event) => {
          if (channel.disposed) return;
          pushedPaths.add(event.path);
          channel.lspDiagnostics = mergeFileDiagnostics(
            channel.lspDiagnostics,
            event.path,
            event.diagnostics,
          );
          publishDiagChannel(channel);
        },
        { projectId },
      );
    }

    return channel;
  }

  function reportEditorDiagnostics(
    projectId: string | null,
    filePath: string,
    diagnostics: readonly LspDiagnostic[],
  ): void {
    if (!projectId || !filePath) return;
    const channel = getOrCreateDiagChannel(projectId);
    const prev = channel.editorDiagnosticsByPath.get(filePath) ?? [];
    if (diagnosticsListEqual(prev, diagnostics)) return;
    if (diagnostics.length === 0) {
      channel.editorDiagnosticsByPath.delete(filePath);
    } else {
      channel.editorDiagnosticsByPath.set(filePath, diagnostics);
    }
    publishDiagChannel(channel);
  }

  function releaseDiagChannelIfIdle(projectId: string): void {
    const channel = diagChannels.get(projectId);
    if (!channel || channel.listeners.size > 0) return;
    channel.disposed = true;
    channel.unsubscribe?.();
    channel.unsubscribe = null;
    diagChannels.delete(projectId);
  }

  cleanupDisposables.push(() => {
    for (const channel of diagChannels.values()) {
      channel.disposed = true;
      channel.unsubscribe?.();
    }
    diagChannels.clear();
  });

  function useProjectDiagnostics(projectId: string | null): ProjectDiagnosticsSnapshot {
    const scope = scopeKey(projectId);
    const readCurrent = (): ProjectDiagnosticsSnapshot =>
      projectId ? (diagChannels.get(projectId)?.snapshot ?? EMPTY_DIAGNOSTICS) : EMPTY_DIAGNOSTICS;
    const [entry, setEntry] = useState(() => ({ scope, value: readCurrent() }));
    const snapshot = entry.scope === scope ? entry.value : readCurrent();

    useEffect(() => {
      if (!projectId) {
        setEntry({ scope, value: EMPTY_DIAGNOSTICS });
        return;
      }
      const channel = getOrCreateDiagChannel(projectId);
      setEntry({ scope, value: channel.snapshot });
      const listener = (next: ProjectDiagnosticsSnapshot) => setEntry({ scope, value: next });
      channel.listeners.add(listener);
      return () => {
        channel.listeners.delete(listener);
        releaseDiagChannelIfIdle(projectId);
      };
    }, [projectId, scope]);

    return snapshot;
  }

  /* ── Shared Project-Scoped Multi-Tab Editor Store (persisted in sdk.storage per project) ── */
  const tabsByProject = new Map<string, EditorTabsState>();
  const tabsListeners = new Set<(changedScope: string, next: EditorTabsState) => void>();
  const tabsHydratedScopes = new Set<string>();
  const tabsAutoOpenedScopes = new Set<string>();
  const tabsLoadPromises = new Map<string, Promise<void>>();
  let tabsStoreDisposed = false;

  function getTabsState(projectId: string | null): EditorTabsState {
    return tabsByProject.get(scopeKey(projectId)) ?? EMPTY_EDITOR_TABS_STATE;
  }

  function persistTabsState(scope: string, state: EditorTabsState): void {
    if (tabsStoreDisposed) return;
    const payload = serializeEditorTabs(state);
    void Promise.resolve(sdk.storage?.put?.(OPEN_TABS_STORAGE_KEY, payload, scope)).catch(
      () => undefined,
    );
  }

  function loadPersistedTabs(projectId: string | null): Promise<void> {
    const scope = scopeKey(projectId);
    if (tabsHydratedScopes.has(scope)) return Promise.resolve();
    const existingPromise = tabsLoadPromises.get(scope);
    if (existingPromise) return existingPromise;

    const task = (async () => {
      try {
        const item = await sdk.storage?.get?.(OPEN_TABS_STORAGE_KEY, scope);
        if (tabsStoreDisposed) return;
        const persisted = parsePersistedEditorTabs(item?.value);
        tabsHydratedScopes.add(scope);
        const current = tabsByProject.get(scope) ?? EMPTY_EDITOR_TABS_STATE;
        if (persisted && persisted.paths.length > 0) {
          const hadLocalTabs = current.tabs.length > 0;
          const merged = hydrateEditorTabs(current, persisted);
          if (merged !== current) {
            tabsByProject.set(scope, merged);
            for (const listener of tabsListeners) listener(scope, merged);
          }
          if (hadLocalTabs) {
            persistTabsState(scope, merged);
          } else if (merged.activePath && !tabsAutoOpenedScopes.has(scope)) {
            tabsAutoOpenedScopes.add(scope);
            sdk.ui.openSurface({
              surfaceId: 'code-viewer',
              resourceKey: CODE_EDITOR_RESOURCE_KEY,
              title: 'Code Editor',
              params: { path: merged.activePath, ...(projectId ? { projectId } : {}) },
            });
          }
        } else if (current.tabs.length > 0) {
          persistTabsState(scope, current);
        }
      } catch {
        tabsHydratedScopes.add(scope);
      } finally {
        tabsLoadPromises.delete(scope);
      }
    })();

    tabsLoadPromises.set(scope, task);
    return task;
  }

  function updateTabsState(
    projectId: string | null,
    updater: (prev: EditorTabsState) => EditorTabsState,
  ): void {
    const scope = scopeKey(projectId);
    const prev = tabsByProject.get(scope) ?? EMPTY_EDITOR_TABS_STATE;
    const next = updater(prev);
    if (next === prev) return;
    tabsByProject.set(scope, next);
    for (const listener of tabsListeners) listener(scope, next);

    if (editorTabsPersistenceKey(prev) !== editorTabsPersistenceKey(next)) {
      scheduleWatchPathsSync(projectId, next);
      if (tabsHydratedScopes.has(scope)) {
        persistTabsState(scope, next);
      } else {
        void loadPersistedTabs(projectId);
      }
    }
  }

  function useEditorTabs(projectId: string | null): EditorTabsActions {
    const scope = scopeKey(projectId);
    const [entry, setEntry] = useState(() => ({ scope, value: getTabsState(projectId) }));
    const state = entry.scope === scope ? entry.value : getTabsState(projectId);

    useEffect(() => {
      let alive = true;
      setEntry({ scope, value: getTabsState(projectId) });
      const listener = (changedScope: string, next: EditorTabsState) => {
        if (alive && changedScope === scope) setEntry({ scope, value: next });
      };
      tabsListeners.add(listener);
      void loadPersistedTabs(projectId);
      ensureAiTouchedChannel(projectId);
      scheduleWatchPathsSync(projectId, getTabsState(projectId));
      return () => {
        alive = false;
        tabsListeners.delete(listener);
      };
    }, [projectId, scope]);

    return useMemo<EditorTabsActions>(
      () => ({
        state,
        openTab: (filePath, revealLine, revealColumn, range) =>
          updateTabsState(projectId, (prev) =>
            openOrActivateTab(prev, filePath, revealLine, revealColumn, range),
          ),
        setActiveTab: (filePath) =>
          updateTabsState(projectId, (prev) => openOrActivateTab(prev, filePath)),
        clearExternalChange: (filePath) =>
          updateTabsState(projectId, (prev) => clearTabExternalChange(prev, filePath)),
        markLoaded: (filePath, content, options) =>
          updateTabsState(projectId, (prev) => markTabLoaded(prev, filePath, content, options)),
        updateStat: (filePath, options) =>
          updateTabsState(projectId, (prev) => updateTabStat(prev, filePath, options)),
        updateDraft: (filePath, nextDraft) =>
          updateTabsState(projectId, (prev) => updateTabDraft(prev, filePath, nextDraft)),
        markSaved: (filePath, savedContent, options) =>
          updateTabsState(projectId, (prev) => markTabSaved(prev, filePath, savedContent, options)),
        closeTab: (filePath, cursor) =>
          updateTabsState(projectId, (prev) => closeEditorTab(prev, filePath, cursor)),
        reopenLastClosedTab: () => {
          let reopenedPath: string | null = null;
          updateTabsState(projectId, (prev) => {
            const res = reopenLastClosedTab(prev);
            reopenedPath = res.reopenedPath;
            return res.state;
          });
          return reopenedPath;
        },
        cycleTab: (direction) =>
          updateTabsState(projectId, (prev) => cycleEditorTab(prev, direction)),
        activateTabByIndex: (oneBasedIndex) =>
          updateTabsState(projectId, (prev) => activateTabByIndex(prev, oneBasedIndex)),
        closeOtherTabs: (keepPath) =>
          updateTabsState(projectId, (prev) => closeOtherTabs(prev, keepPath)),
        closeTabsToRight: (anchorPath) =>
          updateTabsState(projectId, (prev) => closeTabsToRight(prev, anchorPath)),
        closeCleanTabs: () => updateTabsState(projectId, (prev) => closeCleanTabs(prev)),
        renamePath: (fromPath, toPath) => {
          updateTabsState(projectId, (prev) => renameTabPath(prev, fromPath, toPath));
          navHistoryStore.remapPath(projectId, fromPath, toPath);
        },
        closeByPrefix: (targetPath) => {
          updateTabsState(projectId, (prev) => closeTabsByPrefix(prev, targetPath));
          navHistoryStore.prunePath(projectId, targetPath);
        },
        findDirtyByPrefix: (targetPath) =>
          findDirtyTabsByPrefix(getTabsState(projectId), targetPath),
      }),
      [projectId, state],
    );
  }

  /* ── Shared Project-Scoped Editor Navigation History Store ── */
  const navHistoryStore = createEditorNavigationHistoryStore();

  function useNavigationHistory(projectId: string | null): EditorNavigationHistoryActions {
    const scope = scopeKey(projectId);
    const [entry, setEntry] = useState<{
      readonly scope: string;
      readonly value: ProjectNavigationHistoryState;
    }>(() => ({ scope, value: navHistoryStore.getState(projectId) }));
    const state = entry.scope === scope ? entry.value : navHistoryStore.getState(projectId);

    useEffect(() => {
      let alive = true;
      setEntry({ scope, value: navHistoryStore.getState(projectId) });
      const unsub = navHistoryStore.subscribe((changedScope, next) => {
        if (alive && changedScope === scope) {
          setEntry({ scope, value: next });
        }
      });
      return () => {
        alive = false;
        unsub();
      };
    }, [projectId, scope]);

    return useMemo<EditorNavigationHistoryActions>(
      () => ({
        state,
        backTarget: peekBackTarget(state),
        forwardTarget: peekForwardTarget(state),
        recordOrigin: (origin, target) => navHistoryStore.recordOrigin(projectId, origin, target),
        goBack: (current) => navHistoryStore.goBack(projectId, current),
        goForward: (current) => navHistoryStore.goForward(projectId, current),
        prunePath: (deletedPath) => navHistoryStore.prunePath(projectId, deletedPath),
        remapPath: (fromPath, toPath) => navHistoryStore.remapPath(projectId, fromPath, toPath),
        rollbackOrigin: (direction, originPath) => navHistoryStore.rollbackOrigin(projectId, direction, originPath),
        isRecordingSuppressed: () => navHistoryStore.isRecordingSuppressed(),
        runWithoutRecording: (fn) => navHistoryStore.runWithoutRecording(fn),
      }),
      [projectId, state],
    );
  }

  /* ── Shared Project-Scoped Problems/References & Workspace Search Stores ── */
  const refsStore = new ProjectScopedStore<ProjectReferencesPanelState>(EMPTY_REFERENCES_PANEL);
  const searchStore = new ProjectScopedStore<WorkspaceSearchState>(EMPTY_WORKSPACE_SEARCH);
  const aiTouchedStore = new ProjectScopedStore<readonly AiTouchedFileEntry[]>([]);
  const aiTouchedFetchedScopes = new Set<string>();
  const aiTouchedSubscribedScopes = new Set<string>();
  const aiTouchedRevisions = new Map<string, number>();
  const MAX_AUTO_SYNC_FILE_BYTES = 2 * 1024 * 1024;
  const aiTouchedUnsubscribers = new Map<string, () => void>();
  const externalSyncGens = new Map<string, number>();
  const watchSyncTimers = new Map<string, ReturnType<typeof setTimeout>>();

  const scheduleWatchPathsSync = (projectId: string | null, state: EditorTabsState): void => {
    if (tabsStoreDisposed) return;
    const key = scopeKey(projectId);
    const prevTimer = watchSyncTimers.get(key);
    if (prevTimer) clearTimeout(prevTimer);
    const paths = state.tabs.map((t) => t.path);
    const timer = setTimeout(() => {
      watchSyncTimers.delete(key);
      if (tabsStoreDisposed) return;
      void sdk.worker.call('fs.setWatchedFiles', { paths }, { projectId }).catch(() => undefined);
    }, 120);
    watchSyncTimers.set(key, timer);
  };

  const syncOpenTabsFromDisk = (projectId: string | null, rawPaths: readonly string[]): void => {
    if (tabsStoreDisposed || !Array.isArray(rawPaths) || rawPaths.length === 0) return;
    const key = scopeKey(projectId);
    const uniquePaths = new Set<string>();
    for (const raw of rawPaths) {
      if (typeof raw !== 'string') continue;
      const normalized = raw.replace(/\\/gu, '/').replace(/^\/+|\/+$/gu, '');
      if (normalized) uniquePaths.add(normalized);
    }
    if (uniquePaths.size === 0) return;

    const currentTabs = getTabsState(projectId);
    for (const filePath of uniquePaths) {
      const tab = getEditorTab(currentTabs, filePath);
      if (!tab) continue;

      const genKey = `${key}::${filePath}`;
      const nextGen = (externalSyncGens.get(genKey) ?? 0) + 1;
      externalSyncGens.set(genKey, nextGen);

      // Stat first: detect external deletion, skip self-save echoes, and guard huge files before reading.
      void sdk.worker.call<FileStatResponse>('fs.stat', { path: filePath }, { projectId }).then(
        async (st) => {
          if (tabsStoreDisposed || (externalSyncGens.get(genKey) ?? 0) !== nextGen) return;
          const liveTab = getEditorTab(getTabsState(projectId), filePath);
          if (!liveTab) return;

          const mtimeMs =
            typeof st?.mtimeMs === 'number' && Number.isFinite(st.mtimeMs) ? st.mtimeMs : undefined;
          const fileSize = st?.size !== undefined ? Number(st.size) || 0 : 0;

          if (
            liveTab.loaded &&
            mtimeMs !== undefined &&
            liveTab.mtimeMs !== undefined &&
            Math.abs(mtimeMs - liveTab.mtimeMs) < 1
          ) {
            return;
          }

          if (liveTab.isDirty || fileSize > MAX_AUTO_SYNC_FILE_BYTES) {
            updateTabsState(projectId, (prev) => markTabExternalChange(prev, filePath, 'modified'));
            return;
          }

          const readRes = await sdk.worker.call<ReadFileResponse>(
            'fs.readFile',
            { path: filePath },
            { projectId },
          );
          if (tabsStoreDisposed || (externalSyncGens.get(genKey) ?? 0) !== nextGen) return;
          const freshContent = String(readRes?.content ?? '');
          updateTabsState(projectId, (prev) => {
            const latest = getEditorTab(prev, filePath);
            if (!latest) return prev;
            if (latest.isDirty) {
              return markTabExternalChange(prev, filePath, 'modified');
            }
            if (
              latest.loaded &&
              latest.savedContent === freshContent &&
              mtimeMs === latest.mtimeMs
            ) {
              return prev;
            }
            return markTabLoaded(prev, filePath, freshContent, {
              mtimeMs,
              fileSize,
              forceReload: false,
            });
          });
        },
        () => {
          if (tabsStoreDisposed || (externalSyncGens.get(genKey) ?? 0) !== nextGen) return;
          updateTabsState(projectId, (prev) => markTabExternalChange(prev, filePath, 'deleted'));
        },
      );
    }
  };

  const bumpAiTouchedRev = (key: string): number => {
    const next = (aiTouchedRevisions.get(key) ?? 0) + 1;
    aiTouchedRevisions.set(key, next);
    return next;
  };

  const ensureAiTouchedChannel = (projectId: string | null): void => {
    const key = scopeKey(projectId);

    if (!aiTouchedFetchedScopes.has(key)) {
      aiTouchedFetchedScopes.add(key);
      const fetchRev = aiTouchedRevisions.get(key) ?? 0;

      void sdk.worker
        .call<AiTouchedFilesResponse>('activity.getAiTouchedFiles', {}, { projectId })
        .then((res) => {
          if (!aiTouchedFetchedScopes.has(key)) return;
          if ((aiTouchedRevisions.get(key) ?? 0) !== fetchRev) return;
          const files = res?.files;
          if (Array.isArray(files)) {
            aiTouchedStore.update(projectId, () => files);
          }
        })
        .catch(() => {
          // Allow future mounts to retry after transient worker startup errors.
          aiTouchedFetchedScopes.delete(key);
        });
    }

    if (!aiTouchedSubscribedScopes.has(key)) {
      aiTouchedSubscribedScopes.add(key);
      void sdk.worker
        .onEvent(
          (evt) => {
            if (evt.event === 'workspace.aiTouched') {
              const payload = evt.payload as {
                readonly files?: readonly AiTouchedFileEntry[];
                readonly latestPaths?: readonly string[];
              } | null;
              const files = payload?.files;
              if (Array.isArray(files)) {
                bumpAiTouchedRev(key);
                aiTouchedStore.update(projectId, () => files);
              }
              const latestPaths = payload?.latestPaths;
              if (Array.isArray(latestPaths) && latestPaths.length > 0) {
                syncOpenTabsFromDisk(projectId, latestPaths);
              }
              return;
            }
            if (evt.event === 'workspace.filesChanged') {
              const payload = evt.payload as {
                readonly changes?: readonly { readonly path?: string }[];
              } | null;
              const changedPaths = (payload?.changes ?? [])
                .map((item) => item?.path)
                .filter((p): p is string => typeof p === 'string' && p.length > 0);
              if (changedPaths.length > 0) {
                syncOpenTabsFromDisk(projectId, changedPaths);
              }
            }
          },
          { projectId },
        )
        .then((unsub) => {
          if (!aiTouchedSubscribedScopes.has(key)) {
            unsub();
            return;
          }
          const prev = aiTouchedUnsubscribers.get(key);
          prev?.();
          aiTouchedUnsubscribers.set(key, unsub);
        })
        .catch(() => {
          aiTouchedSubscribedScopes.delete(key);
        });
    }
  };

  cleanupDisposables.push(() => {
    aiTouchedFetchedScopes.clear();
    aiTouchedSubscribedScopes.clear();
    aiTouchedRevisions.clear();
    externalSyncGens.clear();
    for (const timer of watchSyncTimers.values()) clearTimeout(timer);
    watchSyncTimers.clear();
    aiTouchedStore.clear();
    for (const unsub of aiTouchedUnsubscribers.values()) {
      try {
        unsub();
      } catch {
        // ignore
      }
    }
    aiTouchedUnsubscribers.clear();
  });

  const useAiTouchedFiles = (projectId: string | null): readonly AiTouchedFileEntry[] => {
    const key = scopeKey(projectId);
    const [entry, setEntry] = useState(() => ({
      scope: key,
      value: aiTouchedStore.get(projectId),
    }));
    const files = entry.scope === key ? entry.value : aiTouchedStore.get(projectId);

    useEffect(() => {
      ensureAiTouchedChannel(projectId);
      setEntry({ scope: key, value: aiTouchedStore.get(projectId) });
      return aiTouchedStore.subscribe((changedScope, next) => {
        if (changedScope === key) setEntry({ scope: key, value: next });
      });
    }, [key, projectId]);

    return files;
  };

  const clearAiTouchedFiles = async (projectId: string | null): Promise<void> => {
    const key = scopeKey(projectId);
    bumpAiTouchedRev(key);
    aiTouchedStore.update(projectId, () => []);
    try {
      await sdk.worker.call('activity.clearAiTouchedFiles', {}, { projectId });
    } catch {
      // Force re-fetch on next mount/refresh so UI reconciles with worker state.
      aiTouchedFetchedScopes.delete(key);
    }
  };

  function useReferencesPanel(projectId: string | null): ReferencesPanelActions {
    const scope = scopeKey(projectId);
    const [entry, setEntry] = useState(() => ({ scope, value: refsStore.get(projectId) }));
    const state = entry.scope === scope ? entry.value : refsStore.get(projectId);

    useEffect(() => {
      let alive = true;
      setEntry({ scope, value: refsStore.get(projectId) });
      return refsStore.subscribe((changedScope, next) => {
        if (alive && changedScope === scope) setEntry({ scope, value: next });
      });
    }, [projectId, scope]);

    const setActiveTab = useCallback(
      (tab: BottomDrawerTab) => {
        refsStore.update(projectId, (prev) =>
          prev.activeTab === tab ? prev : { ...prev, activeTab: tab },
        );
      },
      [projectId],
    );

    const setReferencesState = useCallback(
      (nextRefs: ReferencesQueryState | null) => {
        refsStore.update(projectId, (prev) => ({
          ...prev,
          referencesState: nextRefs,
        }));
      },
      [projectId],
    );

    return useMemo<ReferencesPanelActions>(
      () => ({
        activeTab: state.activeTab,
        referencesState: state.referencesState,
        setActiveTab,
        setReferencesState,
      }),
      [state.activeTab, state.referencesState, setActiveTab, setReferencesState],
    );
  }

  function useWorkspaceSearch(projectId: string | null): WorkspaceSearchActions {
    const scope = scopeKey(projectId);
    const [entry, setEntry] = useState(() => ({ scope, value: searchStore.get(projectId) }));
    const state = entry.scope === scope ? entry.value : searchStore.get(projectId);

    useEffect(() => {
      let alive = true;
      setEntry({ scope, value: searchStore.get(projectId) });
      return searchStore.subscribe((changedScope, next) => {
        if (alive && changedScope === scope) setEntry({ scope, value: next });
      });
    }, [projectId, scope]);

    const setQuery = useCallback(
      (query: string) => {
        searchStore.update(projectId, (prev) => (prev.query === query ? prev : { ...prev, query }));
      },
      [projectId],
    );

    const setReplaceQuery = useCallback(
      (replaceQuery: string) => {
        searchStore.update(projectId, (prev) =>
          prev.replaceQuery === replaceQuery ? prev : { ...prev, replaceQuery },
        );
      },
      [projectId],
    );

    const setCaseSensitive = useCallback(
      (caseSensitive: boolean) => {
        searchStore.update(projectId, (prev) =>
          prev.caseSensitive === caseSensitive ? prev : { ...prev, caseSensitive },
        );
      },
      [projectId],
    );

    const setWholeWord = useCallback(
      (wholeWord: boolean) => {
        searchStore.update(projectId, (prev) =>
          prev.wholeWord === wholeWord ? prev : { ...prev, wholeWord },
        );
      },
      [projectId],
    );

    const setUseRegex = useCallback(
      (useRegex: boolean) => {
        searchStore.update(projectId, (prev) =>
          prev.useRegex === useRegex ? prev : { ...prev, useRegex },
        );
      },
      [projectId],
    );

    const setIncludePattern = useCallback(
      (includePattern: string) => {
        searchStore.update(projectId, (prev) =>
          prev.includePattern === includePattern ? prev : { ...prev, includePattern },
        );
      },
      [projectId],
    );

    const setExcludePattern = useCallback(
      (excludePattern: string) => {
        searchStore.update(projectId, (prev) =>
          prev.excludePattern === excludePattern ? prev : { ...prev, excludePattern },
        );
      },
      [projectId],
    );

    const setShowReplace = useCallback(
      (showReplace: boolean) => {
        searchStore.update(projectId, (prev) =>
          prev.showReplace === showReplace ? prev : { ...prev, showReplace },
        );
      },
      [projectId],
    );

    const setShowFilters = useCallback(
      (showFilters: boolean) => {
        searchStore.update(projectId, (prev) =>
          prev.showFilters === showFilters ? prev : { ...prev, showFilters },
        );
      },
      [projectId],
    );

    const setResult = useCallback(
      (
        result: WorkspaceSearchState['result'],
        executedParams?: WorkspaceSearchState['executedParams'],
      ) => {
        searchStore.update(projectId, (prev) => ({
          ...prev,
          result,
          ...(executedParams !== undefined ? { executedParams } : {}),
        }));
      },
      [projectId],
    );

    const setError = useCallback(
      (error: string) => {
        searchStore.update(projectId, (prev) => (prev.error === error ? prev : { ...prev, error }));
      },
      [projectId],
    );

    return useMemo<WorkspaceSearchActions>(
      () => ({
        state,
        setQuery,
        setReplaceQuery,
        setCaseSensitive,
        setWholeWord,
        setUseRegex,
        setIncludePattern,
        setExcludePattern,
        setShowReplace,
        setShowFilters,
        setResult,
        setError,
      }),
      [
        state,
        setQuery,
        setReplaceQuery,
        setCaseSensitive,
        setWholeWord,
        setUseRegex,
        setIncludePattern,
        setExcludePattern,
        setShowReplace,
        setShowFilters,
        setResult,
        setError,
      ],
    );
  }

  cleanupDisposables.push(() => {
    pinnedByProject.clear();
    pinnedListeners.clear();
    tabsStoreDisposed = true;
    tabsByProject.clear();
    tabsListeners.clear();
    tabsHydratedScopes.clear();
    tabsAutoOpenedScopes.clear();
    tabsLoadPromises.clear();
    refsStore.clear();
    searchStore.clear();
  });

  const actions: CodeExplorerActions = {
    openFileSurface(
      filePath: string,
      highlightLine?: number,
      highlightColumn?: number,
      projectId?: string | null,
    ) {
      if (projectId !== undefined) {
        updateTabsState(projectId, (prev) =>
          openOrActivateTab(prev, filePath, highlightLine, highlightColumn),
        );
      }
      sdk.ui.openSurface({
        surfaceId: 'code-viewer',
        resourceKey: CODE_EDITOR_RESOURCE_KEY,
        title: 'Code Editor',
        params: {
          path: filePath,
          ...(projectId ? { projectId } : {}),
          ...(highlightLine ? { highlightLine } : {}),
          ...(highlightColumn ? { highlightColumn } : {}),
        },
      });
    },
    openDiffSurface(filePath?: string) {
      void executeOpenDiffDelegation(sdk.commands?.execute, sdk.ui.toast, filePath);
    },
    openSearchSurface() {
      sdk.ui.openSurface({
        surfaceId: 'workspace-search',
        resourceKey: 'workspace-search',
        title: 'Code Search',
      });
    },
    usePinnedFiles,
    renamePinnedPath(projectId, fromPath, toPath) {
      void updatePinnedList(projectId, (prev) => remapPinnedPaths(prev, fromPath, toPath));
    },
    removePinnedByPrefix(projectId, targetPath) {
      void updatePinnedList(projectId, (prev) => removePinnedByPrefix(prev, targetPath));
    },
    useProjectDiagnostics,
    reportEditorDiagnostics,
    useEditorTabs,
    useNavigationHistory,
    useReferencesPanel,
    useWorkspaceSearch,
    subscribeQuickOpen(listener) {
      quickOpenListeners.add(listener);
      return () => {
        quickOpenListeners.delete(listener);
      };
    },
    subscribeFocusSearch(listener) {
      focusSearchListeners.add(listener);
      return () => {
        focusSearchListeners.delete(listener);
      };
    },
    subscribeFocusOutline(listener) {
      focusOutlineListeners.add(listener);
      return () => {
        focusOutlineListeners.delete(listener);
      };
    },
    revealPathInExplorer(filePath: string) {
      if (!filePath) return;
      sdk.ui.focusSlot?.('ide-sidebar', 'explorer');
      for (const listener of revealInExplorerListeners) {
        try {
          listener(filePath);
        } catch {
          // isolate individual subscriber errors
        }
      }
    },
    subscribeRevealInExplorer(listener) {
      revealInExplorerListeners.add(listener);
      return () => {
        revealInExplorerListeners.delete(listener);
      };
    },
    useAiTouchedFiles,
    clearAiTouchedFiles,
  };

  const renderFileTree = (props: PluginSlotRenderProps) => (
    <FileTreeSidebar {...props} sdk={sdk} actions={actions} />
  );

  const renderSidebarSearch = (props: PluginSlotRenderProps) => (
    <WorkspaceSearchSurface
      projectId={props.projectId}
      sdk={sdk}
      actions={actions}
      variant="sidebar"
    />
  );

  const renderExtensionsSidebar = (props: PluginSlotRenderProps) => (
    <ExtensionsSidebar {...props} sdk={sdk} />
  );

  const renderProblemsPanel = (props: PluginSlotRenderProps) => (
    <ProblemsPanelSlot {...props} actions={actions} />
  );

  const renderBranchStatus = (props: PluginSlotRenderProps) => (
    <BranchStatusBar {...props} sdk={sdk} actions={actions} />
  );

  const renderQuickOpen = (props: PluginSlotRenderProps) => (
    <QuickOpenPalette {...props} sdk={sdk} actions={actions} />
  );

  const renderCodeViewer = (props: PluginSurfaceRenderProps) => (
    <CodeViewerSurface {...props} sdk={sdk} actions={actions} />
  );

  const renderWorkspaceSearch = (props: PluginSurfaceRenderProps) => (
    <WorkspaceSearchSurface
      projectId={props.projectId}
      sdk={sdk}
      actions={actions}
      variant="surface"
    />
  );

  const initialLocale = resolvePluginLocale();
  const slotLabel = (key: Parameters<typeof formatPluginMessage>[1]) =>
    formatPluginMessage(initialLocale, key);

  const emitFocusListeners = (listeners: ReadonlySet<() => void>) => {
    const notify = () => {
      for (const listener of listeners) {
        try {
          listener();
        } catch {
          // isolate individual listener errors
        }
      }
    };
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(notify);
    } else {
      notify();
    }
  };

  const triggerFocusSearch = (showReplace = false) => {
    const focused = sdk.ui.focusSlot?.('ide-sidebar', 'workspace-search');
    if (!focused) {
      actions.openSearchSurface();
    }
    const notify = () => {
      for (const listener of focusSearchListeners) {
        try {
          listener({ showReplace });
        } catch {
          // isolate individual listener errors
        }
      }
    };
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(notify);
    } else {
      notify();
    }
  };

  const triggerFocusOutline = () => {
    sdk.ui.focusSlot?.('ide-sidebar', 'file-tree');
    emitFocusListeners(focusOutlineListeners);
  };

  if (typeof window !== 'undefined') {
    const onGlobalKeyDown = (event: KeyboardEvent) => {
      const action = matchIdeShortcut(event, undefined, sdk.workbench.getShortcutPreferences?.());
      if (!action || !isWorkbenchVisibleInDom() || isModalDialogOpenInDom()) return;
      event.preventDefault();
      event.stopPropagation();
      if (action === 'focus-search') {
        triggerFocusSearch(false);
      } else if (action === 'focus-replace') {
        triggerFocusSearch(true);
      } else if (action === 'focus-outline') {
        triggerFocusOutline();
      } else if (action === 'focus-explorer') {
        sdk.ui.focusSlot?.('ide-sidebar', 'file-tree');
      } else if (action === 'focus-problems') {
        sdk.ui.focusSlot?.('ide-bottom-panel', 'problems');
      } else if (action === 'focus-extensions') {
        sdk.ui.focusSlot?.('ide-sidebar', 'editor-extensions');
      }
    };
    window.addEventListener('keydown', onGlobalKeyDown, true);
    cleanupDisposables.push(() => {
      window.removeEventListener('keydown', onGlobalKeyDown, true);
    });
  }

  cleanupDisposables.push(
    sdk.ui.registerSlot({
      id: 'file-tree',
      slot: 'ide-sidebar',
      title: slotLabel('slot.explorer'),
      label: slotLabel('slot.explorer'),
      icon: 'file-text',
      order: 10,
      keepAlive: true,
      projectScoped: true,
      render: renderFileTree,
    }),
    sdk.ui.registerSlot({
      id: 'workspace-search',
      slot: 'ide-sidebar',
      title: slotLabel('slot.search'),
      label: slotLabel('slot.search'),
      icon: 'search',
      order: 20,
      keepAlive: true,
      projectScoped: true,
      render: renderSidebarSearch,
    }),
    sdk.ui.registerSlot({
      id: 'editor-extensions',
      slot: 'ide-sidebar',
      title: slotLabel('slot.extensions'),
      label: slotLabel('slot.extensions'),
      icon: 'blocks',
      order: 30,
      keepAlive: true,
      projectScoped: true,
      render: renderExtensionsSidebar,
    }),
    sdk.ui.registerSlot({
      id: 'problems',
      slot: 'ide-bottom-panel',
      title: slotLabel('slot.problemsFull'),
      label: slotLabel('slot.problems'),
      icon: 'panel-bottom',
      order: 10,
      keepAlive: true,
      projectScoped: true,
      render: renderProblemsPanel,
    }),
    sdk.ui.registerSlot({
      id: 'branch-status',
      slot: 'status-bar',
      title: slotLabel('slot.branchStatus'),
      order: 30,
      render: renderBranchStatus,
    }),
    sdk.ui.registerSlot({
      id: 'quick-open',
      slot: 'ide-header-actions',
      title: slotLabel('slot.quickOpen'),
      order: 10,
      render: renderQuickOpen,
    }),
    sdk.ui.registerSurface({
      id: 'code-viewer',
      title: slotLabel('surface.codeViewer'),
      icon: 'file-text',
      singleton: true,
      hostGroup: 'ide-main',
      render: renderCodeViewer,
    }),
    sdk.ui.registerSurface({
      id: 'workspace-search',
      title: slotLabel('surface.workspaceSearch'),
      icon: 'search',
      singleton: true,
      hostGroup: 'ide-main',
      render: renderWorkspaceSearch,
    }),
    sdk.ui.registerCommand({
      id: 'open-diff',
      title: 'Code Explorer: Open Git Diff',
      run: () => actions.openDiffSurface(''),
    }),
    sdk.ui.registerCommand({
      id: 'open-search',
      title: 'Code Explorer: Search in Workspace',
      run: () => triggerFocusSearch(false),
    }),
    sdk.ui.registerCommand({
      id: 'open-replace',
      title: 'Code Explorer: Replace in Workspace',
      run: () => triggerFocusSearch(true),
    }),
    sdk.ui.registerCommand({
      id: 'focus-outline',
      title: 'Code Explorer: Go to Symbol in Outline',
      run: () => triggerFocusOutline(),
    }),
    sdk.ui.registerCommand({
      id: 'quick-open',
      title: 'Code Explorer: Quick Open File',
      run: () => {
        for (const listener of quickOpenListeners) {
          try {
            listener();
          } catch {
            // isolate individual listener errors
          }
        }
      },
    }),
  );
}

export function deactivate(): void {
  quickOpenListeners.clear();
  focusSearchListeners.clear();
  focusOutlineListeners.clear();
  for (const dispose of cleanupDisposables) {
    try {
      dispose();
    } catch {
      /* Ignore individual disposal errors. */
    }
  }
  cleanupDisposables = [];
  cleanupStyles?.();
  cleanupStyles = null;
}
