/**
 * @file WorkspaceSearchSurface 的状态管理、双引擎搜索/替换调度与键盘交互 Hook。
 * @implementation 从 WorkspaceSearchSurface 拆离副作用与回调逻辑，保留 syncTextareaHeight 高度同步、AST 重写防抖、脏标签保护、请求竞态取消与快捷键聚焦订阅。
 * @updated 2026-12-29T23:45:00-08:00
 */
import type { FormEvent, KeyboardEvent as ReactKeyboardEvent } from 'react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { AtelierHostSDK } from '@atelier/plugin-sdk';
import { usePluginI18n } from '../i18n';
import { focusMonacoEditorInput, resolveListNavigationKey } from '../keyboard-navigation';
import {
  detectRegexMisuseInAstPattern,
  inferAstSearchLanguageFromPath,
  isOverlyBroadAstPatternClient,
  type AstSearchPreset,
} from '../search/ast-search-helpers';
import { type PendingReplaceAll } from '../search/ReplaceAllConfirmBanner';
import { runEngineSearch } from '../search/search-engine-runner';
import { syncTextareaHeight } from '../search/SearchInputControls';
import type { CodeExplorerActions } from '../types';
import {
  buildFlatMatchIndexMap,
  computeIsSearchResultStale,
  flattenGroupedMatches,
  groupSearchMatches,
} from './search-view-helpers';
import { useWorkspaceReplace } from './useWorkspaceReplace';

export interface UseWorkspaceSearchControllerOptions {
  readonly projectId: string | null;
  readonly sdk: AtelierHostSDK;
  readonly actions: CodeExplorerActions;
}

