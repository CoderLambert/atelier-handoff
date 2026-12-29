/**
 * @file 提交详情中的按需单文件差异卡片。
 * @implementation 折叠态仅渲染摘要元数据零请求；展开后结合 IntersectionObserver 视口懒加载单文件 patch，并复用 PatchFileCard 展示差异表格。
 * @updated 2026-12-28T23:59:00-08:00
 */
import { useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { Button } from '@components/ui/button';
import { useUiTranslation } from '@/i18n';
import { useGitCommitFileDiff } from '@/use-query/git/use-git-commit-file-diff';
import type { GitCommitFileSummary } from '@shared/git/git-workbench';
import { describeGitPatch } from '../diff-model';
import { PatchFileCard } from '../diff';
import { GitFileActions } from '../files/actions';
import type { GitOpenFile } from '../open-file';

export interface CommitFileCardProps {
  projectId: string;
  worktreeId: string;
  commitOid: string;
  summary: GitCommitFileSummary;
  split: boolean;
  collapsible: boolean;
  isCollapsed: boolean;
  onToggleCollapse: () => void;
  onOpenFile: (file: GitOpenFile) => void;
  scrollRootRef?: RefObject<HTMLDivElement | null>;
  showToast?: (message: string, type?: 'success' | 'error', stderr?: string) => void;
}

export function CommitFileCard({
  projectId,
  worktreeId,
  commitOid,
  summary,
  split,
  collapsible,
  isCollapsed,
  onToggleCollapse,
  onOpenFile,
  scrollRootRef,
  showToast,
}: CommitFileCardProps) {
  const { t, locale } = useUiTranslation('git');
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [inView, setInView] = useState(() => typeof IntersectionObserver === 'undefined');

  useEffect(() => {
    if (isCollapsed || inView) return;
    const node = containerRef.current;
    if (!node || typeof IntersectionObserver === 'undefined') {
      setInView(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setInView(true);
          observer.disconnect();
        }
      },
      { root: scrollRootRef?.current ?? null, rootMargin: '400px 0px' },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [isCollapsed, inView, scrollRootRef]);

  const diffQuery = useGitCommitFileDiff(
    projectId,
    commitOid,
    summary.path,
    summary.previousPath,
    !isCollapsed && inView && !summary.binary,
  );

  const format = useMemo(() => new Intl.NumberFormat(locale), [locale]);
  const isDeleted = summary.status === 'D';

  const actions = (
    <GitFileActions
      projectId={projectId}
      worktreeId={worktreeId}
      target={{
        kind: 'history',
        commitOid,
        path: summary.path,
        source: isDeleted ? 'parent' : 'commit',
      }}
      revealPath={isDeleted ? undefined : summary.path}
      onRevealFailed={showToast}
      onOpenFile={onOpenFile}
    />
  );

  const patchText = diffQuery.data?.text;
  const parsedFile = useMemo(() => {
    if (!patchText) return null;
    const files = describeGitPatch(patchText, summary.path);
    return files[0] ?? null;
  }, [patchText, summary.path]);

  const titleLabel = summary.previousPath
    ? `${summary.previousPath} → ${summary.path}`
    : summary.path;

  if (!isCollapsed && parsedFile) {
    const lineCount = parsedFile.kind === 'text' ? parsedFile.added + parsedFile.removed : 0;
    const shouldHighlight = lineCount <= 350;
    return (
      <div ref={containerRef}>
        <PatchFileCard
          file={parsedFile}
          filename={summary.path}
          highlight={shouldHighlight}
          split={split}
          actions={actions}
          collapsible={collapsible}
          isCollapsed={false}
          onToggleCollapse={onToggleCollapse}
        />
      </div>
    );
  }

  return (
    <div ref={containerRef}>
      <section className="git-patch-file">
        <div className="git-patch-head">
          {collapsible ? (
            <button
              type="button"
              className="flex items-center gap-2 min-w-0 flex-1 text-left bg-transparent border-0 p-0 cursor-pointer text-inherit"
              aria-expanded={!isCollapsed}
              aria-label={t(isCollapsed ? 'diff.expandFile' : 'diff.collapseFile')}
              onClick={onToggleCollapse}
            >
              <span className="git-patch-collapse-btn" aria-hidden="true">
                {isCollapsed ? (
                  <ChevronRight className="w-3.5 h-3.5" />
                ) : (
                  <ChevronDown className="w-3.5 h-3.5" />
                )}
              </span>
              <span className="git-patch-path" title={titleLabel}>
                {titleLabel}
              </span>
            </button>
          ) : (
            <span className="git-patch-path" title={titleLabel}>
              {titleLabel}
            </span>
          )}
          {summary.binary ? (
            <span className="git-patch-stats text-muted-foreground">{t('diff.binary')}</span>
          ) : (
            <span className="git-patch-stats">
              {summary.added !== null && summary.added > 0 && (
                <span className="git-diff-added">+{format.format(summary.added)}</span>
              )}
              {summary.removed !== null && summary.removed > 0 && (
                <span className="git-diff-removed">−{format.format(summary.removed)}</span>
              )}
            </span>
          )}
          <div className="git-file-actions">{actions}</div>
        </div>

        {!isCollapsed && (
          <div className="p-4 text-xs text-muted-foreground">
            {diffQuery.error ? (
              <div className="flex items-center justify-between gap-3 text-destructive">
                <span className="truncate">
                  {diffQuery.error instanceof Error
                    ? diffQuery.error.message
                    : String(diffQuery.error)}
                </span>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => void diffQuery.refetch()}
                >
                  {t('board.retry')}
                </Button>
              </div>
            ) : summary.binary || (diffQuery.data && !parsedFile) ? (
              <p className="git-diff-note m-0">
                {t(summary.binary || diffQuery.data?.binary ? 'diff.binary' : 'diff.empty')}
              </p>
            ) : (
              <span className="animate-pulse">{t('board.loading')}</span>
            )}
          </div>
        )}
      </section>
    </div>
  );
}
