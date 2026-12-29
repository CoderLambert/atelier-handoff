/**
 * @file 展示选中提交的差异详情与文件操作。
 * @implementation 先拉取轻量提交文件摘要，采用同步派生折叠状态按需懒加载单文件 Diff，支持主题优先的元信息排版、文件筛选、全部展开/折叠、行内/分栏对比与 Esc 快捷关闭。
 * @updated 2026-12-29T00:34:00-08:00
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Check, ChevronsDown, ChevronsUp, Copy, FileDiff, X } from 'lucide-react';
import { Button } from '@components/ui/button';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@components/ui/select';
import { useUiTranslation } from '@/i18n';
import { useGitCommitFiles } from '@/use-query/git/use-git-commit-files';
import type { GitCommit } from '@shared/git/git-workbench';
import { GitDiffLayoutButton } from '../diff';
import type { GitOpenFile } from '../open-file';
import {
  commitFileKey,
  getAllCollapsedSummaryKeys,
  getInitialCollapsedSummaryKeys,
} from './commit-diff-collapse';
import { CommitFileCard } from './commit-file-card';

const LARGE_EXPAND_ALL_NOTICE_THRESHOLD = 30;
const SKELETON_ROWS = [0, 1, 2, 3];

export interface GitCommitDetailPaneProps {
  projectId: string;
  worktreeId: string;
  onOpenFile: (file: GitOpenFile) => void;
  commitOid: string;
  commitInfo?: GitCommit;
  onClose: () => void;
  showToast?: (message: string, type?: 'success' | 'error', stderr?: string) => void;
}

export function GitCommitDetailPane({
  projectId,
  worktreeId,
  onOpenFile,
  commitOid,
  commitInfo,
  onClose,
  showToast,
}: GitCommitDetailPaneProps) {
  const { t, locale } = useUiTranslation('git');
  const summaryQuery = useGitCommitFiles(projectId, commitOid);
  const [selectedState, setSelectedState] = useState<{ oid: string; path: string | null }>({
    oid: commitOid,
    path: null,
  });
  const [collapseOverride, setCollapseOverride] = useState<{
    oid: string;
    map: Map<string, boolean>;
  }>({ oid: commitOid, map: new Map() });
  const [copied, setCopied] = useState(false);
  const [split, setSplit] = useState(false);
  const paneRef = useRef<HTMLDivElement | null>(null);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);

  const format = useMemo(() => new Intl.NumberFormat(locale), [locale]);
  const commitDate = commitInfo?.date;
  const formattedDate = useMemo(() => {
    if (!commitDate) return '';
    const parsed = new Date(commitDate);
    if (Number.isNaN(parsed.getTime())) return commitDate;
    return new Intl.DateTimeFormat(locale, {
      dateStyle: 'medium',
      timeStyle: 'short',
    }).format(parsed);
  }, [commitDate, locale]);

  const selectedPath = selectedState.oid === commitOid ? selectedState.path : null;
  const activeOverrides = collapseOverride.oid === commitOid ? collapseOverride.map : null;

  const files = useMemo(() => summaryQuery.data?.files ?? [], [summaryQuery.data]);
  const totalAdded = summaryQuery.data?.totalAdded ?? 0;
  const totalRemoved = summaryQuery.data?.totalRemoved ?? 0;

  const defaultCollapsed = useMemo(() => getInitialCollapsedSummaryKeys(files), [files]);

  const isKeyCollapsed = useCallback(
    (key: string) => {
      if (activeOverrides?.has(key)) return Boolean(activeOverrides.get(key));
      return defaultCollapsed.has(key);
    },
    [activeOverrides, defaultCollapsed],
  );

  const copyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
    };
  }, []);

  const handleCopyHash = useCallback(() => {
    void navigator.clipboard
      .writeText(commitOid)
      .then(() => {
        setCopied(true);
        showToast?.(t('diff.hashCopied'), 'success');
        if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
        copyTimerRef.current = window.setTimeout(() => {
          copyTimerRef.current = null;
          setCopied(false);
        }, 2000);
      })
      .catch(() => {});
  }, [commitOid, showToast, t]);

  useEffect(() => {
    const node = paneRef.current;
    if (!node) return;
    const target = node.closest<HTMLElement>('.git-history-detail-pane') ?? node;
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape' && !event.defaultPrevented && !event.isComposing) {
        event.stopPropagation();
        onClose();
      }
    };
    target.addEventListener('keydown', onKeyDown);
    return () => target.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const toggleCollapse = useCallback(
    (key: string) => {
      setCollapseOverride((prev) => {
        const nextMap = prev.oid === commitOid ? new Map(prev.map) : new Map<string, boolean>();
        const currentlyCollapsed = nextMap.has(key)
          ? Boolean(nextMap.get(key))
          : defaultCollapsed.has(key);
        nextMap.set(key, !currentlyCollapsed);
        return { oid: commitOid, map: nextMap };
      });
    },
    [commitOid, defaultCollapsed],
  );

  const handleExpandAll = useCallback(() => {
    const nextMap = new Map<string, boolean>();
    files.forEach((file, index) => {
      nextMap.set(commitFileKey(file, index), false);
    });
    setCollapseOverride({ oid: commitOid, map: nextMap });
    if (files.length > LARGE_EXPAND_ALL_NOTICE_THRESHOLD) {
      showToast?.(t('diff.expandAllLargeNotice', { count: files.length }), 'success');
    }
  }, [commitOid, files, showToast, t]);

  const handleCollapseAll = useCallback(() => {
    const nextMap = new Map<string, boolean>();
    for (const key of getAllCollapsedSummaryKeys(files)) {
      nextMap.set(key, true);
    }
    setCollapseOverride({ oid: commitOid, map: nextMap });
  }, [commitOid, files]);

  const displayedFiles = useMemo(() => {
    const indexed = files.map((file, index) => ({ file, key: commitFileKey(file, index) }));
    if (!selectedPath) return indexed;
    const matched = indexed.filter(({ file }) => file.path === selectedPath);
    return matched.length > 0 ? matched : indexed;
  }, [files, selectedPath]);

  const hasExpandedFiles = useMemo(
    () => files.some((file, index) => !isKeyCollapsed(commitFileKey(file, index))),
    [files, isKeyCollapsed],
  );

  const hasCollapsedFiles = useMemo(
    () => files.some((file, index) => isKeyCollapsed(commitFileKey(file, index))),
    [files, isKeyCollapsed],
  );

  const uniquePaths = useMemo(() => Array.from(new Set(files.map((file) => file.path))), [files]);

  return (
    <div ref={paneRef} className="flex flex-col h-full min-h-0 bg-card overflow-hidden">
      {/* 1. 顶部提交主题与元信息轨 */}
      <div className="git-commit-detail-header">
        <div className="git-commit-detail-top-row">
          <h2 className="git-commit-subject m-0" title={commitInfo?.subject ?? commitOid}>
            {commitInfo?.subject ?? commitOid.slice(0, 10)}
          </h2>

          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            className="h-6 w-6 shrink-0 text-muted-foreground hover:text-foreground"
            onClick={onClose}
            aria-label={t('diff.closeDetail')}
            title={t('diff.closeDetail')}
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </Button>
        </div>

        <div className="git-commit-detail-meta">
          <div className="git-commit-meta-identity">
            <button
              type="button"
              className="git-commit-detail-hash-btn"
              onClick={handleCopyHash}
              aria-label={t('diff.copyHash')}
              title={`${t('diff.copyHash')} (${commitOid})`}
            >
              <code>{commitOid.slice(0, 10)}</code>
              {copied ? (
                <Check className="w-3 h-3 text-primary" aria-hidden="true" />
              ) : (
                <Copy className="w-3 h-3 text-muted-foreground" aria-hidden="true" />
              )}
            </button>

            {commitInfo?.author && <span className="truncate">{commitInfo.author}</span>}
            {formattedDate && (
              <>
                <span className="git-commit-meta-sep" aria-hidden="true">
                  ·
                </span>
                <span className="whitespace-nowrap">{formattedDate}</span>
              </>
            )}
          </div>

          {Boolean(summaryQuery.data) && (
            <div className="git-commit-meta-stats">
              <span>{t('diff.filesCount', { count: files.length })}</span>
              {totalAdded > 0 && (
                <span className="git-diff-added font-mono">+{format.format(totalAdded)}</span>
              )}
              {totalRemoved > 0 && (
                <span className="git-diff-removed font-mono">−{format.format(totalRemoved)}</span>
              )}
            </div>
          )}
        </div>
      </div>

      {/* 2. 文件筛选与视图操作栏 */}
      {files.length > 0 && (
        <div className="git-commit-file-bar">
          {files.length > 1 && (
            <Select
              value={selectedPath ? 'file:' + selectedPath : 'all'}
              onValueChange={(value) =>
                setSelectedState({ oid: commitOid, path: value === 'all' ? null : value.slice(5) })
              }
            >
              <SelectTrigger
                size="sm"
                className="min-w-0 max-w-[min(22rem,65%)]"
                aria-label={t('diff.filePicker')}
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent position="popper" className="max-w-[min(34rem,80vw)]">
                <SelectGroup>
                  <SelectItem value="all">{t('diff.allFiles', { count: files.length })}</SelectItem>
                  {uniquePaths.map((path) => (
                    <SelectItem key={path} value={'file:' + path}>
                      <span title={path} className="truncate font-mono text-xs">
                        {path}
                      </span>
                    </SelectItem>
                  ))}
                </SelectGroup>
              </SelectContent>
            </Select>
          )}
          <div className="git-file-actions ms-auto">
            {displayedFiles.some(({ file }) => !file.binary) && (
              <GitDiffLayoutButton split={split} onToggle={() => setSplit(!split)} />
            )}
            {selectedPath === null && files.length > 1 && (
              <>
                {displayedFiles.some(({ file }) => !file.binary) && (
                  <span className="git-commit-toolbar-divider" aria-hidden="true" />
                )}
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-xs"
                  aria-label={t('diff.expandAll')}
                  title={t('diff.expandAll')}
                  disabled={!hasCollapsedFiles}
                  onClick={handleExpandAll}
                >
                  <ChevronsDown aria-hidden="true" />
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-xs"
                  aria-label={t('diff.collapseAll')}
                  title={t('diff.collapseAll')}
                  disabled={!hasExpandedFiles}
                  onClick={handleCollapseAll}
                >
                  <ChevronsUp aria-hidden="true" />
                </Button>
              </>
            )}
          </div>
        </div>
      )}

      {/* 3. 差异内容滚动渲染区 */}
      {summaryQuery.isLoading ? (
        <div
          className="git-commit-files-list flex-1 min-h-0 overflow-hidden animate-pulse motion-reduce:animate-none"
          role="status"
          aria-busy="true"
          aria-label={t('board.loading')}
        >
          {SKELETON_ROWS.map((row) => (
            <div key={row} className="git-commit-file-card">
              <div className="git-commit-file-card-head">
                <div className="git-commit-skeleton-line w-4 h-4 rounded-sm" />
                <div className="git-commit-skeleton-line flex-1 max-w-xs" />
                <div className="git-commit-skeleton-line w-14 ms-auto" />
              </div>
            </div>
          ))}
        </div>
      ) : summaryQuery.error ? (
        <div className="flex-1 min-h-0 flex flex-col items-center justify-center gap-3 p-8 text-center text-xs text-destructive">
          <p className="m-0 max-w-md">
            {summaryQuery.error instanceof Error
              ? summaryQuery.error.message
              : String(summaryQuery.error)}
          </p>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void summaryQuery.refetch()}
          >
            {t('board.retry')}
          </Button>
        </div>
      ) : displayedFiles.length === 0 ? (
        <div className="flex-1 min-h-0 flex flex-col items-center justify-center gap-2 p-8 text-center text-xs text-muted-foreground">
          <FileDiff className="w-6 h-6 opacity-45" aria-hidden="true" />
          <p className="m-0">{t('diff.empty')}</p>
        </div>
      ) : (
        <div
          ref={scrollContainerRef}
          className="git-diff-code"
          role="region"
          aria-label={t('diff.preview')}
          tabIndex={0}
        >
          <div className="git-commit-files-list">
            {displayedFiles.map(({ file, key }) => {
              const isSingle = displayedFiles.length === 1;
              const isCollapsed = selectedPath === null && !isSingle && isKeyCollapsed(key);
              return (
                <CommitFileCard
                  key={`${commitOid}:${key}`}
                  projectId={projectId}
                  worktreeId={worktreeId}
                  commitOid={commitOid}
                  summary={file}
                  split={split}
                  collapsible={!isSingle}
                  isCollapsed={isCollapsed}
                  onToggleCollapse={() => toggleCollapse(key)}
                  onOpenFile={onOpenFile}
                  scrollRootRef={scrollContainerRef}
                  showToast={showToast}
                />
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
