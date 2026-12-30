/**
 * @file 文件树目录分支行组件（包含拖拽目标、诊断/脏状态徽章、目录操作与展开态子创建行）。
 * @implementation 从 FileTreeList.tsx 拆分目录分支渲染，保持 WAI-ARIA treeitem 与交互行为一致。
 * @updated 2026-12-29T23:44:00-08:00
 */
import type {
  Dispatch,
  DragEvent as ReactDragEvent,
  MouseEvent as ReactMouseEvent,
  MutableRefObject,
  SetStateAction,
} from 'react';
import { ChevronDown, ChevronRight, Folder, FolderOpen } from 'lucide-react';
import type { aggregateDiagnosticsByTreePath } from '../../diagnostics-tree-counts';
import type { FileTreeClipboardEntry } from '../../file-tree-context-actions';
import { canDropTreeNodes } from '../../file-tree-enhancements';
import type { VisibleTreeNode } from '../../file-tree-navigation';
import { HostTooltip } from '../../host-ui-registry';
import type { PluginMessageKey } from '../../i18n';
import { FolderRowActions } from '../FolderRowActions';
import { IndentGuides } from '../IndentGuides';
import { TREE_DRAG_MIME, type InlineEditState } from '../types';
import { InlineCreateRow } from './InlineCreateRow';
import { applyRowSelection, resolveDragList } from './row-helpers';

export interface DirectoryRowProps {
  readonly node: VisibleTreeNode;
  readonly isFocused: boolean;
  readonly visibleNodes: readonly VisibleTreeNode[];
  readonly loadingDirs: ReadonlySet<string>;
  readonly expandingAll: boolean;
  readonly focusedPath: string | null;
  readonly selectedPaths: ReadonlySet<string>;
  readonly dropTargetDir: string | null;
  readonly clipboard: FileTreeClipboardEntry | null;
  readonly inlineEdit: InlineEditState | null;
  readonly inlineDraft: string;
  readonly inlineError: string;
  readonly mutating: boolean;
  readonly dirtyDirs: ReadonlySet<string>;
  readonly treeDiagnostics: ReturnType<typeof aggregateDiagnosticsByTreePath>;
  readonly rowRefs: MutableRefObject<Map<string, HTMLElement>>;
  readonly inlineInputRef: MutableRefObject<HTMLInputElement | null>;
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
  readonly focusTreeRow: (targetPath: string | null) => void;
  readonly toggleFolder: (dirPath: string) => void;
  readonly handleExpandSubfolders: (dirPath: string) => void | Promise<void>;
  readonly handleCollapseSubfolders: (dirPath: string) => void;
  readonly startInlineCreate: (
    mode: 'create-file' | 'create-dir',
    explicitParentDir?: string,
  ) => Promise<void>;
  readonly startInlineRename: (targetPath: string, isDirectory: boolean) => void;
  readonly submitInlineEdit: () => Promise<void>;
  readonly setFocusedPath: Dispatch<SetStateAction<string | null>>;
  readonly setSelectedPaths: Dispatch<SetStateAction<ReadonlySet<string>>>;
  readonly setDropTargetDir: Dispatch<SetStateAction<string | null>>;
  readonly setInlineEdit: Dispatch<SetStateAction<InlineEditState | null>>;
  readonly setInlineDraft: Dispatch<SetStateAction<string>>;
  readonly setInlineError: Dispatch<SetStateAction<string>>;
  readonly t: (key: PluginMessageKey, params?: Readonly<Record<string, string | number>>) => string;
}

