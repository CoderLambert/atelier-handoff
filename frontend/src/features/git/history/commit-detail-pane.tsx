/**
 * @file 展示选中提交的差异详情与文件操作。
 * @implementation 支持文件过滤与折叠、行内或左右对比、完整内容预览和本机定位，并确保超大或原始补丁卡片可正确折叠。
 * @updated 2026-12-28T16:47:00-08:00
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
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
import { useGitCommitDiff } from '@/use-query/git/use-git-commit-diff';
import type { GitCommit } from '@shared/git/git-workbench';
import { describeGitPatch, type PatchFile } from '../diff-model';
import { GitDiffLayoutButton, PatchFileCard } from '../diff';
import { GitFileActions } from '../files/actions';
import type { GitOpenFile } from '../open-file';
import { getAllCollapsedKeys, getInitialCollapsedKeys, patchFileKey } from './commit-diff-collapse';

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
  const patch = useGitCommitDiff(projectId, commitOid);
  const [selectedPath, setSelectedPath] = useState<string | null>(null);
  const [collapsedPaths, setCollapsedPaths] = useState<Set<string>>(new Set());
  const [copied, setCopied] = useState(false);
  const [split, setSplit] = useState(false);

  const format = useMemo(() => new Intl.NumberFormat(locale), [locale]);

  // 解析并缓存当前提交的所有文件改动
  const patchText = patch.data?.text;
  const files: PatchFile[] = useMemo(() => {
    if (!patchText) return [];
    return describeGitPatch(patchText, undefined);
  }, [patchText]);

  // 当切换提交时，重置选中文件并按策略默认折叠大文件、超大原始补丁及靠后文件以杜绝卡顿
  useEffect(() => {
    setSelectedPath(null);
    setCollapsedPaths(getInitialCollapsedKeys(files));
  }, [commitOid, files]);

  // 统计总增删行数
  const { totalAdded, totalRemoved } = useMemo(() => {
    let added = 0;
    let removed = 0;
    for (const f of files) {
      if (f.kind === 'text') {
        added += f.added;
        removed += f.removed;
      }
    }
    return { totalAdded: added, totalRemoved: removed };
  }, [files]);

  const handleCopyHash = useCallback(() => {
    void navigator.clipboard.writeText(commitOid).then(() => {
      setCopied(true);
      showToast?.(t('diff.hashCopied'), 'success');
      setTimeout(() => setCopied(false), 2000);
    });
  }, [commitOid, showToast, t]);

  const toggleCollapse = useCallback((key: string) => {
    setCollapsedPaths((prev) => {
      const next = new Set(prev);
      if (next.has(key)) {
        next.delete(key);
      } else {
        next.add(key);
      }
      return next;
    });
  }, []);

  const handleExpandAll = useCallback(() => {
    setCollapsedPaths(new Set());
  }, []);

  const handleCollapseAll = useCallback(() => {
    setCollapsedPaths(getAllCollapsedKeys(files));
  }, [files]);

  // 过滤后的显示文件列表（保留原始索引以确保折叠键稳定一致）
  const displayedFiles = useMemo(() => {
    const indexed = files.map((file, index) => ({ file, key: patchFileKey(file, index) }));
    if (!selectedPath) return indexed;
    const matched = indexed.filter(({ file }) => file.path === selectedPath);
    return matched.length > 0 ? matched : indexed;
  }, [files, selectedPath]);

  const hasExpandedFiles = useMemo(
    () => files.some((file, index) => !collapsedPaths.has(patchFileKey(file, index))),
    [files, collapsedPaths],
  );

  const uniquePaths = useMemo(
    () =>
      Array.from(new Set(files.map((file) => file.path).filter((p): p is string => Boolean(p)))),
    [files],
  );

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
              onValueChange={(value) => setSelectedPath(value === 'all' ? null : value.slice(5))}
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
            {displayedFiles.some(({ file }) => file.kind === 'text') && (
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
                  disabled={collapsedPaths.size === 0}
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
      {patch.isLoading ? (
        <div className="flex-1 min-h-0 p-8 text-center text-xs text-muted-foreground animate-pulse">
          {t('board.loading')}
        </div>
      ) : patch.error ? (
        <div className="flex-1 min-h-0 p-6 text-center text-xs text-destructive">
          <p>{patch.error instanceof Error ? patch.error.message : String(patch.error)}</p>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="mt-3"
            onClick={() => void patch.refetch()}
          >
            {t('board.retry')}
          </Button>
        </div>
      ) : displayedFiles.length === 0 ? (
        <div className="flex-1 min-h-0 p-8 text-center text-xs text-muted-foreground">
          {t(patch.data?.binary ? 'diff.binary' : 'diff.empty')}
        </div>
      ) : (
        <div className="git-diff-code" role="region" aria-label={t('diff.preview')} tabIndex={0}>
          {displayedFiles.map(({ file, key }) => {
            const isCollapsed = selectedPath === null && collapsedPaths.has(key);
            const isSingle = displayedFiles.length === 1;
            const lineCount = file.kind === 'text' ? file.added + file.removed : 0;
            // 超大文件跳过沉重的 Shiki 逐行分词高亮，采用快速纯文本对比渲染
            const shouldHighlight = lineCount <= 350;

            return (
              <PatchFileCard
                key={key}
                file={file}
                filename={file.path}
                highlight={shouldHighlight}
                split={split}
                actions={
                  file.path && (
                    <GitFileActions
                      projectId={projectId}
                      worktreeId={worktreeId}
                      target={{
                        kind: 'history',
                        commitOid,
                        path: file.path,
                        source: file.deleted ? 'parent' : 'commit',
                      }}
                      revealPath={file.deleted ? undefined : file.path}
                      onRevealFailed={showToast}
                      onOpenFile={onOpenFile}
                    />
                  )
                }
                collapsible={!isSingle}
                isCollapsed={isCollapsed}
                onToggleCollapse={() => toggleCollapse(key)}
              />
            );
          })}
        </div>
      )}
    </div>
  );
}
