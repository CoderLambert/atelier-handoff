/**
 * @file 管理 Code Explorer IDE 置顶文件（Pinned）、引用面板（References）与工作区搜索（Workspace Search）共享状态。
 * @implementation 按 projectId 作用域隔离持久化与内存状态，向侧边栏、底部面板与搜索视图提供统一 React Hooks。
 * @updated 2026-12-26T19:15:00-08:00
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { AstSearchLanguage, AtelierHostSDK } from '@atelier/plugin-sdk';
import { ProjectScopedStore } from '../project-scoped-store';
import { switchSearchEngineState } from '../search/ast-search-helpers';
import {
  PINNED_STORAGE_KEY,
  scopeKey,
  type BottomDrawerTab,
  type ReferencesPanelActions,
  type ReferencesQueryState,
  type SearchEngineMode,
  type SwitchSearchEngineOptions,
  type WorkspaceSearchActions,
  type WorkspaceSearchState,
} from '../types';

interface ProjectReferencesPanelState {
  readonly activeTab: BottomDrawerTab;
  readonly referencesState: ReferencesQueryState | null;
}

const EMPTY_REFERENCES_PANEL: ProjectReferencesPanelState = {
  activeTab: 'problems',
  referencesState: null,
};

const EMPTY_WORKSPACE_SEARCH: WorkspaceSearchState = {
  engine: 'text',
  astLanguage: 'ts-tsx',
  astLanguageAuto: true,
  astDeleteMatch: false,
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

export interface WorkspacePanelsRuntime {
  readonly usePinnedFiles: (
    projectId: string | null,
  ) => readonly [readonly string[], (filePath: string) => void];
  readonly updatePinnedList: (
    projectId: string | null,
    updater: (prev: readonly string[]) => readonly string[],
  ) => Promise<void>;
  readonly useReferencesPanel: (projectId: string | null) => ReferencesPanelActions;
  readonly useWorkspaceSearch: (projectId: string | null) => WorkspaceSearchActions;
  readonly dispose: () => void;
}

export function createWorkspacePanelsRuntime(sdk: AtelierHostSDK): WorkspacePanelsRuntime {
  const refsStore = new ProjectScopedStore<ProjectReferencesPanelState>(EMPTY_REFERENCES_PANEL);
  const searchStore = new ProjectScopedStore<WorkspaceSearchState>(EMPTY_WORKSPACE_SEARCH);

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

    const setEngine = useCallback(
      (engine: SearchEngineMode, options?: SwitchSearchEngineOptions) => {
        searchStore.update(projectId, (prev) => switchSearchEngineState(prev, engine, options));
      },
      [projectId],
    );

    const setAstLanguage = useCallback(
      (astLanguage: AstSearchLanguage, auto = false) => {
        searchStore.update(projectId, (prev) =>
          prev.astLanguage === astLanguage && prev.astLanguageAuto === auto
            ? prev
            : { ...prev, astLanguage, astLanguageAuto: auto },
        );
      },
      [projectId],
    );

    const setAstDeleteMatch = useCallback(
      (astDeleteMatch: boolean) => {
        searchStore.update(projectId, (prev) =>
          prev.astDeleteMatch === astDeleteMatch ? prev : { ...prev, astDeleteMatch },
        );
      },
      [projectId],
    );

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
        setEngine,
        setAstLanguage,
        setAstDeleteMatch,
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
        setEngine,
        setAstLanguage,
        setAstDeleteMatch,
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

  return {
    usePinnedFiles,
    updatePinnedList,
    useReferencesPanel,
    useWorkspaceSearch,
    dispose() {
      pinnedByProject.clear();
      pinnedListeners.clear();
      refsStore.clear();
      searchStore.clear();
    },
  };
}
