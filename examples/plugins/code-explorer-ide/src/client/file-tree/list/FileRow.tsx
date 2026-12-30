/**
 * @file 文件树文件行组件（包含拖拽、诊断/AI/Git 徽章、悬停预取与固定/重命名操作）。
 * @implementation 从 FileTreeList.tsx 拆分文件节点渲染，保持 WAI-ARIA treeitem、拖拽目标解析与多选一致。
 * @updated 2026-12-29T23:44:00-08:00
 */
import type {
  Dispatch,
  DragEvent as ReactDragEvent,
  MouseEvent as ReactMouseEvent,
  MutableRefObject,
  SetStateAction,
} from 'react';
import { FileCode2, Pencil, Pin } from 'lucide-react';
import type { aggregateDiagnosticsByTreePath } from '../../diagnostics-tree-counts';
import type { FileTreeClipboardEntry } from '../../file-tree-context-actions';
import { canDropTreeNodes, resolveDropDestinationDir } from '../../file-tree-enhancements';
import type { VisibleTreeNode } from '../../file-tree-navigation';
import { HostTooltip } from '../../host-ui-registry';
import type { PluginMessageKey } from '../../i18n';
import {
  fileAccentClass,
  gitStatusBadge,
  type CodeExplorerActions,
  type GitStatusFile,
} from '../../types';
import { IndentGuides } from '../IndentGuides';
import { prefetchOnPrimaryPointerDown } from '../prefetch-pointer';
import { TREE_DRAG_MIME } from '../types';
import { applyRowSelection, resolveDragList } from './row-helpers';

export interface FileRowProps {
  readonly node: VisibleTreeNode;
  readonly isActive: boolean;
  readonly isFocused: boolean;
  readonly projectId: string | null;
  readonly actions: CodeExplorerActions;
  readonly visibleNodes: readonly VisibleTreeNode[];
  readonly focusedPath: string | null;
  readonly selectedPaths: ReadonlySet<string>;
  readonly dropTargetDir: string | null;
  readonly clipboard: FileTreeClipboardEntry | null;
  readonly mutating: boolean;
  readonly pinned: readonly string[];
  readonly gitMap: ReadonlyMap<string, GitStatusFile>;
  readonly treeDiagnostics: ReturnType<typeof aggregateDiagnosticsByTreePath>;
  readonly aiTouchedSet: ReadonlySet<string>;
  readonly rowRefs: MutableRefObject<Map<string, HTMLElement>>;
  readonly selectionAnchorRef: MutableRefObject<string | null>;
  readonly dragPathsRef: MutableRefObject<readonly string[]>;
  readonly handleDropOnDir: (
    event: ReactDragEvent<HTMLElement>,
    targetDir: string,
  ) => Promise<void>;
  readonly openContextMenu: (
    event: ReactMouseEvent<HTMLElement>,
    targetPath: string,
    isDirectory: boolean,
    isRoot?: boolean,
  ) => void;
  readonly startInlineRename: (targetPath: string, isDirectory: boolean) => void;
  readonly togglePin: (filePath: string) => void;
  readonly setFocusedPath: Dispatch<SetStateAction<string | null>>;
  readonly setSelectedPaths: Dispatch<SetStateAction<ReadonlySet<string>>>;
  readonly setDropTargetDir: Dispatch<SetStateAction<string | null>>;
  readonly t: (key: PluginMessageKey, params?: Readonly<Record<string, string | number>>) => string;
}

