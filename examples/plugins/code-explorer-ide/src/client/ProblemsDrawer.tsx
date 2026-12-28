/**
 * @file 渲染 Code Explorer IDE 的底部双视图抽屉（Problems 问题面板 + References 引用面板）。
 * @implementation 遵循 Operate 紧凑密度与 WAI-ARIA tablist 规范，支持按需 Oxlint 全仓扫描与清空、严重度/来源/关键词多维筛选、按文件/按规则分组切换以及单条与分组批量「✨ 直接发给 AI 修复」。
 * @updated 2026-12-28T15:04:00-08:00
 */
import type { KeyboardEvent } from 'react';
import { useMemo, useRef, useState } from 'react';
import type { LspDiagnostic, LspLocation } from '@atelier/plugin-sdk';
import {
  AlertCircle,
  AlertTriangle,
  Crosshair,
  Info,
  Loader2,
  RefreshCw,
  ScanSearch,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { usePluginI18n } from './i18n';
import {
  filterDiagnostics,
  groupDiagnostics,
  type ProblemGroupBy,
  type ProblemSeverityFilter,
  type ProblemSourceFilter,
} from './problems/problems-helpers';
import { basename, type BottomDrawerTab, type ReferencesQueryState } from './types';

export type { BottomDrawerTab, ReferencesQueryState };

export interface WorkspaceScanSummaryMeta {
  readonly totalFiles: number;
  readonly durationMs: number;
}

export interface ProblemsDrawerProps {
  readonly activeTab: BottomDrawerTab;
  readonly onChangeTab: (tab: BottomDrawerTab) => void;
  readonly diagnostics: readonly LspDiagnostic[];
  readonly diagnosticsTruncated?: boolean;
  readonly currentFilePath: string;
  readonly referencesState: ReferencesQueryState | null;
  readonly tabContentByPath?: ReadonlyMap<string, string>;
  readonly aiAssistedRuleIds?: ReadonlySet<string> | null;
  readonly scanningWorkspace?: boolean;
  readonly workspaceScanMeta?: WorkspaceScanSummaryMeta | null;
  readonly onScanOxlintWorkspace?: () => void;
  readonly onClearOxlintWorkspace?: () => void;
  readonly onSelectDiagnostic: (diagnostic: LspDiagnostic) => void;
  readonly onSelectReference: (location: LspLocation) => void;
  readonly onSendDiagnosticsToAi?: (diagnostics: readonly LspDiagnostic[]) => void;
  readonly onRequestAiInlineFix?: (filePath: string, diagnostic: LspDiagnostic) => void;
  readonly onOpenAstRules?: () => void;
  readonly onClose?: () => void;
  readonly embedded?: boolean;
}

const DRAWER_TABS: readonly BottomDrawerTab[] = ['problems', 'references'];
const FILTER_ORDER: readonly ProblemSeverityFilter[] = ['all', 'error', 'warning'];
const SOURCE_ORDER: readonly ProblemSourceFilter[] = ['all', 'oxlint', 'typescript', 'ast-grep'];

function splitDirAndName(filePath: string): { readonly dir: string; readonly name: string } {
  const normalized = filePath.replace(/\\/gu, '/');
  const slashIdx = normalized.lastIndexOf('/');
  if (slashIdx < 0) return { dir: '', name: normalized };
  return { dir: normalized.slice(0, slashIdx + 1), name: normalized.slice(slashIdx + 1) };
}

function formatDurationMs(ms: number): string {
  if (ms < 1000) return `${ms}ms`;
  return `${(ms / 1000).toFixed(1)}s`;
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
  scanningWorkspace = false,
  workspaceScanMeta = null,
  onScanOxlintWorkspace,
  onClearOxlintWorkspace,
  onSelectDiagnostic,
  onSelectReference,
  onSendDiagnosticsToAi,
  onRequestAiInlineFix,
  onOpenAstRules,
  onClose,
  embedded = false,
}: ProblemsDrawerProps) {
  const { t } = usePluginI18n();
  const [severityFilter, setSeverityFilter] = useState<ProblemSeverityFilter>('all');
  const [sourceFilter, setSourceFilter] = useState<ProblemSourceFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [groupBy, setGroupBy] = useState<ProblemGroupBy>('file');

  const drawerTabRefs = useRef<Record<BottomDrawerTab, HTMLButtonElement | null>>({
    problems: null,
    references: null,
  });
  const filterTabRefs = useRef<Record<ProblemSeverityFilter, HTMLButtonElement | null>>({
    all: null,
    error: null,
    warning: null,
  });

  const hasWorkspaceResults = useMemo(
    () =>
      Boolean(workspaceScanMeta) ||
      diagnostics.some((item) => item.serverId === 'oxlint-workspace'),
    [diagnostics, workspaceScanMeta],
  );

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
    const filtered = filterDiagnostics(diagnostics, {
      severity: severityFilter,
      source: sourceFilter,
      query: searchQuery,
    });
    return groupDiagnostics(filtered, { groupBy, currentFilePath });
  }, [currentFilePath, diagnostics, groupBy, searchQuery, severityFilter, sourceFilter]);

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
    const currentIndex = FILTER_ORDER.indexOf(severityFilter);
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
        setSeverityFilter(nextFilter);
        filterTabRefs.current[nextFilter]?.focus();
      }
    }
  };

  const refCount = referencesState?.locations.length ?? 0;
  const problemTotalLabel = diagnosticsTruncated ? `${counts.total}+` : String(counts.total);

  const filterLabels: Record<ProblemSeverityFilter, string> = {
    all: t('problems.filterAll', { count: problemTotalLabel }),
    error: t('problems.filterErrors', { count: counts.errors }),
    warning: t('problems.filterWarnings', { count: counts.warnings }),
  };

  const sourceLabels: Record<ProblemSourceFilter, string> = {
    all: t('problems.sourceAll'),
    oxlint: t('problems.sourceOxlint'),
    typescript: t('problems.sourceTypeScript'),
    'ast-grep': t('problems.sourceAstGrep'),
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
            <span className="ce-problems-scan-meta">
              {workspaceScanMeta
                ? t('problems.scanSummary', {
                    duration: formatDurationMs(workspaceScanMeta.durationMs),
                    files: workspaceScanMeta.totalFiles,
                  })
                : t('problems.scopeOpenFilesOnly')}
            </span>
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
          {activeTab === 'problems' && onScanOxlintWorkspace ? (
            <button
              type="button"
              className="ce-btn ce-btn-outline ce-problems-scan-btn"
              disabled={scanningWorkspace}
              onClick={onScanOxlintWorkspace}
            >
              {scanningWorkspace ? (
                <Loader2 size={12} className="ce-spin" aria-hidden="true" />
              ) : hasWorkspaceResults ? (
                <RefreshCw size={12} aria-hidden="true" />
              ) : (
                <ScanSearch size={12} aria-hidden="true" />
              )}
              <span>
                {scanningWorkspace
                  ? t('problems.scanningWorkspace')
                  : hasWorkspaceResults
                    ? t('problems.rescanWorkspaceBtn')
                    : t('problems.scanWorkspaceBtn')}
              </span>
            </button>
          ) : null}
          {activeTab === 'problems' && hasWorkspaceResults && onClearOxlintWorkspace ? (
            <button
              type="button"
              className="ce-btn ce-btn-outline"
              disabled={scanningWorkspace}
              onClick={onClearOxlintWorkspace}
            >
              <Trash2 size={11} aria-hidden="true" />
              <span>{t('problems.clearWorkspaceScanBtn')}</span>
            </button>
          ) : null}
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

      {activeTab === 'problems' && (
        <div className="ce-problems-subbar">
          <div className="ce-problems-subbar-left">
            <div
              className="ce-tabs"
              role="tablist"
              aria-label={t('problems.filterAria')}
              onKeyDown={handleFilterKeyDown}
            >
              {FILTER_ORDER.map((tab) => {
                const active = severityFilter === tab;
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
                    onClick={() => setSeverityFilter(tab)}
                  >
                    {filterLabels[tab]}
                  </button>
                );
              })}
            </div>

            <div className="ce-tabs" role="group" aria-label={t('problems.sourceAria')}>
              {SOURCE_ORDER.map((src) => (
                <button
                  key={src}
                  type="button"
                  className="ce-btn"
                  data-active={sourceFilter === src}
                  onClick={() => setSourceFilter(src)}
                >
                  {sourceLabels[src]}
                </button>
              ))}
            </div>
          </div>

          <div className="ce-problems-subbar-right">
            <input
              type="search"
              className="ce-problems-search"
              value={searchQuery}
              onChange={(ev) => setSearchQuery(ev.target.value)}
              placeholder={t('problems.searchPlaceholder')}
              aria-label={t('problems.searchAria')}
            />
            <div className="ce-tabs" role="group" aria-label={t('problems.groupByAria')}>
              <button
                type="button"
                className="ce-btn"
                data-active={groupBy === 'file'}
                onClick={() => setGroupBy('file')}
              >
                {t('problems.groupByFile')}
              </button>
              <button
                type="button"
                className="ce-btn"
                data-active={groupBy === 'rule'}
                onClick={() => setGroupBy('rule')}
              >
                {t('problems.groupByRule')}
              </button>
            </div>
          </div>
        </div>
      )}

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
            groupedDiagnostics.map((group) => (
              <div key={group.key} className="ce-problems-group">
                <div className="ce-problems-group-header" title={group.key}>
                  <span className="ce-problems-path">
                    <span className="ce-problems-path-name">{group.label}</span>
                    {group.dir && <span className="ce-problems-path-dir">{group.dir}</span>}
                  </span>
                  <div className="ce-problems-group-actions">
                    {onSendDiagnosticsToAi && group.items.length > 0 ? (
                      <button
                        type="button"
                        className="ce-btn ce-btn-outline ce-problems-batch-ai-btn"
                        title={t('problems.batchAiFixTitle')}
                        onClick={(ev) => {
                          ev.stopPropagation();
                          onSendDiagnosticsToAi(group.items);
                        }}
                      >
                        <Sparkles size={10} aria-hidden="true" />
                        <span>{t('problems.batchAiFixBtn', { count: group.items.length })}</span>
                      </button>
                    ) : null}
                    <span className="ce-pill ce-pill--muted">{group.items.length}</span>
                  </div>
                </div>
                {group.items.map((item, idx) => {
                  const ruleCode = item.code !== undefined ? String(item.code) : '';
                  const isAstGrep = item.source === 'ast-grep';
                  const canAstInlineFix =
                    Boolean(onRequestAiInlineFix) &&
                    isAstGrep &&
                    Boolean(aiAssistedRuleIds && ruleCode && aiAssistedRuleIds.has(ruleCode));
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
                        {groupBy === 'rule' ? (
                          <span className="ce-problems-file-tag" title={item.path}>
                            {basename(item.path)}
                          </span>
                        ) : (
                          (item.source || item.code !== undefined) && (
                            <span className="ce-problems-code">
                              {[item.source, ruleCode].filter(Boolean).join(' ')}
                            </span>
                          )
                        )}
                        <span className="ce-problems-loc">{`${item.line}:${item.column}`}</span>
                      </button>
                      <div className="ce-problems-row-actions">
                        {canAstInlineFix && (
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
                        {onSendDiagnosticsToAi && (
                          <button
                            type="button"
                            className="ce-btn ce-problems-aifix-btn"
                            title={t('problems.sendToAiTitle')}
                            onClick={(ev) => {
                              ev.stopPropagation();
                              onSendDiagnosticsToAi([item]);
                            }}
                          >
                            <Sparkles size={10} aria-hidden="true" />
                            <span>{t('problems.sendToAiBtn')}</span>
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            ))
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