export function useWorkspaceSearchController({
  projectId,
  sdk,
  actions,
}: UseWorkspaceSearchControllerOptions) {
  const { t } = usePluginI18n();
  const searchPanel = actions.useWorkspaceSearch(projectId);
  const editorTabs = actions.useEditorTabs(projectId);
  const {
    engine,
    astLanguage,
    astLanguageAuto,
    astDeleteMatch,
    query,
    replaceQuery,
    caseSensitive,
    wholeWord,
    useRegex,
    includePattern,
    excludePattern,
    showReplace,
    showFilters,
    executedParams,
    result,
    error,
  } = searchPanel.state;
  const isAstEngine = engine === 'ast';
  const [loading, setLoading] = useState(false);
  const [replacing, setReplacing] = useState(false);
  const [pendingReplaceAll, setPendingReplaceAll] = useState<PendingReplaceAll | null>(null);
  const [replaceSummary, setReplaceSummary] = useState('');
  const [activeMatchIndex, setActiveMatchIndex] = useState(-1);
  const [astRuleModalOpen, setAstRuleModalOpen] = useState(false);
  const searchGenRef = useRef(0);
  const astAbortRef = useRef<AbortController | null>(null);
  const lastEngineRef = useRef(engine);
  const searchInputRef = useRef<HTMLTextAreaElement | null>(null);
  const replaceInputRef = useRef<HTMLTextAreaElement | null>(null);
  const resultsRef = useRef<HTMLDivElement | null>(null);
  const queryRef = useRef(query);
  queryRef.current = query;
  const confirmCancelRef = useRef<HTMLButtonElement | null>(null);
  const editorTabsRef = useRef(editorTabs);
  editorTabsRef.current = editorTabs;

  useEffect(() => {
    searchGenRef.current += 1;
    astAbortRef.current?.abort();
    setLoading(false);
    setReplacing(false);
    setPendingReplaceAll(null);
    setReplaceSummary('');
    setAstRuleModalOpen(false);
    return () => {
      searchGenRef.current += 1;
      astAbortRef.current?.abort();
    };
  }, [projectId]);

  const activeEditorPath = editorTabs.state.activePath;
  useEffect(() => {
    if (!astLanguageAuto || !activeEditorPath) return;
    const inferred = inferAstSearchLanguageFromPath(activeEditorPath);
    if (inferred !== astLanguage) {
      searchPanel.setAstLanguage(inferred, true);
    }
  }, [activeEditorPath, astLanguage, astLanguageAuto, searchPanel]);

  const dirtyTabSet = useMemo(() => {
    const set = new Set<string>();
    for (const tab of editorTabs.state.tabs) {
      if (tab.isDirty) set.add(tab.path);
    }
    return set;
  }, [editorTabs.state.tabs]);

  const isResultStale = computeIsSearchResultStale({
    result,
    executedParams,
    engine,
    isAstEngine,
    query,
    replaceQuery,
    includePattern,
    excludePattern,
    astLanguage,
    astDeleteMatch,
    showReplace,
    caseSensitive,
    wholeWord,
    useRegex,
  });

  useEffect(() => {
    if (isResultStale && pendingReplaceAll) setPendingReplaceAll(null);
  }, [isResultStale, pendingReplaceAll]);

  useEffect(() => {
    syncTextareaHeight(searchInputRef.current);
  }, [query]);

  useEffect(() => {
    if (showReplace) syncTextareaHeight(replaceInputRef.current);
  }, [replaceQuery, showReplace]);

  useEffect(() => {
    if (!pendingReplaceAll) return;
    requestAnimationFrame(() => confirmCancelRef.current?.focus());
  }, [pendingReplaceAll]);

  const executeSearch = useCallback(
    async (
      explicitQuery?: string,
      overrides?: { readonly replace?: string; readonly deleteMatch?: boolean },
    ) => {
      const q = (explicitQuery ?? query).trim();
      if (!q) return;
      if (isAstEngine) {
        if (!projectId) return;
        if (isOverlyBroadAstPatternClient(q)) {
          searchPanel.setError(t('search.astBroadPattern'));
          return;
        }
      }
      const gen = ++searchGenRef.current;
      astAbortRef.current?.abort();
      const controller = isAstEngine ? new AbortController() : null;
      astAbortRef.current = controller;
      setLoading(true);
      setPendingReplaceAll(null);
      searchPanel.setError('');
      try {
        const out = await runEngineSearch({
          engine,
          projectId,
          sdk,
          query: q,
          showReplace,
          replaceQuery: overrides?.replace ?? replaceQuery,
          astLanguage,
          astDeleteMatch: overrides?.deleteMatch ?? astDeleteMatch,
          caseSensitive,
          wholeWord,
          useRegex,
          includePattern,
          excludePattern,
          signal: controller?.signal,
        });
        if (searchGenRef.current !== gen || controller?.signal.aborted) return;
        searchPanel.setResult(out.result, out.executedParams);
      } catch (err) {
        if (searchGenRef.current !== gen || controller?.signal.aborted) return;
        searchPanel.setError(err instanceof Error ? err.message : String(err));
      } finally {
        if (searchGenRef.current === gen) setLoading(false);
      }
    },
    [
      astDeleteMatch,
      astLanguage,
      caseSensitive,
      engine,
      excludePattern,
      includePattern,
      isAstEngine,
      projectId,
      query,
      replaceQuery,
      sdk,
      searchPanel,
      showReplace,
      t,
      useRegex,
      wholeWord,
    ],
  );

  useEffect(() => {
    if (lastEngineRef.current === engine) return;
    lastEngineRef.current = engine;
    setActiveMatchIndex(-1);
    if (query.trim()) void executeSearch(query);
  }, [engine, executeSearch, query]);

  // Debounce AST rewrite preview refresh when replaceQuery or delete mode changes.
  useEffect(() => {
    if (!isAstEngine || !showReplace || !result || !executedParams) return;
    if ((executedParams.engine ?? 'text') !== 'ast') return;
    if (
      executedParams.query !== query.trim() ||
      executedParams.astLanguage !== astLanguage ||
      executedParams.includePattern !== includePattern.trim() ||
      executedParams.excludePattern !== excludePattern.trim()
    ) {
      return;
    }
    const targetReplace = astDeleteMatch ? '' : replaceQuery;
    if (
      (executedParams.astReplaceQuery ?? '') === targetReplace &&
      Boolean(executedParams.astDeleteMatch) === astDeleteMatch
    ) {
      return;
    }
    const timer = window.setTimeout(() => void executeSearch(), 260);
    return () => window.clearTimeout(timer);
  }, [
    astDeleteMatch,
    astLanguage,
    executeSearch,
    excludePattern,
    executedParams,
    includePattern,
    isAstEngine,
    query,
    replaceQuery,
    result,
    showReplace,
  ]);

  const runSearch = (e?: FormEvent) => {
    e?.preventDefault();
    setReplaceSummary('');
    void executeSearch();
  };

  const grouped = useMemo(() => groupSearchMatches(result), [result]);
  const flatMatches = useMemo(() => flattenGroupedMatches(grouped), [grouped]);
  const flatMatchIndexByKey = useMemo(() => buildFlatMatchIndexMap(flatMatches), [flatMatches]);

  useEffect(() => {
    setActiveMatchIndex(-1);
  }, [result, projectId]);

  useEffect(() => {
    return actions.subscribeFocusSearch((opts) => {
      const input = searchInputRef.current;
      if (!input || input.offsetParent === null) return;
      if (opts?.showReplace) {
        searchPanel.setShowReplace(true);
        setPendingReplaceAll(null);
        if (queryRef.current.trim()) {
          requestAnimationFrame(() => {
            const rep = replaceInputRef.current;
            if (rep && rep.offsetParent !== null) {
              rep.focus();
              rep.select();
            } else {
              input.focus();
              input.select();
            }
          });
          return;
        }
      }
      input.focus();
      input.select();
    });
  }, [actions, searchPanel]);

  useEffect(() => {
    if (activeMatchIndex < 0 || !resultsRef.current) return;
    resultsRef.current
      .querySelector<HTMLElement>('[data-active="true"]')
      ?.scrollIntoView({ block: 'nearest' });
  }, [activeMatchIndex]);

  const handleSearchKeyDown = useCallback(
    (event: ReactKeyboardEvent<HTMLElement>, fromInput: boolean) => {
      if (pendingReplaceAll) return;
      if (fromInput && event.key === 'Enter') {
        if (event.shiftKey || event.altKey || event.ctrlKey || event.metaKey) return;
        if (activeMatchIndex < 0) {
          event.preventDefault();
          setReplaceSummary('');
          void executeSearch();
          return;
        }
      }
      if (
        fromInput &&
        activeMatchIndex < 0 &&
        (event.key === 'ArrowUp' || event.key === 'ArrowDown') &&
        queryRef.current.includes('\n')
      ) {
        return;
      }
      const nav = resolveListNavigationKey(event.key, activeMatchIndex, flatMatches.length);
      if (nav.action === 'move') {
        event.preventDefault();
        setActiveMatchIndex(nav.nextIndex);
      } else if (nav.action === 'select') {
        const match = flatMatches[nav.nextIndex];
        if (match) {
          event.preventDefault();
          actions.openFileSurface(match.path, match.line, match.column, projectId);
        }
      } else if (nav.action === 'escape') {
        event.preventDefault();
        if (activeMatchIndex >= 0) {
          setActiveMatchIndex(-1);
          searchInputRef.current?.focus();
        } else {
          focusMonacoEditorInput();
        }
      }
    },
    [actions, activeMatchIndex, executeSearch, flatMatches, pendingReplaceAll, projectId],
  );

  const {
    performReplace,
    handleRequestReplaceAll,
    handleReplaceSingleFile,
    handleReplaceSingleMatch,
  } = useWorkspaceReplace({
    engine,
    projectId,
    sdk,
    query,
    showReplace,
    replaceQuery,
    astLanguage,
    astDeleteMatch,
    caseSensitive,
    wholeWord,
    useRegex,
    includePattern,
    excludePattern,
    replacing,
    grouped,
    dirtyTabSet,
    result,
    searchPanel,
    editorTabsRef,
    searchGenRef,
    astAbortRef,
    setReplacing,
    setPendingReplaceAll,
    setReplaceSummary,
  });

  const handleApplyAstPreset = (preset: AstSearchPreset) => {
    setActiveMatchIndex(-1);
    setReplaceSummary('');
    searchPanel.setQuery(preset.pattern);
    searchPanel.setReplaceQuery(preset.replace);
    searchPanel.setAstDeleteMatch(false);
    if (preset.replace && !showReplace) searchPanel.setShowReplace(true);
    void executeSearch(preset.pattern, { replace: preset.replace, deleteMatch: false });
  };

  const handleSwitchEngine = (
    nextEngine: 'text' | 'ast',
    opts?: { carryQuery?: string; enableRegex?: boolean },
  ) => {
    astAbortRef.current?.abort();
    setPendingReplaceAll(null);
    setReplaceSummary('');
    searchPanel.setEngine(nextEngine, opts);
  };

  const hasActiveFilters = Boolean(includePattern.trim() || excludePattern.trim());
  const totalMatches = result?.matches?.length ?? 0;
  const showRegexMisuseHint = isAstEngine && detectRegexMisuseInAstPattern(query);
  const firstMatchedItem = flatMatches[0] ?? null;

  return {
    t,
    searchPanel,
    engine,
    astLanguage,
    astLanguageAuto,
    astDeleteMatch,
    query,
    replaceQuery,
    caseSensitive,
    wholeWord,
    useRegex,
    includePattern,
    excludePattern,
    showReplace,
    showFilters,
    result,
    error,
    isAstEngine,
    loading,
    replacing,
    pendingReplaceAll,
    setPendingReplaceAll,
    replaceSummary,
    setReplaceSummary,
    activeMatchIndex,
    setActiveMatchIndex,
    astRuleModalOpen,
    setAstRuleModalOpen,
    searchInputRef,
    replaceInputRef,
    resultsRef,
    confirmCancelRef,
    dirtyTabSet,
    isResultStale,
    grouped,
    flatMatchIndexByKey,
    hasActiveFilters,
    totalMatches,
    showRegexMisuseHint,
    firstMatchedItem,
    runSearch,
    handleSearchKeyDown,
    performReplace,
    handleRequestReplaceAll,
    handleReplaceSingleFile,
    handleReplaceSingleMatch,
    handleApplyAstPreset,
    handleSwitchEngine,
  };
}
