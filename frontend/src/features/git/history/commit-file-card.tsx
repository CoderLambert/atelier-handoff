/**
 * @file 提交详情中的按需单文件差异卡片。
 * @implementation 折叠态与展开态共享统一的 Sticky 单行文件头（状态徽标、目录/文件名主次分层、右对齐等宽行数统计与渐显操作），展开后结合 IntersectionObserver 视口懒加载单文件 patch，按空白选项加载对应补丁。
 * @updated 2027-01-01T01:00:00+08:00
 */
import { useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { Check, ChevronDown } from 'lucide-react';
import { Button } from '@components/ui/button';
import { useUiTranslation } from '@/i18n';
import { useGitCommitFileDiff } from '@/use-query/git/use-git-commit-file-diff';
import type { GitCommitFileSummary } from '@shared/git/git-workbench';
import { describeGitPatch } from '../diff-model';
import { PatchFileCard } from '../diff';
import { GitFileActions } from '../files/actions';
import type { GitOpenFile } from '../open-file';
import { AppTooltip } from '@components/ui/tooltip';

export interface CommitFileCardProps {
  projectId: string;
  worktreeId: string;
  commitOid: string;
  summary: GitCommitFileSummary;
  split: boolean;
  ignoreWhitespace?: boolean;
  collapsible: boolean;
  isCollapsed: boolean;
  onToggleCollapse: () => void;
  onOpenFile: (file: GitOpenFile) => void;
  scrollRootRef?: RefObject<HTMLDivElement | null>;
  cardRef?: (node: HTMLElement | null) => void;
  isActive?: boolean;
  isViewed?: boolean;
  onToggleViewed?: () => void;
  showToast?: (message: string, type?: 'success' | 'error', stderr?: string) => void;
}

const KNOWN_STATUS_KEYS = new Set(['A', 'M', 'D', 'R', 'C', 'T']);

function splitPathParts(path: string): { dir: string; name: string } {
  const slash = path.lastIndexOf('/');
  if (slash === -1) return { dir: '', name: path };
  return { dir: path.slice(0, slash + 1), name: path.slice(slash + 1) };
}

export function CommitFileCard({
  projectId,
  worktreeId,
  commitOid,
  summary,
  split,
  ignoreWhitespace,
  collapsible,
  isCollapsed,
  onToggleCollapse,
  onOpenFile,
  scrollRootRef,
  cardRef,
  isActive,
  isViewed,
  onToggleViewed,
  showToast,
}: CommitFileCardProps) {
  const { t, locale } = useUiTranslation('git');
  const { t: diffT } = useUiTranslation('inspector');
  const containerRef = useRef<HTMLElement | null>(null);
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
    ignoreWhitespace,
  );

  const format = useMemo(() => new Intl.NumberFormat(locale), [locale]);
  const isDeleted = summary.status === 'D';

  const patchText = diffQuery.data?.text;
  const parsedFile = useMemo(() => {
    if (!patchText) return null;
    const files = describeGitPatch(patchText, summary.path);
    return files[0] ?? null;
  }, [patchText, summary.path]);

  const titleLabel = summary.previousPath
    ? `${summary.previousPath} → ${summary.path}`
    : summary.path;
  const { dir, name } = useMemo(() => splitPathParts(summary.path), [summary.path]);

  const statusCode = summary.status.charAt(0).toUpperCase();
  const statusLabel = KNOWN_STATUS_KEYS.has(statusCode)
    ? t(`diff.fileStatus.${statusCode as 'A' | 'M' | 'D' | 'R' | 'C' | 'T'}`)
    : statusCode;

  const toggleLabel = t(isCollapsed ? 'diff.expandFile' : 'diff.collapseFile');

  const pathNode = (
    <>
      <AppTooltip content={statusLabel} side="top">
        <span
          className="git-commit-file-status"
          data-status={statusCode}

          role={collapsible ? undefined : 'img'}
          aria-label={collapsible ? undefined : statusLabel}
          aria-hidden={collapsible ? true : undefined}
        >
          {statusCode}
        </span>
      </AppTooltip>
      <AppTooltip content={titleLabel} side="top">
        <span className="git-commit-file-path">
          {summary.previousPath ? (
            <>
              <span className="git-commit-file-dir">{summary.previousPath}</span>
              <span className="git-commit-file-rename-arrow" aria-hidden="true">
                →
              </span>
              <span className="git-commit-file-name git-commit-file-rename-target">
                {summary.path}
              </span>
            </>
          ) : (
            <>
              {dir && <span className="git-commit-file-dir">{dir}</span>}
              <span className="git-commit-file-name">{name}</span>
            </>
          )}
        </span>
      </AppTooltip>
    </>
  );

  const hasAdded = summary.added !== null && summary.added > 0;
  const hasRemoved = summary.removed !== null && summary.removed > 0;
  const lineCount = parsedFile?.kind === 'text' ? parsedFile.added + parsedFile.removed : 0;

  return (
    <article
      ref={(node) => {
        containerRef.current = node;
        cardRef?.(node);
      }}
      className="git-commit-file-card"
      data-collapsed={isCollapsed ? 'true' : 'false'}
      data-active={isActive ? 'true' : undefined}
      data-viewed={isViewed ? 'true' : undefined}
    >
      <header className="git-commit-file-card-head">
        {collapsible ? (
          <AppTooltip content={toggleLabel} side="top">
            <button
              type="button"
              className="git-commit-file-toggle"
              aria-expanded={!isCollapsed}
              aria-label={`${statusLabel} · ${t('diff.fileAction', { action: toggleLabel, path: titleLabel })}`}

              onClick={onToggleCollapse}
            >
              <span
                className="git-commit-file-chevron"
                data-collapsed={isCollapsed ? 'true' : 'false'}
                aria-hidden="true"
              >
                <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
              </span>
              {pathNode}
            </button>
          </AppTooltip>
        ) : (
          <div className="flex items-center gap-2 min-w-0 flex-1 px-1">{pathNode}</div>
        )}

        <div className="git-commit-file-right">
          <div className="git-commit-file-stats">
            {summary.submodule ? (
              <span className="git-commit-file-badge">{t('diff.submoduleBadge')}</span>
            ) : summary.binary ? (
              <span className="git-commit-file-badge">{t('diff.binaryBadge')}</span>
            ) : (
              <>
                {hasAdded && (
                  <span
                    className="git-diff-added"
                    aria-label={diffT('diff.addedLines', { count: summary.added ?? 0 })}
                  >
                    +{format.format(summary.added ?? 0)}
                  </span>
                )}
                {hasRemoved && (
                  <span
                    className="git-diff-removed"
                    aria-label={diffT('diff.removedLines', { count: summary.removed ?? 0 })}
                  >
                    −{format.format(summary.removed ?? 0)}
                  </span>
                )}
                {!hasAdded && !hasRemoved && <span className="text-muted-foreground">0</span>}
              </>
            )}
          </div>

          {onToggleViewed && (
            <AppTooltip content={t(isViewed ? 'diff.unmarkViewed' : 'diff.markViewed')} side="top">
              <button
                type="button"
                className="git-commit-viewed-btn"
                aria-pressed={Boolean(isViewed)}

                onClick={onToggleViewed}
              >
                <Check className="w-3 h-3" aria-hidden="true" />
                <span>{t('diff.viewed')}</span>
              </button>
            </AppTooltip>
          )}

          <div className="git-commit-file-card-actions">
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
          </div>
        </div>
      </header>

      {!isCollapsed && (
        <div className="git-commit-file-body">
          {parsedFile ? (
            <PatchFileCard
              file={parsedFile}
              filename={summary.path}
              highlight={lineCount <= 350}
              split={split}
              hideHeader
            />
          ) : diffQuery.error ? (
            <div className="git-commit-file-body-note flex items-center justify-between gap-3 text-destructive">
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
            <p className="git-commit-file-body-note m-0">
              {t(summary.binary || diffQuery.data?.binary ? 'diff.binary' : 'diff.empty')}
            </p>
          ) : (
            <div
              className="flex flex-col gap-2 px-4 py-3 animate-pulse motion-reduce:animate-none"
              role="status"
              aria-busy="true"
              aria-label={t('board.loading')}
            >
              <div className="git-commit-skeleton-line w-3/5" />
              <div className="git-commit-skeleton-line w-4/5" />
              <div className="git-commit-skeleton-line w-2/5" />
            </div>
          )}
        </div>
      )}
    </article>
  );
}
