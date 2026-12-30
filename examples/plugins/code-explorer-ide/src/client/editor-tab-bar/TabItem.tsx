/**
 * @file EditorTabBar 的单个标签项渲染与拖拽数据解析工具。
 * @implementation 从 EditorTabBar 拆离单个 tab 渲染职责，支持同名消歧路径提示、只读锁定图标、脏状态圆点、诊断计数、中键关闭与跨组拖拽。
 * @updated 2026-12-29T23:45:00-08:00
 */
import type { DragEvent, MouseEvent as ReactMouseEvent } from 'react';
import { FileCode2, Lock, X } from 'lucide-react';
import type { DiagnosticCount } from '../diagnostics-tree-counts';
import type { EditorTabEntry } from '../editor-tabs-store';
import { HostTooltip } from '../host-ui-registry';
import { basename, fileAccentClass } from '../types';

export const TAB_DRAG_MIME = 'application/x-atelier-editor-tab';

export function parseDraggedTab(
  event: DragEvent,
): { readonly groupId: string; readonly path: string } | null {
  const raw = event.dataTransfer.getData(TAB_DRAG_MIME);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as { readonly groupId?: unknown; readonly path?: unknown };
    if (typeof parsed.groupId === 'string' && typeof parsed.path === 'string' && parsed.path) {
      return { groupId: parsed.groupId, path: parsed.path };
    }
  } catch {
    return null;
  }
  return null;
}

export interface TabItemProps {
  readonly tab: EditorTabEntry;
  readonly tabIdx: number;
  readonly active: boolean;
  readonly isDropTarget: boolean;
  readonly dirHint: string | undefined;
  readonly diag: DiagnosticCount | undefined;
  readonly groupId: string;
  readonly draggable: boolean;
  readonly onRegisterRef: (path: string, el: HTMLButtonElement | null) => void;
  readonly onSelect: (filePath: string) => void;
  readonly onRequestClose: (filePath: string) => void;
  readonly onDragOverTab: (event: DragEvent<HTMLDivElement>, tabIdx: number) => void;
  readonly onDropTab: (event: DragEvent<HTMLDivElement>, tabIdx: number) => void;
  readonly onContextMenu: (event: ReactMouseEvent, tabPath: string) => void;
}

export function TabItem({
  tab,
  tabIdx,
  active,
  isDropTarget,
  dirHint,
  diag,
  groupId,
  draggable,
  onRegisterRef,
  onSelect,
  onRequestClose,
  onDragOverTab,
  onDropTab,
  onContextMenu,
}: TabItemProps) {
  const name = basename(tab.path);
  const isExternalReadOnly = tab.path.startsWith('@external/');
  const hasError = (diag?.errors ?? 0) > 0;
  const hasWarning = !hasError && (diag?.warnings ?? 0) > 0;

  return (
    <div
      role="presentation"
      className={
        isDropTarget ? 'ce-editor-tab-wrap ce-editor-tab-wrap--drop-before' : 'ce-editor-tab-wrap'
      }
      data-active={active || undefined}
      data-dirty={tab.isDirty || undefined}
      draggable={draggable}
      onDragStart={(e) => {
        if (!draggable) return;
        e.dataTransfer.setData(TAB_DRAG_MIME, JSON.stringify({ groupId, path: tab.path }));
        e.dataTransfer.effectAllowed = 'move';
      }}
      onDragOver={(e) => onDragOverTab(e, tabIdx)}
      onDrop={(e) => onDropTab(e, tabIdx)}
      onContextMenu={(e) => onContextMenu(e, tab.path)}
      onMouseDown={(e) => {
        if (e.button === 1) {
          e.preventDefault();
          onRequestClose(tab.path);
        }
      }}
    >
      <HostTooltip content={tab.path}>
        <button
          ref={(el) => onRegisterRef(tab.path, el)}
          type="button"
          role="tab"
          aria-selected={active}
          tabIndex={active ? 0 : -1}
          className="ce-editor-tab"
          onClick={() => onSelect(tab.path)}
        >
          <FileCode2
            size={12}
            className={`ce-file-icon ${fileAccentClass(name)}`}
            aria-hidden="true"
          />
          {isExternalReadOnly && (
            <Lock size={11} className="ce-tab-readonly-icon" aria-label="Read-only" />
          )}
          <span className="ce-editor-tab-label">{name}</span>
          {dirHint && <span className="ce-editor-tab-dir">{dirHint}</span>}
          {!isExternalReadOnly && tab.isDirty && (
            <HostTooltip content="Unsaved changes">
              <span className="ce-tab-dirty-dot" aria-label="Unsaved" />
            </HostTooltip>
          )}
          {hasError && (
            <HostTooltip content={`${diag?.errors} errors`}>
              <span className="ce-tab-diag ce-tab-diag--error">{diag?.errors}</span>
            </HostTooltip>
          )}
          {hasWarning && (
            <HostTooltip content={`${diag?.warnings} warnings`}>
              <span className="ce-tab-diag ce-tab-diag--warning">{diag?.warnings}</span>
            </HostTooltip>
          )}
        </button>
      </HostTooltip>
      <HostTooltip content={`Close ${name}`}>
        <button
          type="button"
          className="ce-editor-tab-close"
          aria-label={`Close ${name}`}
          onClick={(e) => {
            e.stopPropagation();
            onRequestClose(tab.path);
          }}
        >
          <X size={11} aria-hidden="true" />
        </button>
      </HostTooltip>
    </div>
  );
}
