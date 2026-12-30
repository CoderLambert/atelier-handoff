/**
 * @file Code Explorer IDE 侧栏底部可折叠、可上下拖拽调整高度的 VS Code 风格时间线（Timeline）面板。
 * @implementation 薄协调层：组合 useTimelineResize、TimelineCommitList 与 CommitDiffModal，支持当前文件/工作区作用域切换、分页加载与键盘导航。
 * @updated 2026-12-29T23:45:00-08:00
 */
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from 'react';
import type { AtelierHostSDK } from '@atelier/plugin-sdk';
import { ChevronDown, ChevronRight, FileCode2, FolderGit2, History, RefreshCw } from 'lucide-react';
import { HostTooltip } from './host-ui-registry';
import { usePluginI18n } from './i18n';
import { focusMonacoEditorInput, resolveListNavigationKey } from './keyboard-navigation';
import { CommitDiffModal, type CommitDiffModalState } from './timeline-panel/CommitDiffModal';
import { TimelineCommitList } from './timeline-panel/TimelineCommitList';
import { useTimelineResize } from './timeline-panel/useTimelineResize';
import {
  MIN_TIMELINE_HEIGHT,
  readStoredTimelineScope,
  resolveTimelineScope,
  splitUnifiedDiffByFile,
  TIMELINE_SCOPE_STORAGE_KEY,
  type TimelineCommitDiffResponse,
  type TimelineCommitEntry,
  type TimelineScope,
} from './timeline-utils';
import { basename } from './types';

export interface TimelinePanelProps {
  readonly activePath: string | null;
  readonly sdk: AtelierHostSDK;
  readonly projectId: string | null;
  readonly onOpenFile?: (path: string) => void;
}

const PAGE_SIZE = 30;

export function TimelinePanel({ activePath, sdk, projectId, onOpenFile }: TimelinePanelProps) {
  const { t } = usePluginI18n();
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
  const [diffModal, setDiffModal] = useState<CommitDiffModalState | null>(null);
  const [expandedDiffFiles, setExpandedDiffFiles] = useState<ReadonlySet<string>>(() => new Set());
  const sectionRef = useRef<HTMLElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);
  const reqGenRef = useRef(0);
  const diffReqGenRef = useRef(0);

  const {
    bodyHeight,
    resizing,
    computeMaxHeight,
    handleResizePointerDown,
    handleResizeDoubleClick,
    handleResizeKeyDown,
  } = useTimelineResize(sectionRef);

  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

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

  const handleToggleDiffFile = useCallback((sectionKey: string) => {
    setExpandedDiffFiles((prev) => {
      const next = new Set(prev);
      if (next.has(sectionKey)) next.delete(sectionKey);
      else next.add(sectionKey);
      return next;
    });
  }, []);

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

  return (
    <section ref={sectionRef} className="ce-timeline-section" aria-label={t('timeline.title')}>
      {expanded && (
        <HostTooltip content={t('timeline.resizeTitle')}>
          <div
            role="separator"
            aria-orientation="horizontal"
            aria-label={t('timeline.resizeAria')}
            aria-valuemin={MIN_TIMELINE_HEIGHT}
            aria-valuemax={computeMaxHeight()}
            aria-valuenow={bodyHeight}
            tabIndex={0}
            className="ce-timeline-resizer"
            data-resizing={resizing || undefined}
            onPointerDown={handleResizePointerDown}
            onDoubleClick={handleResizeDoubleClick}
            onKeyDown={handleResizeKeyDown}
          />
        </HostTooltip>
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
          <HostTooltip content={queryPath || t('timeline.scopeWorkspace')}>
            <span className="ce-timeline-scope-tag">{scopeLabel}</span>
          </HostTooltip>
        </button>
        <div className="ce-timeline-header-actions">
          {expanded && (
            <>
              {canUseFileScope && (
                <HostTooltip
                  content={
                    effectiveScope === 'file'
                      ? t('timeline.switchToWorkspace')
                      : t('timeline.switchToFile')
                  }
                >
                  <button
                    type="button"
                    className="ce-timeline-action-btn"
                    data-active={effectiveScope === 'workspace' || undefined}
                    aria-label={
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
                </HostTooltip>
              )}
              <HostTooltip content={t('timeline.refresh')}>
                <button
                  type="button"
                  className="ce-timeline-action-btn"
                  aria-label={t('timeline.refresh')}
                  disabled={loading}
                  onClick={() => void fetchCommits({ append: false, skip: 0 })}
                >
                  <RefreshCw
                    size={12}
                    className={loading ? 'ce-spin' : undefined}
                    aria-hidden="true"
                  />
                </button>
              </HostTooltip>
            </>
          )}
          {commits.length > 0 && <span className="ce-timeline-count">{commits.length}</span>}
        </div>
      </div>

      {expanded && (
        <TimelineCommitList
          listRef={listRef}
          bodyHeight={bodyHeight}
          commits={commits}
          loading={loading}
          loadingMore={loadingMore}
          hasMore={hasMore}
          error={error}
          safeActiveIndex={safeActiveIndex}
          nowMs={nowMs}
          onKeyDown={handleTimelineKeyDown}
          onSelectCommit={(commit, idx) => {
            setActiveIndex(idx);
            void openCommitDiff(commit, queryPath ?? null, false);
          }}
          onLoadMore={() => void fetchCommits({ append: true, skip: commits.length })}
        />
      )}

      {diffModal && (
        <CommitDiffModal
          diffModal={diffModal}
          diffSections={diffSections}
          statusByPath={statusByPath}
          expandedDiffFiles={expandedDiffFiles}
          sdk={sdk}
          onClose={closeDiffModal}
          onToggleCompareWorkingTree={() =>
            void openCommitDiff(
              diffModal.commit,
              diffModal.scopePath,
              !diffModal.compareWithWorkingTree,
            )
          }
          onToggleDiffFile={handleToggleDiffFile}
          onOpenFile={onOpenFile}
        />
      )}
    </section>
  );
}
