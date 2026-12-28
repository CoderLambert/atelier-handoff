/**
 * @file Code Explorer IDE 工作区双引擎（文本 / AST 结构）全局搜索与安全替换视图（同时适配 ide-sidebar 与 ide-main 槽位）。
 * @implementation 复用统一快捷键、结果树与脏标签保护，支持文本正则/全词与 ast-grep 结构化搜索、真实重写预览、单条/单文件/全量安全替换及一键存为项目 AST 规则。
 * @updated 2026-12-27T20:32:00-08:00
 */
import type { FormEvent, KeyboardEvent as ReactKeyboardEvent } from 'react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { AtelierHostSDK } from '@atelier/plugin-sdk';
import {
  ChevronDown,
  ChevronRight,
  Filter,
  ReplaceAll,
  Search,
  Trash2,
} from 'lucide-react';
import { AstRulesModal } from './ast-rules/AstRulesModal';
import { usePluginI18n } from './i18n';
import { focusMonacoEditorInput, resolveListNavigationKey } from './keyboard-navigation';
import {
  AstLanguagePicker,
  AstRegexMisuseHint,
  AstSearchPresetsBar,
  SaveAsAstRuleButton,
  SearchEngineSwitch,
} from './search/AstSearchControls';
import {
  buildAstRuleDraftFromSearch,
  detectRegexMisuseInAstPattern,
  inferAstSearchLanguageFromPath,
  isOverlyBroadAstPatternClient,
  type AstSearchPreset,
} from './search/ast-search-helpers';
import { runEngineReplace, runEngineSearch } from './search/search-engine-runner';
import { ReplaceAllConfirmBanner, type PendingReplaceAll } from './search/ReplaceAllConfirmBanner';
import { SearchResultsTree } from './search/SearchResultsTree';
import { basename, PLUGIN_ID, type CodeExplorerActions, type SearchMatch } from './types';

export interface WorkspaceSearchSurfaceProps {
  readonly projectId: string | null;
  readonly sdk: AtelierHostSDK;
  readonly actions: CodeExplorerActions;
  readonly variant?: 'sidebar' | 'surface';
}

const MAX_SEARCH_TEXTAREA_HEIGHT = 112;

function syncTextareaHeight(el: HTMLTextAreaElement | null): void {
  if (!el) return;
  el.style.height = 'auto';
  el.style.height = `${Math.min(el.scrollHeight, MAX_SEARCH_TEXTAREA_HEIGHT)}px`;
}