export function DirectoryRow({
  node,
  isFocused,
  visibleNodes,
  loadingDirs,
  expandingAll,
  focusedPath,
  selectedPaths,
  dropTargetDir,
  clipboard,
  inlineEdit,
  inlineDraft,
  inlineError,
  mutating,
  dirtyDirs,
  treeDiagnostics,
  rowRefs,
  inlineInputRef,
  selectionAnchorRef,
  dragPathsRef,
  handleDropOnDir,
  openContextMenu,
  focusTreeRow,
  toggleFolder,
  handleExpandSubfolders,
  handleCollapseSubfolders,
  startInlineCreate,
  startInlineRename,
  submitInlineEdit,
  setFocusedPath,
  setSelectedPaths,
  setDropTargetDir,
  setInlineEdit,
  setInlineDraft,
  setInlineError,
  t,
}: DirectoryRowProps) {
  const hasDirtyChild = dirtyDirs.has(node.path);
  const dirDiag = treeDiagnostics.byDir.get(node.path);

  return (
    <div className="ce-tree-branch">
      <div
        className={
          clipboard?.mode === 'cut' && clipboard.path === node.path
            ? 'ce-tree-row ce-tree-row--cut'
            : 'ce-tree-row'
        }
        draggable={!mutating}
        data-focused={focusedPath === node.path || undefined}
        data-selected={selectedPaths.has(node.path) || undefined}
        data-drop-target={dropTargetDir === node.path || undefined}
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
          const sources = dragPathsRef.current;
          if (sources.length > 0 && !canDropTreeNodes(sources, node.path)) return;
          e.preventDefault();
          e.stopPropagation();
          e.dataTransfer.dropEffect = sources.length > 0 ? 'move' : 'copy';
          if (dropTargetDir !== node.path) setDropTargetDir(node.path);
        }}
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
            if (dropTargetDir === node.path) setDropTargetDir(null);
          }
        }}
        onDrop={(e) => void handleDropOnDir(e, node.path)}
        onContextMenu={(e) => openContextMenu(e, node.path, true)}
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
            aria-expanded={node.isExpanded}
            aria-selected={selectedPaths.has(node.path) || focusedPath === node.path}
            aria-level={node.depth + 1}
            tabIndex={isFocused ? 0 : -1}
            className="ce-tree-row-main"
            style={{ paddingLeft: `${node.depth * 14 + 6}px` }}
            onFocus={() => setFocusedPath(node.path)}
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
                toggleFolder(node.path);
              }
            }}
          >
            {node.isExpanded ? (
              <ChevronDown size={13} className="ce-icon-muted" aria-hidden="true" />
            ) : (
              <ChevronRight size={13} className="ce-icon-muted" aria-hidden="true" />
            )}
            {node.isExpanded ? (
              <FolderOpen size={14} className="ce-folder-icon" aria-hidden="true" />
            ) : (
              <Folder size={14} className="ce-folder-icon" aria-hidden="true" />
            )}
            <span className="ce-row-label">{node.name}</span>
            {dirDiag && (dirDiag.errors > 0 || dirDiag.warnings > 0) && (
              <span className="ce-tree-meta">
                {dirDiag.errors > 0 && (
                  <HostTooltip content={`${dirDiag.errors} errors`}>
                    <span className="ce-diag-num ce-diag-num--error">{dirDiag.errors}</span>
                  </HostTooltip>
                )}
                {dirDiag.warnings > 0 && (
                  <HostTooltip content={`${dirDiag.warnings} warnings`}>
                    <span className="ce-diag-num ce-diag-num--warning">{dirDiag.warnings}</span>
                  </HostTooltip>
                )}
              </span>
            )}
            {hasDirtyChild && (
              <HostTooltip content="Contains modified files">
                <span className="ce-dot ce-dot--warning" />
              </HostTooltip>
            )}
          </button>
        </HostTooltip>
        <FolderRowActions
          path={node.path}
          name={node.name}
          expandingAll={expandingAll}
          onExpandSubfolders={handleExpandSubfolders}
          onCollapseSubfolders={handleCollapseSubfolders}
          onCreateFile={(dir) => startInlineCreate('create-file', dir)}
          onRename={(target) => startInlineRename(target, true)}
          t={t}
        />
      </div>
      {node.isExpanded && (
        <InlineCreateRow
          parentDir={node.path}
          depth={node.depth + 1}
          inlineEdit={inlineEdit}
          inlineDraft={inlineDraft}
          inlineError={inlineError}
          mutating={mutating}
          inlineInputRef={inlineInputRef}
          focusTreeRow={focusTreeRow}
          submitInlineEdit={submitInlineEdit}
          setInlineEdit={setInlineEdit}
          setInlineDraft={setInlineDraft}
          setInlineError={setInlineError}
        />
      )}
      {node.isExpanded && loadingDirs.has(node.path) && (
        <div className="ce-loading-row" style={{ paddingLeft: `${(node.depth + 1) * 14 + 22}px` }}>
          Loading...
        </div>
      )}
    </div>
  );
}
