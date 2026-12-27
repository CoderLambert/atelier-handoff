/**
 * @file 渲染 Code Explorer IDE 的底部双视图抽屉（Problems 问题面板 + References 引用面板）。
 * @implementation 遵循 Operate 紧凑密度与 WAI-ARIA tablist 规范，支持 Problems/References 视图切换、All/Errors/Warnings 严重度筛选、无截断定位来源展示、已打开文件源码行内联预览与 tabular-nums 行列号。
 * @updated 2026-12-22T07:55:00-08:00
 */
import type { KeyboardEvent } from 'react';
import { useMemo, useRef, useState } from 'react';
import type { LspDiagnostic, LspLocation } from '@atelier/plugin-sdk';
import { AlertCircle, AlertTriangle, Crosshair, Info, Sparkles, X } from 'lucide-react';
import { usePluginI18n } from './i18n';
import { basename, type BottomDrawerTab, type ReferencesQueryState } from './types';

export type { BottomDrawerTab, ReferencesQueryState };

export interface ProblemsDrawerProps {
  readonly activeTab: BottomDrawerTab;
  readonly onChangeTab: (tab: BottomDrawerTab) => void;
  readonly diagnostics: readonly LspDiagnostic[];
  readonly diagnosticsTruncated?: boolean;
  readonly currentFilePath: string;
  readonly referencesState: ReferencesQueryState | null;
  readonly tabContentByPath?: ReadonlyMap<string, string>;
  readonly aiAssistedRuleIds?: ReadonlySet<string>;
  readonly onSelectDiagnostic: (diagnostic: LspDiagnostic) => void;
  readonly onSelectReference: (location: LspLocation) => void;
  readonly onRequestAiInlineFix?: (filePath: string, diagnostic: LspDiagnostic) => void;
  readonly onOpenAstRules?: () => void;
  readonly onClose?: () => void;
  readonly embedded?: boolean;
}

type ProblemFilter = 'all' | 'error' | 'warning';

const DRAWER_TABS: readonly BottomDrawerTab[] = ['problems', 'references'];
const FILTER_ORDER: readonly ProblemFilter[] = ['all', 'error', 'warning'];

function splitDirAndName(filePath: string): { readonly dir: string; readonly name: string } {
  const normalized = filePath.replace(/\\/g, '/');
  const slashIdx = normalized.lastIndexOf('/');
  if (slashIdx < 0) return { dir: '', name: normalized };
  return { dir: normalized.slice(0, slashIdx + 1), name: normalized.slice(slashIdx + 1) };
}

const splitLinesCache = new WeakMap<ReadonlyMap<string, string>, Map<string, readonly string[]>>();

function extractLineSnippet(
  tabContentByPath: ReadonlyMap<string, string> | undefined,
  filePath: string,
  lineNumber: number,
): string | null {
  if (!tabContentByPath || lineNumber < 1) return null;
  const content = tabContentByPath.get(filePath);
  if (!content) return null;
  let perMap = splitLinesCache.get(tabContentByPath);
  if (!perMap) {
    perMap = new Map();
    splitLinesCache.set(tabContentByPath, perMap);
  }
  let lines = perMap.get(filePath);
  if (!lines) {
    lines = content.split(/\r?\n/);
    perMap.set(filePath, lines);
  }
  const raw = lines[lineNumber - 1];
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  return trimmed.length > 0 ? trimmed.slice(0, 160) : null;
}

