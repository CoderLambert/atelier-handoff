/**
 * @file 渲染 Commit 详情模式下的文件卡片列表（流式或单文件卡片）。
 * @implementation 从 commit-detail-pane.tsx 拆出以保持单文件职责边界清晰，支持折叠、审阅勾选与滚动容器引用传递，向文件卡片传递忽略空白偏好。
 * @updated 2027-01-01T01:00:00+08:00
 */
import type { RefObject } from 'react';
import { useUiTranslation } from '@/i18n';
import type { GitCommitFileSummary } from '@shared/git/git-workbench';
import type { GitOpenFile } from '../open-file';
import type { CommitDetailReadingMode } from './commit-detail-preferences';
import { CommitFileCard } from './commit-file-card';

export interface IndexedCommitFile {
  readonly file: GitCommitFileSummary;
  readonly key: string;
}

export interface CommitDetailFilesListProps {
  projectId: string;
  worktreeId: string;
  commitOid: string;
  displayedFiles: readonly IndexedCommitFile[];
  readingMode: CommitDetailReadingMode;
  split: boolean;
  ignoreWhitespace?: boolean;
  activeFileKey: string | null;
  viewedKeys: ReadonlySet<string>;
  isKeyCollapsed: (key: string) => boolean;
  onToggleCollapse: (key: string) => void;
  onToggleViewed: (key: string) => void;
  onOpenFile: (file: GitOpenFile) => void;
  scrollContainerRef: RefObject<HTMLDivElement | null>;
  cardRefs: RefObject<Map<string, HTMLElement>>;
  showToast?: (message: string, type?: 'success' | 'error', stderr?: string) => void;
}

export function CommitDetailFilesList({
  projectId,
  worktreeId,
  commitOid,
  displayedFiles,
  readingMode,
  split,
  ignoreWhitespace = false,
  activeFileKey,
  viewedKeys,
  isKeyCollapsed,
  onToggleCollapse,
  onToggleViewed,
  onOpenFile,
  scrollContainerRef,
  cardRefs,
  showToast,
}: CommitDetailFilesListProps) {
  const { t } = useUiTranslation('git');

  return (
    <div
      ref={scrollContainerRef}
      className="git-diff-code"
      role="region"
      aria-label={t('diff.preview')}
      data-ignore-whitespace={ignoreWhitespace ? 'true' : undefined}
      tabIndex={0}
    >
      {ignoreWhitespace && (
        <div
          className="border-b border-border bg-muted/40 px-3 py-1 text-xs text-muted-foreground"
          role="status"
        >
          {t('diff.ignoreWhitespace')}
        </div>
      )}
      <div className="git-commit-files-list">
        {displayedFiles.map(({ file, key }) => {
          const isSingle = readingMode === 'single' || displayedFiles.length === 1;
          const isCollapsed = !isSingle && isKeyCollapsed(key);
          return (
            <CommitFileCard
              key={`${commitOid}:${key}`}
              projectId={projectId}
              worktreeId={worktreeId}
              commitOid={commitOid}
              summary={file}
              split={split}
              ignoreWhitespace={ignoreWhitespace}
              collapsible={!isSingle}
              isCollapsed={isCollapsed}
              onToggleCollapse={() => onToggleCollapse(key)}
              onOpenFile={onOpenFile}
              scrollRootRef={scrollContainerRef}
              cardRef={(node) => {
                if (node) cardRefs.current.set(key, node);
                else cardRefs.current.delete(key);
              }}
              isActive={readingMode === 'stream' && key === activeFileKey}
              isViewed={viewedKeys.has(key)}
              onToggleViewed={() => onToggleViewed(key)}
              showToast={showToast}
            />
          );
        })}
      </div>
    </div>
  );
}
