/**
 * @file 呈现单个 Git 本地或远端分支行及其关联工作树。
 * @implementation 以单行首尾文本显示分支，保留当前标记、完整名称、工作树占用及双击与菜单操作。
 * @updated 2027-01-01T00:52:00+08:00
 */
import { memo } from 'react';
import { Cloud, Ellipsis, Folder, GitBranch as BranchIcon } from 'lucide-react';
import { Button } from '@components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@components/ui/dropdown-menu';
import { useUiTranslation } from '@/i18n';
import type { GitBranch } from '@shared/git/git-workbench';
import { GitBranchName } from './branch-name';
import { highlightMatch, highlightSegmentMatch } from './highlight-match';
import { AppTooltip } from '@components/ui/tooltip';

export interface GitBranchItemProps {
  branch: GitBranch;
  displayLabel?: string;
  displayStart?: number;
  displayEnd?: number;
  isSelected: boolean;
  isHead: boolean;
  worktreePath?: string;
  searchQuery: string;
  onSelect: (branch: GitBranch) => void;
  onDoubleClick?: (branch: GitBranch) => void;
  onCheckout?: (branch: GitBranch) => void;
  onDelete?: (branch: GitBranch) => void;
  onContextMenu?: (branch: GitBranch, e: React.MouseEvent) => void;
  onMouseEnter?: (branch: GitBranch, el: HTMLElement, worktreePath?: string) => void;
  onMouseLeave?: () => void;
}

export const GitBranchItem = memo(function GitBranchItem({
  branch,
  displayLabel,
  displayStart,
  displayEnd,
  isSelected,
  isHead,
  worktreePath,
  searchQuery,
  onSelect,
  onDoubleClick,
  onCheckout,
  onContextMenu,
  onDelete,
  onMouseEnter,
  onMouseLeave,
}: GitBranchItemProps) {
  const { t } = useUiTranslation('git');
  const isRemote = branch.kind === 'remote';

  const slashIdx = !displayLabel && isRemote ? branch.name.indexOf('/') : -1;
  const remotePrefix = slashIdx !== -1 ? branch.name.slice(0, slashIdx + 1) : '';
  const displayName =
    displayLabel ?? (slashIdx !== -1 ? branch.name.slice(slashIdx + 1) : branch.name);

  const aheadCount =
    !isRemote && typeof branch.ahead === 'number' && branch.ahead > 0 ? branch.ahead : 0;
  const isMerged = !isRemote && branch.merged === true;
  const hasBadges = aheadCount > 0 || isMerged || isHead || worktreePath;

  return (
    <li className="git-branch-row m-0 flex min-w-0 list-none items-center p-0">
      <button
        type="button"
        className="git-branch-item-btn min-w-0 flex-1"
        aria-label={isHead ? t('worktree.currentBranch', { branch: branch.name }) : branch.name}
        aria-pressed={isSelected}

        onClick={() => onSelect(branch)}
        onDoubleClick={() => onDoubleClick?.(branch)}
        onContextMenu={(e) => {
          e.preventDefault();
          onContextMenu?.(branch, e);
        }}
        onMouseEnter={(e) => onMouseEnter?.(branch, e.currentTarget, worktreePath)}
        onMouseLeave={onMouseLeave}
        onFocus={(event) => {
          if (event.currentTarget.matches(':focus-visible'))
            onMouseEnter?.(branch, event.currentTarget, worktreePath);
        }}
        onBlur={onMouseLeave}
      >
        {isSelected && <span className="git-branch-accent-bar" aria-hidden="true" />}
        <span className="git-branch-item-main">
          <span className="flex items-center gap-2 min-w-0 truncate">
            {isRemote ? (
              <Cloud className="git-branch-icon" aria-hidden="true" />
            ) : (
              <BranchIcon className="git-branch-icon" aria-hidden="true" />
            )}
            {remotePrefix && (
              <span className="git-remote-prefix">{highlightMatch(remotePrefix, searchQuery)}</span>
            )}
            {!searchQuery.trim() ? (
              <GitBranchName name={displayName} />
            ) : (
              <span className="truncate">
                {displayStart !== undefined && displayEnd !== undefined
                  ? highlightSegmentMatch(branch.name, displayStart, displayEnd, searchQuery)
                  : highlightMatch(displayName, searchQuery)}
              </span>
            )}
          </span>
          {hasBadges && (
            <span className="git-branch-badges">
              {worktreePath && !isHead && (
                <AppTooltip content={t('branch.occupied', { path: worktreePath })}>
                  <Folder
                    className="git-worktree-folder-icon"
                    aria-label={t('branch.occupied', { path: worktreePath })}
                  />
                </AppTooltip>
              )}
              {aheadCount > 0 && (
                <AppTooltip content={t('branch.aheadTooltip', { count: aheadCount })} side="top">
                  <span
                    className="git-branch-ahead-badge"

                    aria-label={t('branch.aheadTooltip', { count: aheadCount })}
                  >
                    ↑{aheadCount}
                  </span>
                </AppTooltip>
              )}
              {isMerged && (
                <AppTooltip content={t('branch.mergedTooltip')} side="top">
                  <span className="git-branch-merged-badge">{t('branch.mergedTag')}</span>
                </AppTooltip>
              )}
              {isHead && <span className="git-head-badge">{t('branch.headTag')}</span>}
            </span>
          )}
        </span>
      </button>
      {(onCheckout || onDelete) && (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              type="button"
              size="icon-xs"
              variant="ghost"
              className="git-branch-actions shrink-0"
              aria-label={t('branch.actions', { name: branch.name })}
            >
              <Ellipsis aria-hidden="true" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuGroup>
              {onCheckout && (
                <DropdownMenuItem onSelect={() => onCheckout(branch)}>
                  {t(isRemote ? 'branch.contextCheckoutRemote' : 'branch.contextSwitch')}
                </DropdownMenuItem>
              )}
              {onDelete && (
                <DropdownMenuItem className="text-destructive" onSelect={() => onDelete(branch)}>
                  {t(isRemote ? 'branch.contextDeleteRemote' : 'branch.contextDelete')}
                </DropdownMenuItem>
              )}
            </DropdownMenuGroup>
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </li>
  );
});
