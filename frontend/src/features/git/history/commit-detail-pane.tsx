/**
 * @file 展示选中提交的差异详情与文件操作。
 * @implementation 先拉取轻量提交文件摘要，采用同步派生折叠状态按需懒加载单文件 Diff，支持文件筛选、全部展开/折叠与行内/分栏对比。
 * @updated 2026-12-28T23:56:00-08:00
 */
import { useCallback, useMemo, useRef, useState } from 'react';
import { Check, ChevronsDown, ChevronsUp, Copy, X } from 'lucide-react';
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
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);

  const format = useMemo(() => new Intl.NumberFormat(locale), [locale]);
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

  const handleCopyHash = useCallback(() => {
    void navigator.clipboard.writeText(commitOid).then(() => {
      setCopied(true);
      showToast?.(t('diff.hashCopied'), 'success');
      setTimeout(() => setCopied(false), 2000);
    });
  }, [commitOid, showToast, t]);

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
    <div className="flex flex-col h-full min-h-0 bg-card overflow-hidden">
      {/* 1. 顶部提交摘要与关闭按钮 */}
      <div className="git-commit-detail-header">
        <div className="git-commit-detail-top-row">
          <div className="flex items-center gap-2 min-w-0">
            <span className="git-commit-hash-pill" title={commitOid}>
              <code>{commitOid.slice(0, 10)}</code>
            </span>
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              className="h-6 w-6 text-muted-foreground hover:text-foreground"
              aria-label={t('diff.copyHash')}
              title={t('diff.copyHash')}
              onClick={handleCopyHash}
            >
              {copied ? (
                <Check className="w-3.5 h-3.5 text-primary" aria-hidden="true" />
              ) : (
                <Copy className="w-3.5 h-3.5" aria-hidden="true" />
              )}
            </Button>
          </div>

          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            className="h-6 w-6 text-muted-foreground hover:text-foreground"
            onClick={onClose}
            aria-label={t('diff.closeDetail')}
            title={t('diff.closeDetail')}
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </Button>
        </div>

        {commitInfo && (
          <div className="git-commit-subject truncate" title={commitInfo.subject}>
            {commitInfo.subject}
          </div>
        )}

        <div className="git-commit-meta">
          {commitInfo && <span>{commitInfo.author}</span>}
          {commitInfo && <span>·</span>}
          <span>{t('diff.filesCount', { count: files.length })}</span>
          <span className="git-diff-added font-mono text-xs">+{format.format(totalAdded)}</span>
          <span className="git-diff-removed font-mono text-xs">−{format.format(totalRemoved)}</span>
        </div>
      </div>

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
                className="min-w-0 max-w-full"
                aria-label={t('diff.filePicker')}
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent position="popper" className="max-w-[min(34rem,80vw)]">
                <SelectGroup>
                  <SelectItem value="all">{t('diff.allFiles', { count: files.length })}</SelectItem>
                  {uniquePaths.map((path) => (
                    <SelectItem key={path} value={'file:' + path}>
                      <span title={path} className="truncate">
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
        <div className="flex-1 min-h-0 p-8 text-center text-xs text-muted-foreground animate-pulse">
          {t('board.loading')}
        </div>
      ) : summaryQuery.error ? (
        <div className="flex-1 min-h-0 p-6 text-center text-xs text-destructive">
          <p>
            {summaryQuery.error instanceof Error
              ? summaryQuery.error.message
              : String(summaryQuery.error)}
          </p>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="mt-3"
            onClick={() => void summaryQuery.refetch()}
          >
            {t('board.retry')}
          </Button>
        </div>
      ) : displayedFiles.length === 0 ? (
        <div className="flex-1 min-h-0 p-8 text-center text-xs text-muted-foreground">
          {t('diff.empty')}
        </div>
      ) : (
        <div
          ref={scrollContainerRef}
          className="git-diff-code"
          role="region"
          aria-label={t('diff.preview')}
          tabIndex={0}
        >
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
      )}
    </div>
  );
}
