/**
 * @file Code Explorer IDE 插件入口：注册单实例多标签编辑器、文件树、状态栏与共享诊断/标签 Store。
 * @implementation 通过 singleton code-viewer 避免与宿主标签栏嵌套，并为文件树、编辑器与状态栏提供单订阅项目级诊断 Store。
 * @updated 2026-12-20T18:38:00-08:00
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import type {
  AtelierHostSDK,
  PluginSlotRenderProps,
  PluginSurfaceRenderProps,
} from '@atelier/plugin-sdk';
import stylesText from './styles.css';
import { BranchStatusBar } from './BranchStatusBar';
import { CodeViewerSurface } from './CodeViewerSurface';
import { mergeFileDiagnostics } from './diagnostics-tree-counts';
import {
  closeCleanTabs,
  closeEditorTab,
  closeOtherTabs,
  EMPTY_EDITOR_TABS_STATE,
  markTabLoaded,
  markTabSaved,
  openOrActivateTab,
  updateTabDraft,
  updateTabStat,
  type EditorTabsState,
} from './editor-tabs-store';
import { FileTreeSidebar } from './FileTreeSidebar';
import { GitInspectorSurface } from './GitInspectorSurface';
import { WorkspaceSearchSurface } from './WorkspaceSearchSurface';
import {
  CODE_EDITOR_RESOURCE_KEY,
  PINNED_STORAGE_KEY,
  PLUGIN_ID,
  scopeKey,
  STYLE_ATTR,
  type CodeExplorerActions,
  type EditorTabsActions,
  type ProjectDiagnosticsSnapshot,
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

const EMPTY_DIAGNOSTICS: ProjectDiagnosticsSnapshot = {
  diagnostics: [],
  truncated: false,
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

  function usePinnedFiles(
    projectId: string | null,
  ): readonly [readonly string[], (filePath: string) => void] {
    const scope = scopeKey(projectId);
    const [pinned, setPinned] = useState<readonly string[]>(() => pinnedByProject.get(scope) ?? []);

    useEffect(() => {
      let alive = true;
      setPinned(pinnedByProject.get(scope) ?? []);
      const onChange = (changedScope: string, nextList: readonly string[]) => {
        if (alive && changedScope === scope) setPinned(nextList);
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
    snapshot: ProjectDiagnosticsSnapshot;
    listeners: Set<(snap: ProjectDiagnosticsSnapshot) => void>;
    unsubscribe: (() => void) | null;
    disposed: boolean;
  }

  const diagChannels = new Map<string, ProjectDiagChannel>();

  function getOrCreateDiagChannel(projectId: string): ProjectDiagChannel {
    const existing = diagChannels.get(projectId);
    if (existing) return existing;

    const channel: ProjectDiagChannel = {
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
              ? channel.snapshot.diagnostics.filter((item) => pushedPaths.has(item.path))
              : [];
          const freshFromList =
            pushedPaths.size > 0
              ? res.data.diagnostics.filter((item) => !pushedPaths.has(item.path))
              : res.data.diagnostics;
          channel.snapshot = {
            diagnostics: [...freshFromList, ...preserved],
            truncated: Boolean(res.data.truncated),
          };
          for (const listener of channel.listeners) listener(channel.snapshot);
        })
        .catch(() => undefined);

      channel.unsubscribe = diagApi.onDidChange(
        (event) => {
          if (channel.disposed) return;
          pushedPaths.add(event.path);
          channel.snapshot = {
            diagnostics: mergeFileDiagnostics(
              channel.snapshot.diagnostics,
              event.path,
              event.diagnostics,
            ),
            truncated: channel.snapshot.truncated,
          };
          for (const listener of channel.listeners) listener(channel.snapshot);
        },
        { projectId },
      );
    }

    return channel;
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
    const [snapshot, setSnapshot] = useState<ProjectDiagnosticsSnapshot>(() =>
      projectId ? (diagChannels.get(projectId)?.snapshot ?? EMPTY_DIAGNOSTICS) : EMPTY_DIAGNOSTICS,
    );

    useEffect(() => {
      if (!projectId) {
        setSnapshot(EMPTY_DIAGNOSTICS);
        return;
      }
      const channel = getOrCreateDiagChannel(projectId);
      setSnapshot(channel.snapshot);
      const listener = (next: ProjectDiagnosticsSnapshot) => setSnapshot(next);
      channel.listeners.add(listener);
      return () => {
        channel.listeners.delete(listener);
        releaseDiagChannelIfIdle(projectId);
      };
    }, [projectId]);

    return snapshot;
  }

  /* ── Shared Project-Scoped Multi-Tab Editor Store ── */
  const tabsByProject = new Map<string, EditorTabsState>();
  const tabsListeners = new Set<(changedScope: string, next: EditorTabsState) => void>();

  function getTabsState(projectId: string | null): EditorTabsState {
    return tabsByProject.get(scopeKey(projectId)) ?? EMPTY_EDITOR_TABS_STATE;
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
  }

  function useEditorTabs(projectId: string | null): EditorTabsActions {
    const scope = scopeKey(projectId);
    const [state, setState] = useState<EditorTabsState>(() => getTabsState(projectId));

    useEffect(() => {
      let alive = true;
      setState(getTabsState(projectId));
      const listener = (changedScope: string, next: EditorTabsState) => {
        if (alive && changedScope === scope) setState(next);
      };
      tabsListeners.add(listener);
      return () => {
        alive = false;
        tabsListeners.delete(listener);
      };
    }, [projectId, scope]);

    return useMemo<EditorTabsActions>(
      () => ({
        state,
        openTab: (filePath, revealLine, revealColumn) =>
          updateTabsState(projectId, (prev) =>
            openOrActivateTab(prev, filePath, revealLine, revealColumn),
          ),
        setActiveTab: (filePath) =>
          updateTabsState(projectId, (prev) => openOrActivateTab(prev, filePath)),
        markLoaded: (filePath, content, options) =>
          updateTabsState(projectId, (prev) => markTabLoaded(prev, filePath, content, options)),
        updateStat: (filePath, options) =>
          updateTabsState(projectId, (prev) => updateTabStat(prev, filePath, options)),
        updateDraft: (filePath, nextDraft) =>
          updateTabsState(projectId, (prev) => updateTabDraft(prev, filePath, nextDraft)),
        markSaved: (filePath, savedContent, options) =>
          updateTabsState(projectId, (prev) => markTabSaved(prev, filePath, savedContent, options)),
        closeTab: (filePath) =>
          updateTabsState(projectId, (prev) => closeEditorTab(prev, filePath)),
        closeOtherTabs: (keepPath) =>
          updateTabsState(projectId, (prev) => closeOtherTabs(prev, keepPath)),
        closeCleanTabs: () =>
          updateTabsState(projectId, (prev) => closeCleanTabs(prev)),
      }),
      [projectId, state],
    );
  }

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
          ...(highlightLine ? { highlightLine } : {}),
          ...(highlightColumn ? { highlightColumn } : {}),
        },
      });
    },
    openDiffSurface(filePath?: string) {
      sdk.ui.openSurface({
        surfaceId: 'diff-viewer',
        resourceKey: 'git-inspector',
        title: 'Git Inspector',
        params: filePath ? { path: filePath } : {},
      });
    },
    openSearchSurface() {
      sdk.ui.openSurface({
        surfaceId: 'workspace-search',
        resourceKey: 'workspace-search',
        title: 'Code Search',
      });
    },
    usePinnedFiles,
    useProjectDiagnostics,
    useEditorTabs,
  };

  const renderFileTree = (props: PluginSlotRenderProps) => (
    <FileTreeSidebar {...props} sdk={sdk} actions={actions} />
  );

  const renderBranchStatus = (props: PluginSlotRenderProps) => (
    <BranchStatusBar {...props} sdk={sdk} actions={actions} />
  );

  const renderCodeViewer = (props: PluginSurfaceRenderProps) => (
    <CodeViewerSurface {...props} sdk={sdk} actions={actions} />
  );

  const renderDiffViewer = (props: PluginSurfaceRenderProps) => (
    <GitInspectorSurface {...props} sdk={sdk} actions={actions} />
  );

  const renderWorkspaceSearch = (props: PluginSurfaceRenderProps) => (
    <WorkspaceSearchSurface {...props} sdk={sdk} actions={actions} />
  );

  cleanupDisposables.push(
    sdk.ui.registerSlot({
      id: 'file-tree',
      slot: 'sidebar-section',
      title: 'Code Explorer',
      order: 20,
      render: renderFileTree,
    }),
    sdk.ui.registerSlot({
      id: 'branch-status',
      slot: 'status-bar',
      order: 30,
      render: renderBranchStatus,
    }),
    sdk.ui.registerSurface({
      id: 'code-viewer',
      title: 'Code Editor',
      singleton: true,
      render: renderCodeViewer,
    }),
    sdk.ui.registerSurface({
      id: 'diff-viewer',
      title: 'Git Inspector',
      render: renderDiffViewer,
    }),
    sdk.ui.registerSurface({
      id: 'workspace-search',
      title: 'Code Search',
      singleton: true,
      render: renderWorkspaceSearch,
    }),
    sdk.ui.registerCommand({
      id: 'open-diff',
      title: 'Code Explorer: Open Git Inspector',
      run: () => actions.openDiffSurface(''),
    }),
    sdk.ui.registerCommand({
      id: 'open-search',
      title: 'Code Explorer: Search in Workspace',
      run: () => actions.openSearchSurface(),
    }),
  );
}

export function deactivate(): void {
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
