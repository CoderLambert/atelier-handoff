/**
 * @file 递归渲染按 `/` 分组的 Git 分支目录与叶子分支行。
 * @implementation 接收稳定 Props 以保持 React.memo 有效，支持目录折叠/展开、跨 `/` 关键词高亮及搜索态锁定提示。
 * @updated 2026-12-17T00:07:00-08:00
 */
import { memo } from 'react';
import { ChevronDown, Folder, FolderOpen } from 'lucide-react';
import type { GitBranch, GitWorktree } from '@shared/git/git-workbench';
import type { BranchTreeNode } from './branch-tree';
import { GitBranchItem } from './branch-item';
import { highlightSegmentMatch } from './highlight-match';
import { resolveRemoteCheckoutTarget } from './branch-sort';
import { AppTooltip } from '@components/ui/tooltip';

export interface GitBranchTreeNodesProps {
  scope: 'local' | 'remote';
  nodes: readonly BranchTreeNode[];
  collapsedFolders: ReadonlySet<string>;
  forceExpand: boolean;
  searchQuery: string;
  selectedBranchName?: string;
  headBranchName?: string | null;
  worktreeMap?: ReadonlyMap<string, GitWorktree>;
  canDesktopGit: boolean;
  onToggleFolder: (folderKey: string) => void;
  onSelect: (branch: GitBranch) => void;
  onDoubleClick?: (branch: GitBranch) => void;
  onCheckout?: (branch: GitBranch) => void;
  onDelete?: (branch: GitBranch) => void;
  onContextMenu?: (branch: GitBranch, e: React.MouseEvent) => void;
  onMouseEnter?: (branch: GitBranch, el: HTMLElement, worktreePath?: string) => void;
  onMouseLeave?: () => void;
}

export const GitBranchTreeNodes = memo(function GitBranchTreeNodes({
  scope,
  nodes,
  collapsedFolders,
  forceExpand,
  searchQuery,
  selectedBranchName,
  headBranchName,
  worktreeMap,
  canDesktopGit,
  onToggleFolder,
  onSelect,
  onDoubleClick,
  onCheckout,
  onDelete,
  onContextMenu,
  onMouseEnter,
  onMouseLeave,
}: GitBranchTreeNodesProps) {
  return (
    <>
      {nodes.map((node) => {
        if (node.kind === 'branch') {
          const item = node.branch;
          const isLocal = scope === 'local';
          const isHead = isLocal && item.name === headBranchName;
          const isSelected = selectedBranchName === item.name;
          const worktreePath =
            isLocal && item.worktreeId ? worktreeMap?.get(item.worktreeId)?.path : undefined;
          const allowCheckout =
            canDesktopGit &&
            (isLocal
              ? item.name !== headBranchName
              : resolveRemoteCheckoutTarget(item.name) !== headBranchName);
          const allowDelete =
            canDesktopGit && (isLocal ? !item.worktreeId && item.name !== headBranchName : true);

          return (
            <GitBranchItem
              key={node.key}
              branch={item}
              displayLabel={node.label}
              displayStart={node.segStart}
              displayEnd={node.segEnd}
              isSelected={isSelected}
              isHead={isHead}
              worktreePath={worktreePath}
              searchQuery={searchQuery}
              onSelect={onSelect}
              onDoubleClick={onDoubleClick}
              onCheckout={allowCheckout ? onCheckout : undefined}
              onDelete={allowDelete ? onDelete : undefined}
              onContextMenu={onContextMenu}
              onMouseEnter={onMouseEnter}
              onMouseLeave={onMouseLeave}
            />
          );
        }

        const isCollapsed = forceExpand ? false : collapsedFolders.has(node.key);
        return (
          <li key={node.key} className="m-0 list-none p-0">
            <AppTooltip content={node.name} side="top">
              <button
                type="button"
                className="git-branch-folder-btn"
                aria-expanded={!isCollapsed}
                aria-disabled={forceExpand || undefined}

                onClick={forceExpand ? undefined : () => onToggleFolder(node.key)}
              >
                <span className="flex min-w-0 items-center gap-1.5">
                  <ChevronDown
                    className={`git-branch-folder-chevron ${isCollapsed ? 'collapsed' : ''}`}
                    aria-hidden="true"
                  />
                  {isCollapsed ? (
                    <Folder className="git-branch-folder-icon" aria-hidden="true" />
                  ) : (
                    <FolderOpen className="git-branch-folder-icon" aria-hidden="true" />
                  )}
                  <span className="truncate">
                    {highlightSegmentMatch(
                      node.branchNames,
                      node.segStart,
                      node.segEnd,
                      searchQuery,
                    )}
                  </span>
                </span>
                <span className="git-branch-folder-count">{node.branchCount}</span>
              </button>
            </AppTooltip>
            {!isCollapsed && (
              <ul className="git-branch-folder-children">
                <GitBranchTreeNodes
                  scope={scope}
                  nodes={node.children}
                  collapsedFolders={collapsedFolders}
                  forceExpand={forceExpand}
                  searchQuery={searchQuery}
                  selectedBranchName={selectedBranchName}
                  headBranchName={headBranchName}
                  worktreeMap={worktreeMap}
                  canDesktopGit={canDesktopGit}
                  onToggleFolder={onToggleFolder}
                  onSelect={onSelect}
                  onDoubleClick={onDoubleClick}
                  onCheckout={onCheckout}
                  onDelete={onDelete}
                  onContextMenu={onContextMenu}
                  onMouseEnter={onMouseEnter}
                  onMouseLeave={onMouseLeave}
                />
              </ul>
            )}
          </li>
        );
      })}
    </>
  );
});
