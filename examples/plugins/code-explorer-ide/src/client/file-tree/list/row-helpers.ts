/**
 * @file FileTreeList 行的拖拽列表计算与多选/区间选择辅助函数。
 * @implementation 从 FileTreeList.tsx 拆分目录与文件行共用的拖拽源列表解析及 Shift/Cmd/Ctrl 选择更新逻辑。
 * @updated 2026-12-29T23:44:00-08:00
 */
import type {
  Dispatch,
  MouseEvent as ReactMouseEvent,
  MutableRefObject,
  SetStateAction,
} from 'react';
import { filterMinimalBatchTargets, resolveTreeSelection } from '../../file-tree-enhancements';
import type { VisibleTreeNode } from '../../file-tree-navigation';

export function resolveDragList(
  nodePath: string,
  selectedPaths: ReadonlySet<string>,
): readonly string[] {
  return selectedPaths.has(nodePath) && selectedPaths.size > 1
    ? filterMinimalBatchTargets([...selectedPaths])
    : [nodePath];
}

export function applyRowSelection(
  event: ReactMouseEvent<HTMLButtonElement>,
  nodePath: string,
  selectedPaths: ReadonlySet<string>,
  selectionAnchorRef: MutableRefObject<string | null>,
  visibleNodes: readonly VisibleTreeNode[],
  setFocusedPath: Dispatch<SetStateAction<string | null>>,
  setSelectedPaths: Dispatch<SetStateAction<ReadonlySet<string>>>,
): boolean {
  setFocusedPath(nodePath);
  if (event.metaKey || event.ctrlKey || event.shiftKey) {
    const nextSel = resolveTreeSelection(
      selectedPaths,
      selectionAnchorRef.current,
      visibleNodes.map((n) => n.path),
      nodePath,
      { multi: event.metaKey || event.ctrlKey, range: event.shiftKey },
    );
    setSelectedPaths(nextSel.selected);
    selectionAnchorRef.current = nextSel.anchor;
    return true;
  }
  setSelectedPaths(new Set([nodePath]));
  selectionAnchorRef.current = nodePath;
  return false;
}