export function FileRow({
  node,
  isActive,
  isFocused,
  projectId,
  actions,
  visibleNodes,
  focusedPath,
  selectedPaths,
  dropTargetDir,
  clipboard,
  mutating,
  pinned,
  gitMap,
  treeDiagnostics,
  aiTouchedSet,
  rowRefs,
  selectionAnchorRef,
  dragPathsRef,
  handleDropOnDir,
  openContextMenu,
  startInlineRename,
  togglePin,
  setFocusedPath,
  setSelectedPaths,
  setDropTargetDir,
  t,
}: FileRowProps) {
  const gitInfo = gitMap.get(node.path);
  const badge = gitInfo ? gitStatusBadge(gitInfo) : null;
  const fileDiag = treeDiagnostics.byFile.get(node.path);
  const isPinned = pinned.includes(node.path);

  return (
    <div
      className={
        clipboard?.mode === 'cut' && clipboard.path === node.path
          ? 'ce-tree-row ce-tree-row--cut'
          : 'ce-tree-row'
      }
      draggable={!mutating}
      data-active={isActive || undefined}
      data-focused={focusedPath === node.path || undefined}
      data-selected={selectedPaths.has(node.path) || undefined}
      onDragStart={(e) => {
        const dragList = resolveDragList(node.path, selectedPaths);
        dragPathsRef.current = dragList;
        e.dataTransfer.setData(TREE_DRAG_MIME, JSON.stringify(dragList));
        e.dataTransfer.effectAllowed = 'move';
      }}
      onDragEnd={() => {
        dragPathsRef.current = [];
        setDropTargetDir(null);
      }}
      onDragOver={(e) => {
        const dest = resolveDropDestinationDir(node.path, false);
        const sources = dragPathsRef.current;
        if (sources.length > 0 && !canDropTreeNodes(sources, dest)) return;
        e.preventDefault();
        e.stopPropagation();
        e.dataTransfer.dropEffect = sources.length > 0 ? 'move' : 'copy';
        if (dropTargetDir !== dest) setDropTargetDir(dest);
      }}
      onDrop={(e) => void handleDropOnDir(e, resolveDropDestinationDir(node.path, false))}
      onContextMenu={(e) => openContextMenu(e, node.path, false)}
    >
      <IndentGuides depth={node.depth} />
      <HostTooltip content={node.path}>
        <button
          ref={(el) => {
            if (el) rowRefs.current.set(node.path, el);
            else rowRefs.current.delete(node.path);
          }}
          type="button"
          role="treeitem"
          aria-selected={selectedPaths.has(node.path) || isActive || focusedPath === node.path}
          aria-level={node.depth + 1}
          tabIndex={isFocused ? 0 : -1}
          className="ce-tree-row-main"
          style={{ paddingLeft: `${node.depth * 14 + 22}px` }}
          onFocus={() => setFocusedPath(node.path)}
          onPointerDown={(e) => prefetchOnPrimaryPointerDown(e, node.path, projectId, actions)}
          onClick={(e) => {
            const handledMulti = applyRowSelection(
              e,
              node.path,
              selectedPaths,
              selectionAnchorRef,
              visibleNodes,
              setFocusedPath,
              setSelectedPaths,
            );
            if (!handledMulti) {
              actions.openFileSurface(node.path, undefined, undefined, projectId);
            }
          }}
        >
          <FileCode2
            size={14}
            className={`ce-file-icon ${fileAccentClass(node.name)}`}
            aria-hidden="true"
          />
          <span className="ce-row-label">{node.name}</span>
          {fileDiag && (fileDiag.errors > 0 || fileDiag.warnings > 0) && (
            <span className="ce-tree-meta">
              {fileDiag.errors > 0 && (
                <HostTooltip content={`${fileDiag.errors} errors`}>
                  <span className="ce-diag-num ce-diag-num--error">{fileDiag.errors}</span>
                </HostTooltip>
              )}
              {fileDiag.warnings > 0 && (
                <HostTooltip content={`${fileDiag.warnings} warnings`}>
                  <span className="ce-diag-num ce-diag-num--warning">{fileDiag.warnings}</span>
                </HostTooltip>
              )}
            </span>
          )}
          {aiTouchedSet.has(node.path) && (
            <HostTooltip content={t('explorer.aiBadgeTitle')}>
              <span className="ce-ai-badge">{t('explorer.aiBadge')}</span>
            </HostTooltip>
          )}
          {badge && (
            <HostTooltip content={`Git status: ${badge.code}`}>
              <span className={`ce-git-letter ce-git-letter--${badge.tone}`}>{badge.code}</span>
            </HostTooltip>
          )}
        </button>
      </HostTooltip>
      <span className="ce-row-actions">
        <HostTooltip content={isPinned ? t('editor.unpin') : t('editor.pin')}>
          <button
            type="button"
            className="ce-icon-btn ce-icon-btn--sm"
            data-pinned={isPinned || undefined}
            aria-label={isPinned ? `Unpin ${node.name}` : `Pin ${node.name}`}
            onClick={(e) => {
              e.stopPropagation();
              togglePin(node.path);
            }}
          >
            <Pin size={11} aria-hidden="true" />
          </button>
        </HostTooltip>
        <HostTooltip content={`Rename ${node.name}`}>
          <button
            type="button"
            className="ce-icon-btn ce-icon-btn--sm"
            aria-label={`Rename ${node.name}`}
            onClick={(e) => {
              e.stopPropagation();
              startInlineRename(node.path, false);
            }}
          >
            <Pencil size={11} aria-hidden="true" />
          </button>
        </HostTooltip>
      </span>
    </div>
  );
}
