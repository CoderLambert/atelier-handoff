/**
 * @file 文件树键盘导航与剪贴板快捷键 Hook。
 * @implementation 响应 Ctrl/Cmd+X/C/V 剪切/复制/粘贴与方向键、Enter、F2、Delete 文件树动作分发。
 * @updated 2026-12-27T02:40:00-06:00
 */
import type { KeyboardEvent as ReactKeyboardEvent } from 'react';
import { useCallback } from 'react';
import {
  canPasteIntoTarget,
  resolvePasteDestinationDir,
  type FileTreeClipboardEntry,
} from '../file-tree-context-actions';
import { resolveTreeKeyAction, type VisibleTreeNode } from '../file-tree-navigation';
import type { CodeExplorerActions } from '../types';
import type { ContextMenuState, InlineEditState, PendingConfirmState } from './types';

export interface UseFileTreeKeyboardOptions {
  readonly projectId: string | null;
  readonly actions: CodeExplorerActions;
  readonly visibleNodes: readonly VisibleTreeNode[];
  readonly visibleNodeByPath: ReadonlyMap<string, VisibleTreeNode>;
  readonly focusedPath: string | null;
  readonly clipboard: FileTreeClipboardEntry | null;
  readonly inlineEdit: InlineEditState | null;
  readonly pendingConfirm: PendingConfirmState | null;
  readonly contextMenu: ContextMenuState | null;
  readonly focusTreeRow: (targetPath: string | null) => void;
  readonly expandFolder: (dirPath: string) => Promise<void>;
  readonly collapseFolder: (dirPath: string) => void;
  readonly toggleFolder: (dirPath: string) => void;
  readonly startInlineRename: (targetPath: string, isDirectory: boolean) => void;
  readonly requestDelete: (targetPath: string, isDirectory: boolean) => void;
  readonly handleCut: (targetPath: string, isDirectory: boolean) => void;
  readonly handleCopy: (targetPath: string, isDirectory: boolean) => void;
  readonly handlePaste: (targetPath: string, isDirectory: boolean) => Promise<void>;
}

export function useFileTreeKeyboard({
  projectId,
  actions,
  visibleNodes,
  visibleNodeByPath,
  focusedPath,
  clipboard,
  inlineEdit,
  pendingConfirm,
  contextMenu,
  focusTreeRow,
  expandFolder,
  collapseFolder,
  toggleFolder,
  startInlineRename,
  requestDelete,
  handleCut,
  handleCopy,
  handlePaste,
}: UseFileTreeKeyboardOptions) {
  return useCallback(
    (event: ReactKeyboardEvent<HTMLDivElement>) => {
      if (inlineEdit || pendingConfirm || contextMenu) return;
      if ((event.target as HTMLElement | null)?.tagName === 'INPUT') return;
      if ((event.metaKey || event.ctrlKey) && !event.altKey && !event.shiftKey && focusedPath) {
        const lowerKey = event.key.toLowerCase();
        const focusedNode = visibleNodeByPath.get(focusedPath);
        if (focusedNode && lowerKey === 'x') {
          event.preventDefault();
          handleCut(focusedNode.path, focusedNode.isDirectory);
          return;
        }
        if (focusedNode && lowerKey === 'c') {
          event.preventDefault();
          handleCopy(focusedNode.path, focusedNode.isDirectory);
          return;
        }
        if (focusedNode && lowerKey === 'v') {
          const destDir = resolvePasteDestinationDir(focusedNode.path, focusedNode.isDirectory);
          if (canPasteIntoTarget(clipboard, destDir)) {
            event.preventDefault();
            void handlePaste(focusedNode.path, focusedNode.isDirectory);
          }
          return;
        }
      }
      const action = resolveTreeKeyAction(visibleNodes, focusedPath, event.key);
      if (action.type === 'noop') return;
      event.preventDefault();
      if (action.type === 'focus') focusTreeRow(action.path);
      else if (action.type === 'expand') void expandFolder(action.path);
      else if (action.type === 'collapse') collapseFolder(action.path);
      else if (action.type === 'toggle') toggleFolder(action.path);
      else if (action.type === 'open') {
        actions.openFileSurface(action.path, undefined, undefined, projectId);
      } else if (action.type === 'rename') {
        const node = visibleNodeByPath.get(action.path);
        if (node) startInlineRename(node.path, node.isDirectory);
      } else if (action.type === 'delete') {
        const node = visibleNodeByPath.get(action.path);
        if (node) requestDelete(node.path, node.isDirectory);
      }
    },
    [
      actions,
      clipboard,
      collapseFolder,
      contextMenu,
      expandFolder,
      focusTreeRow,
      focusedPath,
      handleCopy,
      handleCut,
      handlePaste,
      inlineEdit,
      pendingConfirm,
      projectId,
      requestDelete,
      startInlineRename,
      toggleFolder,
      visibleNodeByPath,
      visibleNodes,
    ],
  );
}
