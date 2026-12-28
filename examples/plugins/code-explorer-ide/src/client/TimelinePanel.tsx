/**
 * @file Code Explorer IDE 侧栏底部可折叠、可上下拖拽调整高度的 VS Code 风格时间线（Timeline）面板。
 * @implementation 支持当前文件（--follow）与整个工作区两种作用域切换、分页加载、键盘导航与点击提交查看分栏/统一 Diff（支持查看本次提交变更、与当前工作区对比及二进制文件提示）。
 * @updated 2026-12-28T12:41:00-08:00
 */
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ComponentType,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { createPortal } from 'react-dom';
import type { AtelierHostDiffBlockProps, AtelierHostSDK } from '@atelier/plugin-sdk';
import {
  ChevronDown,
  ChevronRight,
  Copy,
  ExternalLink,
  FileCode2,
  FolderGit2,
  GitCommitHorizontal,
  History,
  RefreshCw,
  X,
} from 'lucide-react';
import { usePluginI18n } from './i18n';
import { focusMonacoEditorInput, resolveListNavigationKey } from './keyboard-navigation';
import {
  formatRelativeTimelineTime,
  resolveTimelineScope,
  splitUnifiedDiffByFile,
  type TimelineCommitDiffFile,
  type TimelineCommitDiffResponse,
  type TimelineCommitEntry,
  type TimelineScope,
} from './timeline-utils';
import { basename, copyText, PLUGIN_ID } from './types';

export interface TimelinePanelProps {
  readonly activePath: string | null;
  readonly sdk: AtelierHostSDK;
  readonly projectId: string | null;
  readonly onOpenFile?: (path: string) => void;
}

const TIMELINE_HEIGHT_STORAGE_KEY = 'ce.timeline.height';
const TIMELINE_SCOPE_STORAGE_KEY = 'ce.timeline.scope';
const DEFAULT_TIMELINE_HEIGHT = 220;
const MIN_TIMELINE_HEIGHT = 80;
const FALLBACK_MAX_TIMELINE_HEIGHT = 480;
const KEYBOARD_RESIZE_STEP = 24;
const PAGE_SIZE = 30;

function clampTimelineHeight(value: number, maxHeight: number): number {
  const safeMax = Math.max(MIN_TIMELINE_HEIGHT, Math.round(maxHeight));
  return Math.max(MIN_TIMELINE_HEIGHT, Math.min(safeMax, Math.round(value)));
}

function readStoredTimelineHeight(): number {
  if (typeof window === 'undefined') return DEFAULT_TIMELINE_HEIGHT;
  try {
    const raw = window.localStorage.getItem(TIMELINE_HEIGHT_STORAGE_KEY);
    if (!raw) return DEFAULT_TIMELINE_HEIGHT;
    const parsed = Number.parseInt(raw, 10);
    if (!Number.isFinite(parsed)) return DEFAULT_TIMELINE_HEIGHT;
    return clampTimelineHeight(parsed, FALLBACK_MAX_TIMELINE_HEIGHT);
  } catch {
    return DEFAULT_TIMELINE_HEIGHT;
  }
}

function writeStoredTimelineHeight(height: number): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(TIMELINE_HEIGHT_STORAGE_KEY, String(Math.round(height)));
  } catch {
    // Ignore storage quota or sandbox restrictions.
  }
}

function readStoredTimelineScope(): TimelineScope {
  if (typeof window === 'undefined') return 'file';
  try {
    return window.localStorage.getItem(TIMELINE_SCOPE_STORAGE_KEY) === 'workspace'
      ? 'workspace'
      : 'file';
  } catch {
    return 'file';
  }
}

interface CommitDiffModalState {
  readonly commit: TimelineCommitEntry;
  readonly scopePath: string | null;
  readonly compareWithWorkingTree: boolean;
  readonly loading: boolean;
  readonly error: string | null;
  readonly diff: string;
  readonly files: readonly TimelineCommitDiffFile[];
  readonly binary: boolean;
}

