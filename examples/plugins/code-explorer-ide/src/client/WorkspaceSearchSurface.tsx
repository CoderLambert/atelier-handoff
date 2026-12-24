/**
 * @file Code Explorer IDE 工作区全局搜索与安全替换视图（同时适配 ide-sidebar 与 ide-main 槽位）。
 * @implementation 支持区分大小写、全词匹配（ab）、正则表达式、include/exclude glob 过滤，以及单条/单文件/全量安全替换；默认跳过未保存脏标签、自动刷新已打开干净标签、截断结果显式提示覆盖范围，全链路零原生弹窗。
 * @updated 2026-12-22T13:28:00-08:00
 */
import type { FormEvent, KeyboardEvent as ReactKeyboardEvent } from 'react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { usePluginI18n } from './i18n';
import { focusMonacoEditorInput, resolveListNavigationKey } from './keyboard-navigation';
import type { AtelierHostSDK } from '@atelier/plugin-sdk';
import {
  AlertTriangle,
  ChevronDown,
  ChevronRight,
  Filter,
  Replace,
  ReplaceAll,
  Search,
} from 'lucide-react';
import { getEditorTab } from './editor-tabs-store';
import {
  basename,
  PLUGIN_ID,
  type CodeExplorerActions,
  type SearchMatch,
  type SearchReplaceResult,
  type SearchResult,
} from './types';

export interface WorkspaceSearchSurfaceProps {
  readonly projectId: string | null;
  readonly sdk: AtelierHostSDK;
  readonly actions: CodeExplorerActions;
  readonly variant?: 'sidebar' | 'surface';
}

interface PendingReplaceAll {
  readonly eligiblePaths: readonly string[];
  readonly dirtyPaths: readonly string[];
  readonly eligibleMatchCount: number;
  readonly truncated: boolean;
  readonly truncatedReason: 'maxFiles' | 'maxMatches' | null;
}

const MAX_SEARCH_TEXTAREA_HEIGHT = 112;

function syncTextareaHeight(el: HTMLTextAreaElement | null): void {
  if (!el) return;
  el.style.height = 'auto';
  el.style.height = `${Math.min(el.scrollHeight, MAX_SEARCH_TEXTAREA_HEIGHT)}px`;
}

