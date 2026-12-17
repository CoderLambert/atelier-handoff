/**
 * @file 递归渲染按 `/` 分组的 Git 分支目录与叶子分支行。
 * @implementation 支持目录折叠/展开、搜索时自动展开命中目录并高亮目录与叶子名称，复用 GitBranchItem 保留全部右键与悬停交互。
 * @updated 2026-12-16T17:55:00-08:00
 */
import { memo } from 'react';
import { ChevronDown, Folder, FolderOpen } from 'lucide-react';
import type { GitBranch } from '@shared/git/git-workbench';
import type { BranchTreeNode } from './branch-tree';
import { GitBranchItem } from './branch-item';
import { highlightMatch } from './highlight-match';

export interface GitBranchTreeNodesProps {
  nodes: readonly BranchTreeNode[];
  collapsedFolders: ReadonlySet<string>;
  forceExpand: boolean;
  searchQuery: string;
  onToggleFolder: (folderKey: string) => void;
  isSelected: (branch: GitBranch) => boolean;
  isHead: (branch: GitBranch) => boolean;
  getWorktreePath?: (branch: GitBranch) => string | undefined;
  onSelect: (branch: GitBranch) => void;
  onDoubleClick?: (branch: GitBranch) => void;
  getOnCheckout?: (branch: GitBranch) => ((branch: GitBranch) => void) | undefined;
  getOnDelete?: (branch: GitBranch) => ((branch: GitBranch) => void) | undefined;
  onContextMenu?: (branch: GitBranch, e: React.MouseEvent) => void;
  onMouseEnter?: (branch: GitBranch, el: HTMLElement, worktreePath?: string) => void;
  onMouseLeave?: () => void;
}

export const GitBranchTreeNodes = memo(function GitBranchTreeNodes({
  nodes,
  collapsedFolders,
  forceExpand,
  searchQuery,
  onToggleFolder,
  isSelected,
  isHead,
  getWorktreePath,
  onSelect,
  onDoubleClick,
  getOnCheckout,
  getOnDelete,
  onContextMenu,
  onMouseEnter,
  onMouseLeave,
}: GitBranchTreeNodesProps) {
  return (
    <>
      {nodes.map((node) => {
        if (node.kind === 'branch') {
          return (
            <GitBranchItem
              key={node.key}
              branch={node.branch}
              displayLabel={node.label}
              isSelected={isSelected(node.branch)}
              isHead={isHead(node.branch)}
              worktreePath={getWorktreePath?.(node.branch)}
              searchQuery={searchQuery}
              onSelect={onSelect}
              onDoubleClick={onDoubleClick}
              onCheckout={getOnCheckout?.(node.branch)}
              onDelete={getOnDelete?.(node.branch)}
              onContextMenu={onContextMenu}
              onMouseEnter={onMouseEnter}
              onMouseLeave={onMouseLeave}
            />
          );
        }

        const isCollapsed = forceExpand ? false : collapsedFolders.has(node.key);
        return (
          <li key={node.key} className="m-0 list-none p-0">
            <button
              type="button"
              className="git-branch-folder-btn"
              aria-expanded={!isCollapsed}
              title={node.name}
              onClick={() => onToggleFolder(node.key)}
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
                <span className="truncate">{highlightMatch(node.name, searchQuery)}</span>
              </span>
              <span className="git-branch-folder-count">{node.branchCount}</span>
            </button>
            {!isCollapsed && (
              <ul className="git-branch-folder-children">
                <GitBranchTreeNodes
                  nodes={node.children}
                  collapsedFolders={collapsedFolders}
                  forceExpand={forceExpand}
                  searchQuery={searchQuery}
                  onToggleFolder={onToggleFolder}
                  isSelected={isSelected}
                  isHead={isHead}
                  getWorktreePath={getWorktreePath}
                  onSelect={onSelect}
                  onDoubleClick={onDoubleClick}
                  getOnCheckout={getOnCheckout}
                  getOnDelete={getOnDelete}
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