export function ProblemsDrawer({
  activeTab,
  onChangeTab,
  diagnostics,
  diagnosticsTruncated = false,
  currentFilePath,
  referencesState,
  tabContentByPath,
  aiAssistedRuleIds,
  onSelectDiagnostic,
  onSelectReference,
  onRequestAiInlineFix,
  onOpenAstRules,
  onClose,
  embedded = false,
}: ProblemsDrawerProps) {
  const { t } = usePluginI18n();
  const [filter, setFilter] = useState<ProblemFilter>('all');
  const drawerTabRefs = useRef<Record<BottomDrawerTab, HTMLButtonElement | null>>({
    problems: null,
    references: null,
  });
  const filterTabRefs = useRef<Record<ProblemFilter, HTMLButtonElement | null>>({
    all: null,
    error: null,
    warning: null,
  });

  const counts = useMemo(() => {
    let errors = 0;
    let warnings = 0;
    for (const item of diagnostics) {
      if (item.severity === 'error') errors += 1;
      else if (item.severity === 'warning') warnings += 1;
    }
    return { total: diagnostics.length, errors, warnings };
  }, [diagnostics]);

  const groupedDiagnostics = useMemo(() => {
    const filtered =
      filter === 'all' ? diagnostics : diagnostics.filter((item) => item.severity === filter);
    const map = new Map<string, LspDiagnostic[]>();
    for (const item of filtered) {
      const list = map.get(item.path) ?? [];
      list.push(item);
      map.set(item.path, list);
    }
    return [...map.entries()].sort(([a], [b]) => {
      if (a === currentFilePath) return -1;
      if (b === currentFilePath) return 1;
      return a.localeCompare(b);
    });
  }, [currentFilePath, diagnostics, filter]);

  const groupedReferences = useMemo(() => {
    const locs = referencesState?.locations ?? [];
    const map = new Map<string, LspLocation[]>();
    for (const loc of locs) {
      const list = map.get(loc.path) ?? [];
      list.push(loc);
      map.set(loc.path, list);
    }
    return [...map.entries()].sort(([a], [b]) => {
      if (a === currentFilePath) return -1;
      if (b === currentFilePath) return 1;
      return a.localeCompare(b);
    });
  }, [currentFilePath, referencesState]);

  const handleDrawerTabKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const currentIndex = DRAWER_TABS.indexOf(activeTab);
    if (currentIndex < 0) return;
    let nextIndex: number | null = null;
    if (event.key === 'ArrowRight') nextIndex = (currentIndex + 1) % DRAWER_TABS.length;
    else if (event.key === 'ArrowLeft')
      nextIndex = (currentIndex - 1 + DRAWER_TABS.length) % DRAWER_TABS.length;
    else if (event.key === 'Home') nextIndex = 0;
    else if (event.key === 'End') nextIndex = DRAWER_TABS.length - 1;

    if (nextIndex !== null) {
      event.preventDefault();
      const nextTab = DRAWER_TABS[nextIndex];
      if (nextTab) {
        onChangeTab(nextTab);
        drawerTabRefs.current[nextTab]?.focus();
      }
    }
  };

  const handleFilterKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const currentIndex = FILTER_ORDER.indexOf(filter);
    if (currentIndex < 0) return;
    let nextIndex: number | null = null;
    if (event.key === 'ArrowRight') nextIndex = (currentIndex + 1) % FILTER_ORDER.length;
    else if (event.key === 'ArrowLeft')
      nextIndex = (currentIndex - 1 + FILTER_ORDER.length) % FILTER_ORDER.length;
    else if (event.key === 'Home') nextIndex = 0;
    else if (event.key === 'End') nextIndex = FILTER_ORDER.length - 1;

    if (nextIndex !== null) {
      event.preventDefault();
      const nextFilter = FILTER_ORDER[nextIndex];
      if (nextFilter) {
        setFilter(nextFilter);
        filterTabRefs.current[nextFilter]?.focus();
      }
    }
  };

  const refCount = referencesState?.locations.length ?? 0;
  const problemTotalLabel = diagnosticsTruncated ? `${counts.total}+` : String(counts.total);

  const filterLabels: Record<ProblemFilter, string> = {
    all: t('problems.filterAll', { count: problemTotalLabel }),
    error: t('problems.filterErrors', { count: counts.errors }),
    warning: t('problems.filterWarnings', { count: counts.warnings }),
  };

  return (
    <section
      className={
        embedded ? 'ce-problems-drawer ce-problems-drawer--embedded' : 'ce-problems-drawer'
      }
      aria-label={t('problems.ariaLabel')}
      onKeyDown={(event) => {
        if (!embedded && onClose && event.key === 'Escape') {
          event.stopPropagation();
          onClose();
        }
      }}
    >
      <div className="ce-problems-header">
        <div className="ce-toolbar-group">
          <div
            className="ce-tabs"
            role="tablist"
            aria-label={t('problems.viewTabsAria')}
            onKeyDown={handleDrawerTabKeyDown}
          >
            <button
              ref={(el) => {
                drawerTabRefs.current.problems = el;
              }}
              type="button"
              role="tab"
              id="ce-drawer-tab-problems"
              aria-selected={activeTab === 'problems'}
              aria-controls="ce-drawer-tabpanel"
              tabIndex={activeTab === 'problems' ? 0 : -1}
              className="ce-btn"
              data-active={activeTab === 'problems'}
              onClick={() => onChangeTab('problems')}
            >
              {t('problems.tabProblems', { count: problemTotalLabel })}
            </button>
            <button
              ref={(el) => {
                drawerTabRefs.current.references = el;
              }}
              type="button"
              role="tab"
              id="ce-drawer-tab-references"
              aria-selected={activeTab === 'references'}
              aria-controls="ce-drawer-tabpanel"
              tabIndex={activeTab === 'references' ? 0 : -1}
              className="ce-btn"
              data-active={activeTab === 'references'}
              onClick={() => onChangeTab('references')}
            >
              {t('problems.tabReferences', { count: refCount })}
            </button>
          </div>

          {activeTab === 'problems' && (
            <div
              className="ce-tabs"
              role="tablist"
              aria-label={t('problems.filterAria')}
              onKeyDown={handleFilterKeyDown}
            >
              {FILTER_ORDER.map((tab) => {
                const active = filter === tab;
                return (
                  <button
                    key={tab}
                    ref={(el) => {
                      filterTabRefs.current[tab] = el;
                    }}
                    type="button"
                    role="tab"
                    id={`ce-problems-tab-${tab}`}
                    aria-selected={active}
                    aria-controls="ce-drawer-tabpanel"
                    tabIndex={active ? 0 : -1}
                    className="ce-btn"
                    data-active={active}
                    onClick={() => setFilter(tab)}
                  >
                    {filterLabels[tab]}
                  </button>
                );
              })}
            </div>
          )}

          {activeTab === 'references' && referencesState && (
            <span
              className="ce-problems-origin"
              title={`${referencesState.path}:${referencesState.line}:${referencesState.column}`}
            >
              {`${basename(referencesState.path)}:${referencesState.line}:${referencesState.column}`}
            </span>
          )}
        </div>

        <div className="ce-problems-header-actions">
          {onOpenAstRules ? (
            <button
              type="button"
              className="ce-btn ce-btn-outline"
              onClick={onOpenAstRules}
              title={t('problems.astRulesTitle')}
            >
              <Sparkles size={12} aria-hidden="true" />
              <span>{t('problems.astRulesBtn')}</span>
            </button>
          ) : null}
          {!embedded && onClose ? (
            <button
              type="button"
              className="ce-icon-btn"
              onClick={onClose}
              title={t('problems.closePanelTitle')}
              aria-label={t('problems.closePanel')}
            >
              <X size={12} aria-hidden="true" />
            </button>
          ) : null}
        </div>
      </div>

      <div
        id="ce-drawer-tabpanel"
        role="tabpanel"
        aria-labelledby={
          activeTab === 'problems' ? 'ce-drawer-tab-problems' : 'ce-drawer-tab-references'
        }
        className="ce-problems-list"
      >
        {activeTab === 'problems' ? (
          groupedDiagnostics.length === 0 ? (
            <div className="ce-problems-empty">{t('problems.noProblemsInFilter')}</div>
          ) : (
            groupedDiagnostics.map(([path, items]) => {
              const { dir, name } = splitDirAndName(path);
              return (
                <div key={path} className="ce-problems-group">
                  <div className="ce-problems-group-header" title={path}>
                    <span className="ce-problems-path">
                      <span className="ce-problems-path-name">{name}</span>
                      {dir && <span className="ce-problems-path-dir">{dir}</span>}
                    </span>
                    <span className="ce-pill ce-pill--muted">{items.length}</span>
                  </div>
                  {items.map((item, idx) => {
                    const ruleCode = item.code !== undefined ? String(item.code) : '';
                    const isAstGrep = item.source === 'ast-grep';
                    const canAiFix =
                      Boolean(onRequestAiInlineFix) &&
                      isAstGrep &&
                      (!aiAssistedRuleIds ||
                        aiAssistedRuleIds.size === 0 ||
                        (ruleCode ? aiAssistedRuleIds.has(ruleCode) : true));
                    return (
                      <div
                        key={`${item.path}:${item.line}:${item.column}:${idx}`}
                        className="ce-problems-row"
                      >
                        <button
                          type="button"
                          className="ce-problems-item"
                          onClick={() => onSelectDiagnostic(item)}
                        >
                          <span
                            className={`ce-problems-icon ce-problems-icon--${item.severity}`}
                            aria-hidden="true"
                          >
                            {item.severity === 'error' ? (
                              <AlertCircle size={13} />
                            ) : item.severity === 'warning' ? (
                              <AlertTriangle size={13} />
                            ) : (
                              <Info size={13} />
                            )}
                          </span>
                          <span className="ce-problems-message">{item.message}</span>
                          {(item.source || item.code !== undefined) && (
                            <span className="ce-problems-code">
                              {[item.source, ruleCode].filter(Boolean).join(' ')}
                            </span>
                          )}
                          <span className="ce-problems-loc">{`${item.line}:${item.column}`}</span>
                        </button>
                        {canAiFix && (
                          <button
                            type="button"
                            className="ce-btn ce-problems-aifix-btn"
                            title={t('problems.aiFixTitle')}
                            onClick={(ev) => {
                              ev.stopPropagation();
                              onRequestAiInlineFix?.(item.path, item);
                            }}
                          >
                            <Sparkles size={10} aria-hidden="true" />
                            <span>{t('problems.aiFixBtn')}</span>
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              );
            })
          )
        ) : !referencesState ? (
          <div className="ce-problems-empty">{t('problems.referencesHint')}</div>
        ) : referencesState.loading ? (
          <div className="ce-problems-empty">{t('problems.searchingReferences')}</div>
        ) : referencesState.error ? (
          <div className="ce-problems-empty">{referencesState.error}</div>
        ) : groupedReferences.length === 0 ? (
          <div className="ce-problems-empty">{t('problems.noReferences')}</div>
        ) : (
          groupedReferences.map(([path, locs]) => {
            const { dir, name } = splitDirAndName(path);
            return (
              <div key={path} className="ce-problems-group">
                <div className="ce-problems-group-header" title={path}>
                  <span className="ce-problems-path">
                    <span className="ce-problems-path-name">{name}</span>
                    {dir && <span className="ce-problems-path-dir">{dir}</span>}
                  </span>
                  <span className="ce-pill ce-pill--muted">{locs.length}</span>
                </div>
                {locs.map((loc, idx) => {
                  const snippet = extractLineSnippet(tabContentByPath, loc.path, loc.line);
                  return (
                    <button
                      key={`${loc.path}:${loc.line}:${loc.column}:${idx}`}
                      type="button"
                      className="ce-ref-item"
                      onClick={() => onSelectReference(loc)}
                    >
                      <Crosshair size={12} className="ce-ref-icon" aria-hidden="true" />
                      {snippet ? (
                        <span className="ce-ref-snippet">{snippet}</span>
                      ) : (
                        <span className="ce-ref-fallback">
                          {`Line ${loc.line}, Col ${loc.column}`}
                        </span>
                      )}
                      <span className="ce-problems-loc">{`${loc.line}:${loc.column}`}</span>
                    </button>
                  );
                })}
              </div>
            );
          })
        )}
      </div>
    </section>
  );
}