export function TimelinePanel({ activePath, sdk, projectId, onOpenFile }: TimelinePanelProps) {
  const { locale, t } = usePluginI18n();
  const [expanded, setExpanded] = useState(false);
  const [preferredScope, setPreferredScope] = useState<TimelineScope>(() =>
    readStoredTimelineScope(),
  );
  const [commits, setCommits] = useState<readonly TimelineCommitEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [activeIndex, setActiveIndex] = useState(0);
  const [nowMs, setNowMs] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 60_000);
    return () => window.clearInterval(timer);
  }, []);
  const [bodyHeight, setBodyHeight] = useState<number>(() => readStoredTimelineHeight());
  const [resizing, setResizing] = useState(false);
  const [diffModal, setDiffModal] = useState<CommitDiffModalState | null>(null);
  const [expandedDiffFiles, setExpandedDiffFiles] = useState<ReadonlySet<string>>(() => new Set());

  const sectionRef = useRef<HTMLElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);
  const bodyHeightRef = useRef(bodyHeight);
  bodyHeightRef.current = bodyHeight;
  const resizeCleanupRef = useRef<(() => void) | null>(null);
  const reqGenRef = useRef(0);
  const diffReqGenRef = useRef(0);

  const effectiveScope = resolveTimelineScope(preferredScope, activePath);
  const queryPath = effectiveScope === 'file' && activePath ? activePath : undefined;
  const canUseFileScope = Boolean(activePath && !activePath.startsWith('@external/'));

  const closeDiffModal = useCallback(() => {
    diffReqGenRef.current += 1;
    setDiffModal(null);
    setExpandedDiffFiles(new Set());
  }, []);

  useEffect(() => {
    return () => {
      reqGenRef.current += 1;
      diffReqGenRef.current += 1;
      resizeCleanupRef.current?.();
      resizeCleanupRef.current = null;
    };
  }, []);

  // Reset timeline state immediately when switching project or active query scope,
  // even while the panel is collapsed, so stale commits/badges never linger.
  useEffect(() => {
    reqGenRef.current += 1;
    setCommits([]);
    setHasMore(false);
    setError(null);
    setActiveIndex(0);
    setLoading(false);
    setLoadingMore(false);
  }, [projectId, queryPath]);

  // Close any open commit diff modal when switching projects.
  useEffect(() => {
    diffReqGenRef.current += 1;
    setDiffModal(null);
    setExpandedDiffFiles(new Set());
  }, [projectId]);

  const computeMaxHeight = useCallback((): number => {
    const parentHeight = sectionRef.current?.parentElement?.clientHeight ?? 0;
    if (parentHeight > 180) {
      return Math.max(MIN_TIMELINE_HEIGHT, Math.floor(parentHeight * 0.72) - 32);
    }
    return FALLBACK_MAX_TIMELINE_HEIGHT;
  }, []);

  const fetchCommits = useCallback(
    async (opts?: { readonly append?: boolean; readonly skip?: number }) => {
      if (!projectId) {
        setCommits([]);
        setHasMore(false);
        setError(null);
        return;
      }
      const append = Boolean(opts?.append);
      const skip = opts?.skip ?? 0;
      const gen = ++reqGenRef.current;
      if (append) setLoadingMore(true);
      else setLoading(true);
      setError(null);
      try {
        const res = await sdk.worker.call<{ readonly commits?: readonly TimelineCommitEntry[] }>(
          'git.log',
          {
            limit: PAGE_SIZE + 1,
            ...(skip > 0 ? { skip } : {}),
            ...(queryPath ? { path: queryPath } : {}),
          },
          { projectId },
        );
        if (reqGenRef.current !== gen) return;
        const rawList = Array.isArray(res?.commits) ? res.commits : [];
        const more = rawList.length > PAGE_SIZE;
        const pageItems = more ? rawList.slice(0, PAGE_SIZE) : rawList;
        setHasMore(more);
        setCommits((prev) => (append ? [...prev, ...pageItems] : pageItems));
        if (!append) setActiveIndex(0);
      } catch (err) {
        if (reqGenRef.current !== gen) return;
        setError(err instanceof Error ? err.message : String(err));
        if (!append) {
          setCommits([]);
          setHasMore(false);
        }
      } finally {
        if (reqGenRef.current === gen) {
          setLoading(false);
          setLoadingMore(false);
        }
      }
    },
    [projectId, queryPath, sdk],
  );

  useEffect(() => {
    if (!expanded) return;
    void fetchCommits({ append: false, skip: 0 });
  }, [expanded, fetchCommits]);

  const handleToggleScope = useCallback(() => {
    if (!canUseFileScope) return;
    setPreferredScope((prev) => {
      const next: TimelineScope = prev === 'file' ? 'workspace' : 'file';
      try {
        window.localStorage.setItem(TIMELINE_SCOPE_STORAGE_KEY, next);
      } catch {
        // Ignore storage restrictions.
      }
      return next;
    });
  }, [canUseFileScope]);

  const handleResizePointerDown = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      if (event.button !== 0) return;
      event.preventDefault();
      resizeCleanupRef.current?.();

      const startY = event.clientY;
      const startHeight = bodyHeightRef.current;
      const maxHeight = computeMaxHeight();
      let latestHeight = startHeight;
      const prevCursor = typeof document !== 'undefined' ? document.body.style.cursor : '';
      const prevUserSelect = typeof document !== 'undefined' ? document.body.style.userSelect : '';
      if (typeof document !== 'undefined') {
        document.body.style.cursor = 'row-resize';
        document.body.style.userSelect = 'none';
      }
      setResizing(true);

      const handleMove = (moveEvent: PointerEvent) => {
        const deltaY = startY - moveEvent.clientY;
        latestHeight = clampTimelineHeight(startHeight + deltaY, maxHeight);
        setBodyHeight(latestHeight);
      };

      const finish = () => {
        window.removeEventListener('pointermove', handleMove);
        window.removeEventListener('pointerup', finish);
        window.removeEventListener('pointercancel', finish);
        if (typeof document !== 'undefined') {
          document.body.style.cursor = prevCursor;
          document.body.style.userSelect = prevUserSelect;
        }
        resizeCleanupRef.current = null;
        setResizing(false);
        writeStoredTimelineHeight(latestHeight);
      };

      window.addEventListener('pointermove', handleMove);
      window.addEventListener('pointerup', finish);
      window.addEventListener('pointercancel', finish);
      resizeCleanupRef.current = finish;
    },
    [computeMaxHeight],
  );

  const handleResizeDoubleClick = useCallback(() => {
    const next = clampTimelineHeight(DEFAULT_TIMELINE_HEIGHT, computeMaxHeight());
    setBodyHeight(next);
    writeStoredTimelineHeight(next);
  }, [computeMaxHeight]);

  const handleResizeKeyDown = useCallback(
    (event: ReactKeyboardEvent<HTMLDivElement>) => {
      const maxHeight = computeMaxHeight();
      let next: number | null = null;
      if (event.key === 'ArrowUp') {
        next = clampTimelineHeight(bodyHeightRef.current + KEYBOARD_RESIZE_STEP, maxHeight);
      } else if (event.key === 'ArrowDown') {
        next = clampTimelineHeight(bodyHeightRef.current - KEYBOARD_RESIZE_STEP, maxHeight);
      } else if (event.key === 'Home') {
        next = MIN_TIMELINE_HEIGHT;
      } else if (event.key === 'End') {
        next = maxHeight;
      } else if (event.key === 'Enter' || event.key === ' ') {
        next = clampTimelineHeight(DEFAULT_TIMELINE_HEIGHT, maxHeight);
      }
      if (next !== null) {
        event.preventDefault();
        setBodyHeight(next);
        writeStoredTimelineHeight(next);
      }
    },
    [computeMaxHeight],
  );

  const openCommitDiff = useCallback(
    async (
      commit: TimelineCommitEntry,
      scopePath: string | null,
      compareWithWorkingTree = false,
    ) => {
      if (!projectId) return;
      const gen = ++diffReqGenRef.current;
      setDiffModal({
        commit,
        scopePath,
        compareWithWorkingTree,
        loading: true,
        error: null,
        diff: '',
        files: [],
        binary: false,
      });
      setExpandedDiffFiles(new Set());
      try {
        const res = await sdk.worker.call<TimelineCommitDiffResponse>(
          'git.commitDiff',
          {
            oid: commit.oid,
            ...(scopePath ? { path: scopePath } : {}),
            ...(scopePath && compareWithWorkingTree ? { compareWithWorkingTree: true } : {}),
          },
          { projectId },
        );
        if (diffReqGenRef.current !== gen) return;
        const nextDiff = typeof res?.diff === 'string' ? res.diff : '';
        const nextFiles = Array.isArray(res?.files) ? res.files : [];
        const nextBinary = Boolean(res?.binary);
        const sections = splitUnifiedDiffByFile(nextDiff);
        if (sections.length > 0 && sections[0]) {
          setExpandedDiffFiles(new Set([`${sections[0].path}#0`]));
        }
        setDiffModal({
          commit,
          scopePath,
          compareWithWorkingTree,
          loading: false,
          error: null,
          diff: nextDiff,
          files: nextFiles,
          binary: nextBinary,
        });
      } catch (err) {
        if (diffReqGenRef.current !== gen) return;
        setDiffModal({
          commit,
          scopePath,
          compareWithWorkingTree,
          loading: false,
          error: err instanceof Error ? err.message : String(err),
          diff: '',
          files: [],
          binary: false,
        });
      }
    },
    [projectId, sdk],
  );

  const safeActiveIndex =
    commits.length > 0 ? Math.min(Math.max(activeIndex, 0), commits.length - 1) : -1;

  useEffect(() => {
    if (!expanded || safeActiveIndex < 0 || !listRef.current) return;
    const activeEl = listRef.current.querySelector<HTMLElement>('[data-active="true"]');
    activeEl?.scrollIntoView({ block: 'nearest' });
  }, [expanded, safeActiveIndex]);

  const handleTimelineKeyDown = useCallback(
    (event: ReactKeyboardEvent<HTMLElement>) => {
      const nav = resolveListNavigationKey(event.key, safeActiveIndex, commits.length);
      if (nav.action === 'move') {
        event.preventDefault();
        setActiveIndex(nav.nextIndex);
      } else if (nav.action === 'select') {
        const target = commits[nav.nextIndex];
        if (target) {
          event.preventDefault();
          void openCommitDiff(target, queryPath ?? null, false);
        }
      } else if (nav.action === 'escape') {
        event.preventDefault();
        focusMonacoEditorInput();
      }
    },
    [commits, openCommitDiff, queryPath, safeActiveIndex],
  );

  const diffSections = useMemo(
    () => (diffModal && !diffModal.loading ? splitUnifiedDiffByFile(diffModal.diff) : []),
    [diffModal],
  );

  const statusByPath = useMemo(() => {
    const map = new Map<string, string>();
    for (const f of diffModal?.files ?? []) {
      map.set(f.path, f.status);
    }
    return map;
  }, [diffModal]);

  const scopeLabel =
    effectiveScope === 'file' && activePath ? basename(activePath) : t('timeline.scopeWorkspace');

  const portalRoot = typeof document !== 'undefined' ? document.body : null;
  const DiffBlock = sdk.ui.components.DiffBlock as
    | ComponentType<AtelierHostDiffBlockProps>
    | undefined;

  return (
    <section ref={sectionRef} className="ce-timeline-section" aria-label={t('timeline.title')}>
      {expanded && (
        <div
          role="separator"
          aria-orientation="horizontal"
          aria-label={t('timeline.resizeAria')}
          aria-valuemin={MIN_TIMELINE_HEIGHT}
          aria-valuemax={computeMaxHeight()}
          aria-valuenow={bodyHeight}
          tabIndex={0}
          title={t('timeline.resizeTitle')}
          className="ce-timeline-resizer"
          data-resizing={resizing || undefined}
          onPointerDown={handleResizePointerDown}
          onDoubleClick={handleResizeDoubleClick}
          onKeyDown={handleResizeKeyDown}
        />
      )}
      <div className="ce-timeline-header-row">
        <button
          type="button"
          className="ce-timeline-header-toggle"
          aria-expanded={expanded}
          onClick={() => setExpanded((prev) => !prev)}
        >
          {expanded ? (
            <ChevronDown size={12} aria-hidden="true" />
          ) : (
            <ChevronRight size={12} aria-hidden="true" />
          )}
          <History size={12} aria-hidden="true" />
          <span className="ce-timeline-title">{t('timeline.title')}</span>
          <span className="ce-timeline-scope-tag" title={queryPath || t('timeline.scopeWorkspace')}>
            {scopeLabel}
          </span>
        </button>
        <div className="ce-timeline-header-actions">
          {expanded && (
            <>
              {canUseFileScope && (
                <button
                  type="button"
                  className="ce-timeline-action-btn"
                  data-active={effectiveScope === 'workspace' || undefined}
                  aria-label={
                    effectiveScope === 'file'
                      ? t('timeline.switchToWorkspace')
                      : t('timeline.switchToFile')
                  }
                  title={
                    effectiveScope === 'file'
                      ? t('timeline.switchToWorkspace')
                      : t('timeline.switchToFile')
                  }
                  onClick={handleToggleScope}
                >
                  {effectiveScope === 'file' ? (
                    <FolderGit2 size={12} aria-hidden="true" />
                  ) : (
                    <FileCode2 size={12} aria-hidden="true" />
                  )}
                </button>
              )}
              <button
                type="button"
                className="ce-timeline-action-btn"
                aria-label={t('timeline.refresh')}
                title={t('timeline.refresh')}
                disabled={loading}
                onClick={() => void fetchCommits({ append: false, skip: 0 })}
              >
                <RefreshCw
                  size={12}
                  className={loading ? 'ce-spin' : undefined}
                  aria-hidden="true"
                />
              </button>
            </>
          )}
          {commits.length > 0 && <span className="ce-timeline-count">{commits.length}</span>}
        </div>
      </div>

      {expanded && (
        <div
          className="ce-timeline-body"
          style={{ height: `${bodyHeight}px` }}
          onKeyDown={handleTimelineKeyDown}
        >
          <div
            ref={listRef}
            className="ce-timeline-list"
            role="listbox"
            aria-label={t('timeline.title')}
          >
            {loading && commits.length === 0 ? (
              <div className="ce-timeline-empty">{t('timeline.loading')}</div>
            ) : error ? (
              <div className="ce-timeline-empty ce-timeline-empty--error">{error}</div>
            ) : commits.length === 0 ? (
              <div className="ce-timeline-empty">{t('timeline.empty')}</div>
            ) : (
              <>
                {commits.map((commit, idx) => {
                  const shortOid = commit.oid.slice(0, 7);
                  const relTime = formatRelativeTimelineTime(commit.authoredAt, nowMs, locale);
                  const isActive = idx === safeActiveIndex;
                  const tooltip = `${shortOid} · ${commit.summary}\n${commit.author} · ${commit.authoredAt}`;
                  return (
                    <button
                      key={commit.oid}
                      type="button"
                      role="option"
                      aria-selected={isActive}
                      data-active={isActive || undefined}
                      className="ce-timeline-item"
                      title={tooltip}
                      onClick={() => {
                        setActiveIndex(idx);
                        void openCommitDiff(commit, queryPath ?? null, false);
                      }}
                    >
                      <GitCommitHorizontal
                        size={13}
                        className="ce-timeline-commit-icon"
                        aria-hidden="true"
                      />
                      <span className="ce-timeline-summary">{commit.summary || shortOid}</span>
                      <span className="ce-timeline-meta">{relTime || commit.author}</span>
                    </button>
                  );
                })}
                {hasMore && (
                  <button
                    type="button"
                    className="ce-timeline-load-more"
                    disabled={loadingMore}
                    onClick={() => void fetchCommits({ append: true, skip: commits.length })}
                  >
                    {loadingMore ? t('timeline.loading') : t('timeline.loadMore')}
                  </button>
                )}
              </>
            )}
          </div>
        </div>
      )}

      {diffModal &&
        portalRoot &&
        createPortal(
          <div
            data-plugin-id={PLUGIN_ID}
            className="ce-portal-layer ce-dialog-backdrop"
            onMouseDown={(e) => {
              if (e.target === e.currentTarget) closeDiffModal();
            }}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.stopPropagation();
                closeDiffModal();
              }
            }}
          >
            <div
              className="ce-compare-dialog ce-timeline-diff-dialog"
              role="dialog"
              aria-modal="true"
              aria-label={t('timeline.diffTitle')}
            >
              <div className="ce-compare-header">
                <div className="ce-compare-title-group">
                  <GitCommitHorizontal size={14} aria-hidden="true" />
                  <span className="ce-timeline-diff-oid">{diffModal.commit.oid.slice(0, 8)}</span>
                  <span className="ce-compare-path" title={diffModal.commit.summary}>
                    {diffModal.commit.summary}
                  </span>
                  {diffModal.scopePath ? (
                    <span className="ce-timeline-diff-scope" title={diffModal.scopePath}>
                      {basename(diffModal.scopePath)}
                    </span>
                  ) : diffModal.files.length > 0 ? (
                    <span className="ce-timeline-diff-scope">
                      {t('timeline.filesCount', { count: diffModal.files.length })}
                    </span>
                  ) : null}
                </div>
                <div className="ce-compare-actions">
                  {diffModal.scopePath && (
                    <button
                      type="button"
                      className="ce-btn ce-btn-outline"
                      disabled={diffModal.loading}
                      onClick={() =>
                        void openCommitDiff(
                          diffModal.commit,
                          diffModal.scopePath,
                          !diffModal.compareWithWorkingTree,
                        )
                      }
                    >
                      <span>
                        {diffModal.compareWithWorkingTree
                          ? t('timeline.showCommitDiff')
                          : t('timeline.compareWithWorkingTree')}
                      </span>
                    </button>
                  )}
                  <button
                    type="button"
                    className="ce-btn ce-btn-outline"
                    onClick={() => {
                      void copyText(diffModal.commit.oid);
                      sdk.ui.toast({
                        message: t('timeline.copiedOid', { oid: diffModal.commit.oid.slice(0, 8) }),
                        tone: 'info',
                        durationMs: 2000,
                      });
                    }}
                  >
                    <Copy size={12} aria-hidden="true" />
                    <span>{t('timeline.copyHash')}</span>
                  </button>
                  <button
                    type="button"
                    className="ce-icon-btn"
                    aria-label={t('explorer.compareClose')}
                    title={t('explorer.compareClose')}
                    onClick={closeDiffModal}
                  >
                    <X size={14} aria-hidden="true" />
                  </button>
                </div>
              </div>

              <div className="ce-timeline-diff-meta-bar">
                <span>{diffModal.commit.author}</span>
                <span aria-hidden="true">·</span>
                <span>{diffModal.commit.authoredAt}</span>
                {diffModal.scopePath && diffModal.compareWithWorkingTree && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="ce-timeline-diff-mode-pill">
                      {t('timeline.workingTreeModeBadge')}
                    </span>
                  </>
                )}
              </div>

              <div className="ce-compare-body ce-timeline-diff-body">
                {diffModal.loading ? (
                  <div className="ce-empty">{t('timeline.diffLoading')}</div>
                ) : diffModal.error ? (
                  <div className="ce-error" role="alert">
                    {diffModal.error}
                  </div>
                ) : diffSections.length === 0 ? (
                  <div className="ce-empty">
                    {diffModal.binary ? t('timeline.diffBinary') : t('timeline.diffEmpty')}
                  </div>
                ) : diffSections.length === 1 && diffSections[0] ? (
                  diffSections[0].binary ? (
                    <div className="ce-empty">{t('timeline.diffBinary')}</div>
                  ) : DiffBlock ? (
                    <DiffBlock
                      diff={diffSections[0].diff}
                      filePath={diffSections[0].path}
                      defaultMode="split"
                      labels={{
                        unified: t('explorer.compareUnified'),
                        split: t('explorer.compareSplit'),
                        empty: t('timeline.diffEmpty'),
                      }}
                    />
                  ) : (
                    <pre className="ce-compare-fallback">{diffSections[0].diff}</pre>
                  )
                ) : (
                  <div className="ce-timeline-diff-files">
                    {diffSections.map((section, idx) => {
                      const sectionKey = `${section.path}#${idx}`;
                      const isOpen = expandedDiffFiles.has(sectionKey);
                      const statusCode = statusByPath.get(section.path) ?? 'M';
                      return (
                        <div key={sectionKey} className="ce-timeline-diff-file-card">
                          <div className="ce-timeline-diff-file-header">
                            <button
                              type="button"
                              className="ce-timeline-diff-file-toggle"
                              aria-expanded={isOpen}
                              onClick={() => {
                                setExpandedDiffFiles((prev) => {
                                  const next = new Set(prev);
                                  if (next.has(sectionKey)) next.delete(sectionKey);
                                  else next.add(sectionKey);
                                  return next;
                                });
                              }}
                            >
                              {isOpen ? (
                                <ChevronDown size={13} aria-hidden="true" />
                              ) : (
                                <ChevronRight size={13} aria-hidden="true" />
                              )}
                              <span className="ce-timeline-diff-file-name">
                                {basename(section.path)}
                              </span>
                              <span className="ce-timeline-diff-file-path">{section.path}</span>
                              <span className="ce-timeline-diff-file-status">{statusCode}</span>
                              <span className="ce-compare-stats">
                                <span className="ce-compare-stat-add">{`+${section.additions}`}</span>
                                <span className="ce-compare-stat-del">{`-${section.deletions}`}</span>
                              </span>
                            </button>
                            {onOpenFile && statusCode !== 'D' && (
                              <button
                                type="button"
                                className="ce-icon-btn ce-icon-btn--sm"
                                title={t('timeline.openFile')}
                                aria-label={t('timeline.openFile')}
                                onClick={() => {
                                  onOpenFile(section.path);
                                  closeDiffModal();
                                }}
                              >
                                <ExternalLink size={12} aria-hidden="true" />
                              </button>
                            )}
                          </div>
                          {isOpen && (
                            <div className="ce-timeline-diff-file-body">
                              {section.binary ? (
                                <div className="ce-empty">{t('timeline.diffBinary')}</div>
                              ) : DiffBlock ? (
                                <DiffBlock
                                  diff={section.diff}
                                  filePath={section.path}
                                  defaultMode="split"
                                  labels={{
                                    unified: t('explorer.compareUnified'),
                                    split: t('explorer.compareSplit'),
                                    empty: t('timeline.diffEmpty'),
                                  }}
                                />
                              ) : (
                                <pre className="ce-compare-fallback">{section.diff}</pre>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          </div>,
          portalRoot,
        )}
    </section>
  );
}
