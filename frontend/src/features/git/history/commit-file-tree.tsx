/**
 * @file 渲染审查侧栏文件清单与可折叠压缩文件树。
 * @implementation 普通提交可切换清单和目录树，共用路径/重命名实时筛选（Esc 清空或失焦）、压缩目录折叠、A/M/D/R/C/T 状态徽标、等宽行数统计、当前文件 aria-current 高亮及已审静音划线样式。
 * @updated 2027-01-01T00:50:00+08:00
 */
import {
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
} from 'react';
import { Check, ChevronDown, ChevronRight, Folder, FolderTree, Search, X } from 'lucide-react';
import { Button } from '@components/ui/button';
import { Input } from '@components/ui/input';
import { isImeComposingKeyEvent } from '@features/shortcuts';
import { useUiTranslation } from '@/i18n';
import type { CommitFileTreeEntry, CommitFileTreeNode } from './commit-file-tree-model';
import { CommitFileRows } from './commit-detail/file-rows';
import { AppTooltip } from '@components/ui/tooltip';

const KNOWN_STATUS_KEYS = new Set(['A', 'M', 'D', 'R', 'C', 'T']);

export interface CommitFileTreeProps {
  files?: readonly CommitFileTreeEntry[];
  totals?: ReactNode;
  roots: readonly CommitFileTreeNode[];
  totalFiles: number;
  totalMatched: number;
  filterQuery: string;
  onFilterChange: (query: string) => void;
  filterInputRef?: RefObject<HTMLInputElement | null>;
  activeFileKey: string | null;
  viewedKeys: ReadonlySet<string>;
  onSelectFile: (entry: CommitFileTreeEntry) => void;
}