export function WorkspaceSearchSurface({
  projectId,
  sdk,
  actions,
  variant = 'surface',
}: WorkspaceSearchSurfaceProps) {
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

  const isResultStale = Boolean(
    result &&
      executedParams &&
      ((executedParams.engine ?? 'text') !== engine ||
        executedParams.query !== query.trim() ||
        executedParams.includePattern !== includePattern.trim() ||
        executedParams.excludePattern !== excludePattern.trim() ||
        (isAstEngine
          ? executedParams.astLanguage !== astLanguage ||
            (showReplace &&
              ((executedParams.astReplaceQuery ?? '') !== (astDeleteMatch ? '' : replaceQuery) ||
                Boolean(executedParams.astDeleteMatch) !== astDeleteMatch))
          : executedParams.caseSensitive !== caseSensitive ||
            executedParams.wholeWord !== wholeWord ||
            executedParams.useRegex !== useRegex)),
  );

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

  const grouped = useMemo(() => {
    const map = new Map<string, SearchMatch[]>();
    const matches = Array.isArray(result?.matches) ? result.matches : [];
    for (const m of matches) {
      const list = map.get(m.path) ?? [];
      list.push(m);
      map.set(m.path, list);
    }
    return [...map.entries()];
  }, [result]);

  const flatMatches = useMemo(() => {
    const out: SearchMatch[] = [];
    for (const [, list] of grouped) {
      for (const m of list) out.push(m);
    }
    return out;
  }, [grouped]);

  const flatMatchIndexByKey = useMemo(() => {
    const map = new Map<string, number>();
    flatMatches.forEach((m, idx) => map.set(`${m.path}:${m.line}:${m.column}`, idx));
    return map;
  }, [flatMatches]);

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

  const performReplace = useCallback(
    async (options: {
      readonly paths: readonly string[];
      readonly skipPaths?: readonly string[];
      readonly singleMatch?: {
        readonly line: number;
        readonly column: number;
        readonly endLine?: number;
        readonly endColumn?: number;
        readonly expectedText?: string;
      };
    }) => {
      const q = query.trim();
      if (!q || replacing || options.paths.length === 0) return;

      const liveDirtySet = new Set(
        editorTabsRef.current.state.tabs.filter((tab) => tab.isDirty).map((tab) => tab.path),
      );
      const liveSkip = new Set(options.skipPaths ?? []);
      const livePaths: string[] = [];
      for (const p of options.paths) {
        if (liveDirtySet.has(p)) liveSkip.add(p);
        else livePaths.push(p);
      }
      if (livePaths.length === 0) {
        const msg = t('search.skippedAllDirty');
        setPendingReplaceAll(null);
        setReplaceSummary(msg);
        sdk.ui.toast({ message: msg, tone: 'warning', durationMs: 2800 });
        return;
      }

      const gen = ++searchGenRef.current;
      astAbortRef.current?.abort();
      setReplacing(true);
      setPendingReplaceAll(null);
      searchPanel.setError('');
      try {
        const out = await runEngineReplace({
          engine,
          projectId,
          sdk,
          query: q,
          showReplace,
          replaceQuery,
          astLanguage,
          astDeleteMatch,
          caseSensitive,
          wholeWord,
          useRegex,
          includePattern,
          excludePattern,
          livePaths,
          liveSkip,
          getLiveEditorTabs: () => editorTabsRef.current,
          singleMatch: options.singleMatch,
          t,
        });
        if (searchGenRef.current !== gen) return;
        setReplaceSummary(out.summaryMessage);
        sdk.ui.toast({
          message: out.summaryMessage,
          tone: out.toastTone,
          durationMs: out.toastDurationMs,
        });
        searchPanel.setResult(out.refreshed.result, out.refreshed.executedParams);
      } catch (err) {
        if (searchGenRef.current !== gen) return;
        const message = err instanceof Error ? err.message : String(err);
        searchPanel.setError(message);
        sdk.ui.toast({ message, tone: 'error', durationMs: 3200 });
      } finally {
        if (searchGenRef.current === gen) setReplacing(false);
      }
    },
    [
      astDeleteMatch,
      astLanguage,
      caseSensitive,
      engine,
      excludePattern,
      includePattern,
      projectId,
      query,
      replaceQuery,
      replacing,
      sdk,
      searchPanel,
      showReplace,
      t,
      useRegex,
      wholeWord,
    ],
  );

  const handleRequestReplaceAll = () => {
    if (grouped.length === 0 || !query.trim() || replacing) return;
    const eligiblePaths: string[] = [];
    const dirtyPaths: string[] = [];
    let eligibleMatchCount = 0;
    for (const [filePath, list] of grouped) {
      if (dirtyTabSet.has(filePath)) dirtyPaths.push(filePath);
      else {
        eligiblePaths.push(filePath);
        eligibleMatchCount += list.length;
      }
    }
    setPendingReplaceAll({
      eligiblePaths,
      dirtyPaths,
      eligibleMatchCount,
      truncated: Boolean(result?.truncated),
      truncatedReason: result?.truncatedReason ?? null,
    });
  };

  const handleReplaceSingleFile = (filePath: string) => {
    if (dirtyTabSet.has(filePath)) {
      const msg = t('search.skippedSingleDirty', { name: basename(filePath) });
      setReplaceSummary(msg);
      sdk.ui.toast({ message: msg, tone: 'warning', durationMs: 2800 });
      return;
    }
    void performReplace({ paths: [filePath] });
  };

  const handleReplaceSingleMatch = (match: SearchMatch) => {
    if (dirtyTabSet.has(match.path)) {
      const msg = t('search.skippedSingleDirty', { name: basename(match.path) });
      setReplaceSummary(msg);
      sdk.ui.toast({ message: msg, tone: 'warning', durationMs: 2800 });
      return;
    }
    void performReplace({
      paths: [match.path],
      singleMatch: {
        line: match.line,
        column: match.column,
        endLine: match.endLine,
        endColumn: match.endColumn,
        expectedText: match.matchText,
      },
    });
  };

  const handleApplyAstPreset = (preset: AstSearchPreset) => {
    setActiveMatchIndex(-1);
    setReplaceSummary('');
    searchPanel.setQuery(preset.pattern);
    searchPanel.setReplaceQuery(preset.replace);
    searchPanel.setAstDeleteMatch(false);
    if (preset.replace && !showReplace) searchPanel.setShowReplace(true);
    void executeSearch(preset.pattern, { replace: preset.replace, deleteMatch: false });
  };

  const hasActiveFilters = Boolean(includePattern.trim() || excludePattern.trim());
  const totalMatches = result?.matches?.length ?? 0;
  const showRegexMisuseHint = isAstEngine && detectRegexMisuseInAstPattern(query);
  const firstMatchedItem = flatMatches[0] ?? null;

  return (
    <div
      data-plugin-id={PLUGIN_ID}
      className={variant === 'sidebar' ? 'ce-surface ce-surface--sidebar-search' : 'ce-surface'}
    >
      <SearchEngineSwitch
        engine={engine}
        onChange={(nextEngine) => {
          astAbortRef.current?.abort();
          setPendingReplaceAll(null);
          setReplaceSummary('');
          searchPanel.setEngine(nextEngine);
        }}
      />

      <form className="ce-search-form" onSubmit={runSearch}>
        <div className="ce-search-row">
          <button
            type="button"
            className="ce-icon-btn ce-search-toggle-replace"
            aria-expanded={showReplace}
            aria-label={t('search.toggleReplace')}
            title={t('search.toggleReplace')}
            onClick={() => {
              searchPanel.setShowReplace(!showReplace);
              setPendingReplaceAll(null);
            }}
          >
            {showReplace ? (
              <ChevronDown size={13} aria-hidden="true" />
            ) : (
              <ChevronRight size={13} aria-hidden="true" />
            )}
          </button>
          <textarea
            ref={searchInputRef}
            rows={1}
            className="ce-input ce-input--search ce-input--multiline"
            value={query}
            onChange={(e) => {
              setActiveMatchIndex(-1);
              searchPanel.setQuery(e.target.value);
            }}
            onKeyDown={(e) => handleSearchKeyDown(e, true)}
            placeholder={isAstEngine ? t('search.astPlaceholder') : t('search.placeholder')}
            aria-label={isAstEngine ? t('search.astPlaceholder') : t('search.placeholder')}
            aria-activedescendant={
              activeMatchIndex >= 0 ? `ce-search-match-${activeMatchIndex}` : undefined
            }
            spellCheck={false}
          />
        </div>

        {showReplace && (
          <div className="ce-search-row ce-search-row--replace">
            <textarea
              ref={replaceInputRef}
              rows={1}
              className="ce-input ce-input--replace ce-input--multiline"
              value={astDeleteMatch && isAstEngine ? '' : replaceQuery}
              disabled={isAstEngine && astDeleteMatch}
              onChange={(e) => {
                if (astDeleteMatch) searchPanel.setAstDeleteMatch(false);
                searchPanel.setReplaceQuery(e.target.value);
              }}
              placeholder={
                isAstEngine
                  ? astDeleteMatch
                    ? t('search.astDeleteNode')
                    : t('search.astReplacePlaceholder')
                  : t('search.replacePlaceholder')
              }
              aria-label={
                isAstEngine ? t('search.astReplacePlaceholder') : t('search.replacePlaceholder')
              }
              spellCheck={false}
            />
            {isAstEngine && (
              <button
                type="button"
                className="ce-btn ce-btn-outline ce-search-flag-btn"
                data-active={astDeleteMatch}
                aria-pressed={astDeleteMatch}
                title={t('search.astDeleteNodeTitle')}
                aria-label={t('search.astDeleteNode')}
                onClick={() => searchPanel.setAstDeleteMatch(!astDeleteMatch)}
              >
                <Trash2 size={11} aria-hidden="true" />
              </button>
            )}
            <button
              type="button"
              className="ce-btn ce-btn-outline ce-search-replace-all-btn"
              disabled={
                replacing || loading || grouped.length === 0 || !query.trim() || isResultStale
              }
              onClick={handleRequestReplaceAll}
              title={isResultStale ? t('search.replaceStaleTitle') : t('search.replaceAllTitle')}
            >
              <ReplaceAll size={12} aria-hidden="true" />
              <span>{t('search.replaceAll')}</span>
            </button>
          </div>
        )}

        {showRegexMisuseHint && (
          <AstRegexMisuseHint
            onSwitchToRegex={() => {
              searchPanel.setEngine('text');
              searchPanel.setUseRegex(true);
            }}
          />
        )}

        <div className="ce-search-controls">
          <div className="ce-search-flags">
            {isAstEngine ? (
              <AstLanguagePicker
                language={astLanguage}
                isAuto={astLanguageAuto}
                onChange={(lang) => searchPanel.setAstLanguage(lang, false)}
              />
            ) : (
              <>
                <button
                  type="button"
                  className="ce-btn ce-btn-outline ce-search-flag-btn"
                  data-active={caseSensitive}
                  aria-pressed={caseSensitive}
                  onClick={() => searchPanel.setCaseSensitive(!caseSensitive)}
                  title={t('search.caseSensitive')}
                >
                  Aa
                </button>
                <button
                  type="button"
                  className="ce-btn ce-btn-outline ce-search-flag-btn"
                  data-active={wholeWord}
                  aria-pressed={wholeWord}
                  onClick={() => searchPanel.setWholeWord(!wholeWord)}
                  title={t('search.wholeWord')}
                >
                  <span className="ce-search-word-glyph">ab</span>
                </button>
                <button
                  type="button"
                  className="ce-btn ce-btn-outline ce-search-flag-btn"
                  data-active={useRegex}
                  aria-pressed={useRegex}
                  onClick={() => searchPanel.setUseRegex(!useRegex)}
                  title={t('search.regex')}
                >
                  .*
                </button>
              </>
            )}
            <button
              type="button"
              className="ce-btn ce-btn-outline ce-search-flag-btn"
              data-active={showFilters || hasActiveFilters}
              aria-expanded={showFilters}
              aria-label={t('search.toggleFilters')}
              onClick={() => searchPanel.setShowFilters(!showFilters)}
              title={t('search.toggleFilters')}
            >
              <Filter size={11} aria-hidden="true" />
            </button>
          </div>
          <button
            type="submit"
            className="ce-btn ce-btn-primary"
            disabled={loading || replacing || !query.trim()}
          >
            <Search size={12} aria-hidden="true" />
            {loading ? t('search.searching') : t('search.searchBtn')}
          </button>
        </div>

        {isAstEngine && (
          <AstSearchPresetsBar
            language={astLanguage}
            currentQuery={query}
            onApplyPreset={handleApplyAstPreset}
          />
        )}

        {showFilters && (
          <div className="ce-search-filters">
            <label className="ce-search-filter-field">
              <span className="ce-search-filter-label">{t('search.filesToInclude')}</span>
              <input
                type="text"
                className="ce-input ce-input--filter"
                value={includePattern}
                onChange={(e) => searchPanel.setIncludePattern(e.target.value)}
                placeholder={t('search.includePlaceholder')}
                spellCheck={false}
              />
            </label>
            <label className="ce-search-filter-field">
              <span className="ce-search-filter-label">{t('search.filesToExclude')}</span>
              <input
                type="text"
                className="ce-input ce-input--filter"
                value={excludePattern}
                onChange={(e) => searchPanel.setExcludePattern(e.target.value)}
                placeholder={t('search.excludePlaceholder')}
                spellCheck={false}
              />
            </label>
          </div>
        )}
      </form>

      {pendingReplaceAll && (
        <ReplaceAllConfirmBanner
          pending={pendingReplaceAll}
          replacing={replacing}
          cancelRef={confirmCancelRef}
          onCancel={() => setPendingReplaceAll(null)}
          onConfirm={() =>
            void performReplace({
              paths: pendingReplaceAll.eligiblePaths,
              skipPaths: pendingReplaceAll.dirtyPaths,
            })
          }
        />
      )}

      {error && (
        <div className="ce-error" role="alert">
          {error}
        </div>
      )}

      {replaceSummary && !error && (
        <div className="ce-search-replace-status" role="status">
          {replaceSummary}
        </div>
      )}

      {isAstEngine && result?.binaryUnavailable && (
        <div className="ce-ast-inline-hint" role="status">
          <span className="ce-ast-inline-hint-text">{t('search.astBinaryUnavailable')}</span>
        </div>
      )}

      <div className="ce-search-summary ce-search-summary--with-actions">
        <span>
          {result
            ? `${t('search.summary', {
                matches: totalMatches,
                files: grouped.length,
                scanned: result.scannedFiles || 0,
              })}${result.truncated ? t('search.summaryCapped') : ''}${isResultStale ? t('search.summaryStale') : ''}`
            : t('search.tip')}
        </span>
        {isAstEngine && (
          <SaveAsAstRuleButton
            disabled={!query.trim() || !projectId}
            onClick={() => setAstRuleModalOpen(true)}
          />
        )}
      </div>

      <SearchResultsTree
        resultsRef={resultsRef}
        grouped={grouped}
        dirtyTabSet={dirtyTabSet}
        flatMatchIndexByKey={flatMatchIndexByKey}
        activeMatchIndex={activeMatchIndex}
        showReplace={showReplace}
        replaceQuery={replaceQuery}
        caseSensitive={caseSensitive}
        isAstEngine={isAstEngine}
        replacing={replacing}
        isResultStale={isResultStale}
        onKeyDown={(e) => handleSearchKeyDown(e, false)}
        onHoverMatch={setActiveMatchIndex}
        onOpenMatch={(m, flatIdx) => {
          if (flatIdx >= 0) setActiveMatchIndex(flatIdx);
          actions.openFileSurface(m.path, m.line, m.column, projectId);
        }}
        onReplaceFile={handleReplaceSingleFile}
        onReplaceMatch={handleReplaceSingleMatch}
      />

      {astRuleModalOpen && (
        <AstRulesModal
          projectId={projectId}
          initialTab="builder"
          initialDraft={buildAstRuleDraftFromSearch({
            pattern: query,
            replaceQuery,
            language: astLanguage,
            deleteMatch: astDeleteMatch,
            firstMatch: firstMatchedItem,
          })}
          onClose={() => setAstRuleModalOpen(false)}
        />
      )}
    </div>
  );
}