function renderPreviewWithReplace(
  preview: string,
  matchText: string | undefined,
  showReplace: boolean,
  replaceQuery: string,
  caseSensitive: boolean,
) {
  if (!matchText) {
    return <span className="ce-row-label">{preview}</span>;
  }
  const normalizedLines = matchText.replace(/\r\n?/gu, '\n').split('\n');
  const firstLineMatch = normalizedLines[0] ?? '';
  const extraLines = normalizedLines.length - 1;
  const replacePreview = replaceQuery.replace(/\r\n?/gu, '\n').split('\n')[0] ?? '';
  const hay = caseSensitive ? preview : preview.toLowerCase();
  const needle = caseSensitive ? firstLineMatch : firstLineMatch.toLowerCase();
  const idx = firstLineMatch ? hay.indexOf(needle) : -1;
  if (idx < 0) {
    return (
      <span className="ce-row-label">
        {preview}
        {extraLines > 0 ? (
          <span className="ce-search-multiline-badge">+{extraLines}L</span>
        ) : null}
      </span>
    );
  }
  const before = preview.slice(0, idx);
  const actual = preview.slice(idx, idx + firstLineMatch.length);
  const after = preview.slice(idx + firstLineMatch.length);
  return (
    <span className="ce-row-label">
      {before}
      <mark className={showReplace ? 'ce-search-hit ce-search-hit--del' : 'ce-search-hit'}>
        {actual}
      </mark>
      {showReplace && replaceQuery !== '' ? (
        <ins className="ce-search-hit ce-search-hit--ins">{replacePreview}</ins>
      ) : null}
      {after}
      {extraLines > 0 ? (
        <span className="ce-search-multiline-badge">+{extraLines}L</span>
      ) : null}
    </span>
  );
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

  const [loading, setLoading] = useState(false);
  const [replacing, setReplacing] = useState(false);
  const [pendingReplaceAll, setPendingReplaceAll] = useState<PendingReplaceAll | null>(null);
  const [replaceSummary, setReplaceSummary] = useState('');
  const [activeMatchIndex, setActiveMatchIndex] = useState(-1);

  const searchGenRef = useRef(0);
  const searchInputRef = useRef<HTMLTextAreaElement | null>(null);
  const replaceInputRef = useRef<HTMLTextAreaElement | null>(null);
  const resultsRef = useRef<HTMLDivElement | null>(null);
  const queryRef = useRef(query);
  queryRef.current = query;
  const confirmCancelRef = useRef<HTMLButtonElement | null>(null);
  const editorTabsRef = useRef(editorTabs);
  editorTabsRef.current = editorTabs;

  // Invalidate any in-flight search/replace request on project switch or unmount; cached per-project state is restored automatically.
  useEffect(() => {
    searchGenRef.current += 1;
    setLoading(false);
    setReplacing(false);
    setPendingReplaceAll(null);
    setReplaceSummary('');
    return () => {
      searchGenRef.current += 1;
    };
  }, [projectId]);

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
    (executedParams.query !== query.trim() ||
      executedParams.caseSensitive !== caseSensitive ||
      executedParams.wholeWord !== wholeWord ||
      executedParams.useRegex !== useRegex ||
      executedParams.includePattern !== includePattern.trim() ||
      executedParams.excludePattern !== excludePattern.trim()),
  );

  useEffect(() => {
    if (isResultStale && pendingReplaceAll) {
      setPendingReplaceAll(null);
    }
  }, [isResultStale, pendingReplaceAll]);

  useEffect(() => {
    syncTextareaHeight(searchInputRef.current);
  }, [query]);

  useEffect(() => {
    if (showReplace) {
      syncTextareaHeight(replaceInputRef.current);
    }
  }, [replaceQuery, showReplace]);

  useEffect(() => {
    if (!pendingReplaceAll) return;
    requestAnimationFrame(() => {
      confirmCancelRef.current?.focus();
    });
  }, [pendingReplaceAll]);

  const executeSearch = useCallback(
    async (explicitQuery?: string) => {
      const q = (explicitQuery ?? query).trim();
      if (!q) return;
      const gen = ++searchGenRef.current;
      setLoading(true);
      setPendingReplaceAll(null);
      searchPanel.setError('');
      try {
        const res = await sdk.worker.call<SearchResult>(
          'search.grep',
          {
            query: q,
            caseSensitive,
            wholeWord,
            regex: useRegex,
            include: includePattern.trim() || undefined,
            exclude: excludePattern.trim() || undefined,
            maxMatches: 120,
          },
          { projectId },
        );
        if (searchGenRef.current !== gen) return;
        searchPanel.setResult(res, {
          query: q,
          caseSensitive,
          wholeWord,
          useRegex,
          includePattern: includePattern.trim(),
          excludePattern: excludePattern.trim(),
        });
      } catch (err) {
        if (searchGenRef.current !== gen) return;
        searchPanel.setError(err instanceof Error ? err.message : String(err));
      } finally {
        if (searchGenRef.current === gen) {
          setLoading(false);
        }
      }
    },
    [caseSensitive, excludePattern, includePattern, query, sdk, searchPanel, useRegex, wholeWord],
  );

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
    flatMatches.forEach((m, idx) => {
      map.set(`${m.path}:${m.line}:${m.column}`, idx);
    });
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
    const activeEl = resultsRef.current.querySelector<HTMLElement>('[data-active="true"]');
    activeEl?.scrollIntoView({ block: 'nearest' });
  }, [activeMatchIndex]);

  const handleSearchKeyDown = useCallback(
    (event: ReactKeyboardEvent<HTMLElement>, fromInput: boolean) => {
      if (pendingReplaceAll) return;
      if (fromInput && event.key === 'Enter') {
        if (event.shiftKey || event.altKey || event.ctrlKey || event.metaKey) {
          return; // Shift+Enter inserts a newline inside the multiline search textarea.
        }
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
        return; // Let caret navigate across lines inside multiline query textarea.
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

  const hasActiveFilters = Boolean(includePattern.trim() || excludePattern.trim());
  const totalMatches = result?.matches?.length ?? 0;

  const performReplace = useCallback(
    async (options: {
      readonly paths: readonly string[];
      readonly skipPaths?: readonly string[];
      readonly singleMatch?: {
        readonly line: number;
        readonly column: number;
        readonly expectedText?: string;
      };
    }) => {
      const q = query.trim();
      if (!q || replacing || options.paths.length === 0) return;

      // Re-check live dirty tabs immediately before writing to avoid TOCTOU overwrite races.
      const liveDirtySet = new Set(
        editorTabsRef.current.state.tabs.filter((t) => t.isDirty).map((t) => t.path),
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
      setReplacing(true);
      setPendingReplaceAll(null);
      searchPanel.setError('');
      try {
        const res = await sdk.worker.call<SearchReplaceResult>(
          'search.replace',
          {
            query: q,
            replacement: replaceQuery,
            caseSensitive,
            wholeWord,
            regex: useRegex,
            paths: livePaths,
            skipPaths: [...liveSkip],
            singleMatch: options.singleMatch,
          },
          { projectId },
        );
        if (searchGenRef.current !== gen) return;

        // Reload clean open tabs so savedContent, draftContent, and mtimeMs stay in sync.
        const currentTabs = editorTabsRef.current;
        for (const replaced of res.replacedFiles ?? []) {
          const openTab = getEditorTab(currentTabs.state, replaced.path);
          if (openTab && !openTab.isDirty) {
            currentTabs.markLoaded(replaced.path, replaced.content, {
              mtimeMs: replaced.mtimeMs,
              fileSize: replaced.fileSize,
              forceReload: true,
            });
          }
        }

        const dirtySkippedSet = new Set<string>([
          ...liveSkip,
          ...(res.skippedFiles ?? []).filter((f) => f.reason === 'dirty-tab').map((f) => f.path),
        ]);
        const otherSkippedCount = (res.skippedFiles ?? []).filter(
          (f) => f.reason !== 'dirty-tab',
        ).length;
        const skipNotes: string[] = [];
        if (dirtySkippedSet.size > 0) {
          skipNotes.push(t('search.skipDirtyNote', { count: dirtySkippedSet.size }));
        }
        if (otherSkippedCount > 0) {
          skipNotes.push(t('search.skipOtherNote', { count: otherSkippedCount }));
        }
        const hasSkips = skipNotes.length > 0;
        const msg = hasSkips
          ? t('search.replacedWithSkips', {
              count: res.totalReplacements,
              files: res.replacedFiles.length,
              notes: skipNotes.join(', '),
            })
          : t('search.replacedDone', {
              count: res.totalReplacements,
              files: res.replacedFiles.length,
            });
        setReplaceSummary(msg);
        sdk.ui.toast({
          message: msg,
          tone: hasSkips ? 'warning' : 'info',
          durationMs: hasSkips ? 3400 : 2200,
        });

        // Refresh search results after replacement.
        const refreshed = await sdk.worker.call<SearchResult>(
          'search.grep',
          {
            query: q,
            caseSensitive,
            wholeWord,
            regex: useRegex,
            include: includePattern.trim() || undefined,
            exclude: excludePattern.trim() || undefined,
            maxMatches: 120,
          },
          { projectId },
        );
        if (searchGenRef.current !== gen) return;
        searchPanel.setResult(refreshed, {
          query: q,
          caseSensitive,
          wholeWord,
          useRegex,
          includePattern: includePattern.trim(),
          excludePattern: excludePattern.trim(),
        });
      } catch (err) {
        if (searchGenRef.current !== gen) return;
        const message = err instanceof Error ? err.message : String(err);
        searchPanel.setError(message);
        sdk.ui.toast({ message, tone: 'error', durationMs: 3200 });
      } finally {
        if (searchGenRef.current === gen) {
          setReplacing(false);
        }
      }
    },
    [
      caseSensitive,
      excludePattern,
      includePattern,
      query,
      replaceQuery,
      replacing,
      sdk,
      searchPanel,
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
      if (dirtyTabSet.has(filePath)) {
        dirtyPaths.push(filePath);
      } else {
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
        expectedText: match.matchText,
      },
    });
  };

  return (
    <div
      data-plugin-id={PLUGIN_ID}
      className={variant === 'sidebar' ? 'ce-surface ce-surface--sidebar-search' : 'ce-surface'}
    >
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
            placeholder={t('search.placeholder')}
            aria-label={t('search.placeholder')}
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
              value={replaceQuery}
              onChange={(e) => searchPanel.setReplaceQuery(e.target.value)}
              placeholder={t('search.replacePlaceholder')}
              aria-label={t('search.replacePlaceholder')}
              spellCheck={false}
            />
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

        <div className="ce-search-controls">
          <div className="ce-search-flags">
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
        <div
          className="ce-replace-confirm"
          role="alertdialog"
          aria-label={t('search.confirmReplaceAria')}
          onKeyDown={(e) => {
            if (e.key === 'Escape' && !replacing) {
              e.stopPropagation();
              setPendingReplaceAll(null);
            }
          }}
        >
          <div className="ce-replace-confirm-hdr">
            <AlertTriangle size={13} className="ce-dialog-warn-icon" aria-hidden="true" />
            <span>
              {pendingReplaceAll.eligiblePaths.length > 0
                ? t('search.confirmReplaceTitle', {
                    matches: pendingReplaceAll.eligibleMatchCount,
                    files: pendingReplaceAll.eligiblePaths.length,
                  })
                : t('search.confirmReplaceAllDirty')}
            </span>
          </div>
          {pendingReplaceAll.truncated && (
            <p className="ce-replace-confirm-note">
              {t('search.confirmReplaceCapped', {
                reason:
                  pendingReplaceAll.truncatedReason === 'maxFiles'
                    ? t('search.cappedReasonFiles')
                    : t('search.cappedReasonMatches'),
                files: pendingReplaceAll.eligiblePaths.length,
              })}
            </p>
          )}
          {pendingReplaceAll.dirtyPaths.length > 0 && (
            <div className="ce-replace-confirm-dirty">
              <strong>
                {t('search.confirmReplaceSkipping', { count: pendingReplaceAll.dirtyPaths.length })}
              </strong>
              <ul className="ce-dialog-dirty-list">
                {pendingReplaceAll.dirtyPaths.slice(0, 5).map((p) => (
                  <li key={p}>{p}</li>
                ))}
                {pendingReplaceAll.dirtyPaths.length > 5 && (
                  <li>
                    {t('search.confirmReplaceMore', {
                      count: pendingReplaceAll.dirtyPaths.length - 5,
                    })}
                  </li>
                )}
              </ul>
            </div>
          )}
          <div className="ce-replace-confirm-actions">
            <button
              ref={confirmCancelRef}
              type="button"
              className="ce-btn ce-btn-outline"
              disabled={replacing}
              onClick={() => setPendingReplaceAll(null)}
            >
              {t('explorer.cancel')}
            </button>
            <button
              type="button"
              className="ce-btn ce-btn-primary"
              disabled={replacing || pendingReplaceAll.eligiblePaths.length === 0}
              onClick={() =>
                void performReplace({
                  paths: pendingReplaceAll.eligiblePaths,
                  skipPaths: pendingReplaceAll.dirtyPaths,
                })
              }
            >
              {replacing ? t('search.replacing') : t('search.confirmReplaceBtn')}
            </button>
          </div>
        </div>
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

      {result ? (
        <div className="ce-search-summary">
          {`${t('search.summary', {
            matches: totalMatches,
            files: grouped.length,
            scanned: result.scannedFiles || 0,
          })}${result.truncated ? t('search.summaryCapped') : ''}${isResultStale ? t('search.summaryStale') : ''}`}
        </div>
      ) : (
        <div className="ce-search-summary">{t('search.tip')}</div>
      )}

      <div
        ref={resultsRef}
        className="ce-search-results"
        onKeyDown={(e) => handleSearchKeyDown(e, false)}
      >
        {grouped.map(([filePath, list]) => {
          const isFileDirty = dirtyTabSet.has(filePath);
          return (
            <div key={filePath} className="ce-search-group">
              <div className="ce-search-group-hdr" title={filePath}>
                <span className="ce-search-group-path">{filePath}</span>
                <span className="ce-search-group-right">
                  {isFileDirty && (
                    <span className="ce-pill ce-pill--dirty" title={t('search.unsavedFileTitle')}>
                      {t('search.unsaved')}
                    </span>
                  )}
                  <span className="ce-pill ce-pill--muted">{list.length}</span>
                  {showReplace && (
                    <button
                      type="button"
                      className="ce-icon-btn ce-icon-btn--sm"
                      disabled={replacing || isFileDirty || isResultStale}
                      title={
                        isFileDirty
                          ? t('search.saveBeforeReplaceTitle')
                          : t('search.replaceInFileTitle', { name: basename(filePath) })
                      }
                      aria-label={t('search.replaceInFileAria', { path: filePath })}
                      onClick={() => handleReplaceSingleFile(filePath)}
                    >
                      <ReplaceAll size={11} aria-hidden="true" />
                    </button>
                  )}
                </span>
              </div>
              {list.map((m) => {
                const matchKey = `${m.path}:${m.line}:${m.column}`;
                const flatIdx = flatMatchIndexByKey.get(matchKey) ?? -1;
                const isActive = flatIdx >= 0 && flatIdx === activeMatchIndex;
                return (
                  <div key={matchKey} className="ce-search-match-row">
                    <button
                      id={flatIdx >= 0 ? `ce-search-match-${flatIdx}` : undefined}
                      type="button"
                      className="ce-row ce-search-match"
                      data-active={isActive ? 'true' : undefined}
                      aria-current={isActive ? 'true' : undefined}
                      onMouseEnter={() => {
                        if (flatIdx >= 0) setActiveMatchIndex(flatIdx);
                      }}
                      onClick={() => {
                        if (flatIdx >= 0) setActiveMatchIndex(flatIdx);
                        actions.openFileSurface(m.path, m.line, m.column, projectId);
                      }}
                    >
                      <span className="ce-search-line">{`:${m.line}`}</span>
                      {renderPreviewWithReplace(
                        m.preview,
                        m.matchText,
                        showReplace,
                        replaceQuery,
                        caseSensitive,
                      )}
                    </button>
                    {showReplace && (
                      <button
                        type="button"
                        className="ce-icon-btn ce-icon-btn--sm ce-search-match-replace-btn"
                        disabled={replacing || isFileDirty || isResultStale}
                        title={
                          isFileDirty
                            ? t('search.saveBeforeReplaceTitle')
                            : t('search.replaceMatchTitle', { line: m.line })
                        }
                        aria-label={t('search.replaceMatchAria', { path: m.path, line: m.line })}
                        onClick={() => handleReplaceSingleMatch(m)}
                      >
                        <Replace size={11} aria-hidden="true" />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          );
        })}
      </div>
    </div>
  );
}
