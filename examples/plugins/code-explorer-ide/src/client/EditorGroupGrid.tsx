/**
 * @file 递归渲染 Code Explorer IDE 的多栏/嵌套分屏编辑器树容器。
 * @implementation 使用宿主共享原语 sdk.ui.components.SplitPane（基于 react-resizable-panels v4）递归映射 EditorGroupBranch 与 EditorGroupLeaf，支持左右与上下任意嵌套拖拽调宽并将布局权重回写至分屏状态机。
 * @updated 2026-12-23T20:20:00-08:00
 */
import type { ComponentType, ReactNode } from 'react';
import type { AtelierHostSplitPaneProps } from '@atelier/plugin-sdk';
import type { EditorGroupLeaf, EditorGroupNode } from './editor-groups-store';

export interface EditorGroupGridProps {
  readonly root: EditorGroupNode;
  readonly activeGroupId: string;
  readonly SplitPane?: ComponentType<AtelierHostSplitPaneProps>;
  readonly onResizeBranch: (branchId: string, sizes: readonly number[]) => void;
  readonly renderLeaf: (
    leaf: EditorGroupLeaf,
    options: {
      readonly isActiveGroup: boolean;
      readonly isSplit: boolean;
    },
  ) => ReactNode;
}

export function EditorGroupGrid({
  root,
  activeGroupId,
  SplitPane,
  onResizeBranch,
  renderLeaf,
}: EditorGroupGridProps) {
  const isSplit = root.kind === 'branch';

  const renderNode = (node: EditorGroupNode): ReactNode => {
    if (node.kind === 'leaf') {
      return renderLeaf(node, {
        isActiveGroup: node.id === activeGroupId,
        isSplit,
      });
    }

    if (SplitPane) {
      return (
        <SplitPane
          key={node.id}
          orientation={node.orientation}
          className="ce-split-grid-group"
          onLayoutChanged={(sizes) => onResizeBranch(node.id, sizes)}
          panes={node.children.map((child, idx) => ({
            id: child.id,
            defaultSize: node.sizes[idx] ?? 100 / Math.max(1, node.children.length),
            minSize: 15,
            content: renderNode(child),
          }))}
        />
      );
    }

    // Graceful flex fallback when SplitPane host primitive is unavailable (e.g. headless unit harness).
    const isHorizontal = node.orientation === 'horizontal';
    return (
      <div
        key={node.id}
        className={
          isHorizontal
            ? 'ce-split-fallback ce-split-fallback--row'
            : 'ce-split-fallback ce-split-fallback--col'
        }
      >
        {node.children.map((child, idx) => (
          <div
            key={child.id}
            className="ce-split-fallback-cell"
            style={{
              flexGrow: node.sizes[idx] ?? 100 / Math.max(1, node.children.length),
              flexBasis: 0,
            }}
          >
            {renderNode(child)}
          </div>
        ))}
      </div>
    );
  };

  return <div className="ce-split-grid-root">{renderNode(root)}</div>;
}