export function CommitFileTree({
  files,
  totals,
  roots,
  totalFiles,
  totalMatched,
  filterQuery,
  onFilterChange,
  filterInputRef,
  activeFileKey,
  viewedKeys,
  onSelectFile,
}: CommitFileTreeProps) {
  const { t, locale } = useUiTranslation('git');
  const [grouped, setGrouped] = useState(false);
  const list = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    list.current?.querySelector('[aria-current="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [activeFileKey, grouped]);
  const [collapsedFolders, setCollapsedFolders] = useState<ReadonlySet<string>>(() => new Set());
  const format = useMemo(() => new Intl.NumberFormat(locale), [locale]);
  const isFiltering = filterQuery.trim().length > 0;

  const toggleFolder = (path: string) => {
    setCollapsedFolders((prev) => {
      const next = new Set(prev);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });
  };

  const handleFilterKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key !== 'Escape' || isImeComposingKeyEvent(event.nativeEvent)) return;
    event.preventDefault();
    event.stopPropagation();
    if (filterQuery.length > 0) {
      onFilterChange('');
    } else {
      event.currentTarget.blur();
    }
  };

  const renderNode = (node: CommitFileTreeNode, depth: number) => {
    if (node.kind === 'folder') {
      const isCollapsed = !isFiltering && collapsedFolders.has(node.path);
      return (
        <div key={`folder:${node.path}`} className="git-commit-tree-group">
          <AppTooltip content={node.path} side="top">
            <button
              type="button"
              className="git-commit-tree-folder"
              style={{ paddingInlineStart: `${8 + depth * 12}px` }}
              aria-expanded={!isCollapsed}

              onClick={() => toggleFolder(node.path)}
            >
              {isCollapsed ? (
                <ChevronRight className="git-commit-tree-chevron" aria-hidden="true" />
              ) : (
                <ChevronDown className="git-commit-tree-chevron" aria-hidden="true" />
              )}
              <Folder className="git-commit-tree-folder-icon" aria-hidden="true" />
              <span className="git-commit-tree-folder-label">{node.label}</span>
              <span className="git-commit-tree-folder-count">{node.fileCount}</span>
            </button>
          </AppTooltip>
          {!isCollapsed && (
            <div className="git-commit-tree-children">
              {node.children.map((child) => renderNode(child, depth + 1))}
            </div>
          )}
        </div>
      );
    }

    const { entry } = node;
    const statusCode = entry.file.status.charAt(0).toUpperCase();
    const statusLabel = KNOWN_STATUS_KEYS.has(statusCode)
      ? t(`diff.fileStatus.${statusCode as 'A' | 'M' | 'D' | 'R' | 'C' | 'T'}`)
      : statusCode;
    const fullTitle = entry.file.previousPath
      ? `${entry.file.previousPath} → ${entry.file.path}`
      : entry.file.path;
    const isActive = entry.key === activeFileKey;
    const isViewed = viewedKeys.has(entry.key);
    const hasAdded = entry.file.added !== null && entry.file.added > 0;
    const hasRemoved = entry.file.removed !== null && entry.file.removed > 0;

    return (
      <AppTooltip key={`file:${entry.key}`} content={fullTitle} side="top">
        <button
          type="button"
          className="git-commit-tree-file"
          style={{ paddingInlineStart: `${12 + depth * 12}px` }}
          data-active={isActive ? 'true' : undefined}
          data-viewed={isViewed ? 'true' : undefined}
          aria-current={isActive ? 'true' : undefined}

          onClick={() => onSelectFile(entry)}
        >
          <span
            className="git-commit-file-status git-commit-tree-status"
            data-status={statusCode}
            aria-label={statusLabel}
          >
            {statusCode}
          </span>
          <span className="git-commit-tree-filename">{node.label}</span>
          {isViewed && (
            <Check className="git-commit-tree-viewed-icon" aria-label={t('diff.viewed')} />
          )}
          <span className="git-commit-tree-stats">
            {hasAdded && (
              <span className="git-diff-added">+{format.format(entry.file.added ?? 0)}</span>
            )}
            {hasRemoved && (
              <span className="git-diff-removed">−{format.format(entry.file.removed ?? 0)}</span>
            )}
          </span>
        </button>
      </AppTooltip>
    );
  };

  return (
    <aside className="git-commit-tree-sidebar" aria-label={t('diff.fileTreeLabel')}>
      {totals}
      <div className="git-commit-tree-filter">
        <Search className="git-commit-tree-search-icon" aria-hidden="true" />
        <Input
          ref={filterInputRef}
          type="text"
          value={filterQuery}
          onChange={(event) => onFilterChange(event.target.value)}
          onKeyDown={handleFilterKeyDown}
          placeholder={t('diff.filterFilesPlaceholder')}
          aria-label={t('diff.filterFilesPlaceholder')}
          className="git-commit-tree-filter-input pl-7 pr-7"
        />
        {files && (
          <AppTooltip content={t('history.folderView')}>
            <Button
              size="icon-xs"
              variant={grouped ? 'secondary' : 'ghost'}
              aria-pressed={grouped}
              aria-label={t('history.folderView')}
              onClick={() => setGrouped(!grouped)}
            >
              <FolderTree aria-hidden="true" />
            </Button>
          </AppTooltip>
        )}
        {filterQuery.length > 0 && (
          <AppTooltip content={t('diff.clearFilter')} side="top">
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              className="git-commit-tree-clear-btn"
              aria-label={t('diff.clearFilter')}

              onClick={() => {
                onFilterChange('');
                filterInputRef?.current?.focus();
              }}
            >
              <X className="w-3 h-3" aria-hidden="true" />
            </Button>
          </AppTooltip>
        )}
      </div>

      <div
        ref={list}
        className="git-commit-tree-list"
        role="navigation"
        aria-label={t('diff.fileTreeLabel')}
      >
        {roots.length === 0 ? (
          <p className="git-commit-tree-empty m-0">
            {totalFiles === 0 ? t('diff.empty') : t('diff.noMatchingFiles')}
          </p>
        ) : files && !grouped ? (
          <CommitFileRows
            entries={files}
            activeFileKey={activeFileKey}
            viewedKeys={viewedKeys}
            onSelectFile={onSelectFile}
          />
        ) : (
          roots.map((node) => renderNode(node, 0))
        )}
      </div>

      {isFiltering && totalFiles > 0 && (
        <div className="git-commit-tree-footer">
          {t('diff.filterMatchedCount', { matched: totalMatched, total: totalFiles })}
        </div>
      )}
    </aside>
  );
}
