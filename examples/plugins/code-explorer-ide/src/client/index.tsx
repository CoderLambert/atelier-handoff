import { useCallback, useEffect, useState } from 'react';
import type {
  AtelierHostSDK,
  PluginSlotRenderProps,
  PluginSurfaceRenderProps,
} from '@atelier/plugin-sdk';
import stylesText from './styles.css';
import { BranchStatusBar } from './BranchStatusBar';
import { CodeViewerSurface } from './CodeViewerSurface';
import { FileTreeSidebar } from './FileTreeSidebar';
import { GitInspectorSurface } from './GitInspectorSurface';
import { WorkspaceSearchSurface } from './WorkspaceSearchSurface';
import {
  basename,
  PINNED_STORAGE_KEY,
  PLUGIN_ID,
  scopeKey,
  STYLE_ATTR,
  type CodeExplorerActions,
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

  const actions: CodeExplorerActions = {
    openFileSurface(filePath: string, highlightLine?: number, highlightColumn?: number) {
      sdk.ui.openSurface({
        surfaceId: 'code-viewer',
        resourceKey: filePath,
        title: basename(filePath),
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
      title: 'Code Preview',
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
