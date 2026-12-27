/**
 * @file 渲染 Code Explorer IDE 的可展开文件树列表、行内新建/重命名输入框、拖拽目标与诊断/Git/AI 徽章。
 * @implementation 从 FileTreeSidebar 拆分纯树形列表视图，保持 WAI-ARIA tree/treeitem 语义与键盘/多选/拖拽交互一致。
 * @updated 2026-12-26T19:20:00-08:00
 */
import type {
  Dispatch,
  DragEvent as ReactDragEvent,
  KeyboardEvent as ReactKeyboardEvent,
  MouseEvent as ReactMouseEvent,
  MutableRefObject,
  SetStateAction,
} from 'react';
import {
  ChevronDown,
  ChevronRight,
  FileCode2,
  FilePlus2,
  Folder,
  FolderOpen,
  FolderPlus,
  Pencil,
  Pin,
  X,
} from 'lucide-react';
import type { aggregateDiagnosticsByTreePath } from '../diagnostics-tree-counts';
import type { FileTreeClipboardEntry } from '../file-tree-context-actions';
import {
  canDropTreeNodes,
  filterMinimalBatchTargets,
  resolveDropDestinationDir,
  resolveTreeSelection,
} from '../file-tree-enhancements';
import type { VisibleTreeNode } from '../file-tree-navigation';
import type { PluginMessageKey } from '../i18n';
import {
  fileAccentClass,
  gitStatusBadge,
  type CodeExplorerActions,
  type GitStatusFile,
} from '../types';
import { TREE_DRAG_MIME, type InlineEditState } from './types';

export interface FileTreeListProps {
  readonly projectId: string | null;
  readonly actions: CodeExplorerActions;
  readonly visibleNodes: readonly VisibleTreeNode[];
  readonly loadingDirs: ReadonlySet<string>;
  readonly needle: string;
  readonly activeFilePath: string | null;
  readonly focusedPath: string | null;
  readonly effectiveFocusPath: string | null;
  readonly selectedPaths: ReadonlySet<string>;
  readonly dropTargetDir: string | null;
  readonly clipboard: FileTreeClipboardEntry | null;
  readonly inlineEdit: InlineEditState | null;
  readonly inlineDraft: string;
  readonly inlineError: string;
  readonly mutating: boolean;
  readonly pinned: readonly string[];
  readonly gitMap: ReadonlyMap<string, GitStatusFile>;
  readonly dirtyDirs: ReadonlySet<string>;
  readonly treeDiagnostics: ReturnType<typeof aggregateDiagnosticsByTreePath>;
  readonly aiTouchedSet: ReadonlySet<string>;
  readonly rowRefs: MutableRefObject<Map<string, HTMLElement>>;
  readonly inlineInputRef: MutableRefObject<HTMLInputElement | null>;
  readonly selectionAnchorRef: MutableRefObject<string | null>;
  readonly dragPathsRef: MutableRefObject<readonly string[]>;
  readonly handleTreeKeyDown: (event: ReactKeyboardEvent<HTMLDivElement>) => void;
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
  readonly startInlineCreate: (
    mode: 'create-file' | 'create-dir',
    explicitParentDir?: string,
  ) => Promise<void>;
  readonly startInlineRename: (targetPath: string, isDirectory: boolean) => void;
  readonly submitInlineEdit: () => Promise<void>;
  readonly togglePin: (filePath: string) => void;
  readonly setFilter: Dispatch<SetStateAction<string>>;
  readonly setFocusedPath: Dispatch<SetStateAction<string | null>>;
  readonly setSelectedPaths: Dispatch<SetStateAction<ReadonlySet<string>>>;
  readonly setDropTargetDir: Dispatch<SetStateAction<string | null>>;
  readonly setInlineEdit: Dispatch<SetStateAction<InlineEditState | null>>;
  readonly setInlineDraft: Dispatch<SetStateAction<string>>;
  readonly setInlineError: Dispatch<SetStateAction<string>>;
  readonly t: (key: PluginMessageKey, params?: Readonly<Record<string, string | number>>) => string;
}

export function FileTreeList(props: FileTreeListProps) {
  const {
    projectId,
    actions,
    visibleNodes,
    loadingDirs,
    needle,
    activeFilePath,
    focusedPath,
    effectiveFocusPath,
    selectedPaths,
    dropTargetDir,
    clipboard,
    inlineEdit,
    inlineDraft,
    inlineError,
    mutating,
    pinned,
    gitMap,
    dirtyDirs,
    treeDiagnostics,
    aiTouchedSet,
    rowRefs,
    inlineInputRef,
    selectionAnchorRef,
    dragPathsRef,
    handleTreeKeyDown,
    handleDropOnDir,
    openContextMenu,
    focusTreeRow,
    toggleFolder,
    startInlineCreate,
    startInlineRename,
    submitInlineEdit,
    togglePin,
    setFilter,
    setFocusedPath,
    setSelectedPaths,
    setDropTargetDir,
    setInlineEdit,
    setInlineDraft,
    setInlineError,
    t,
  } = props;

  const renderIndentGuides = (depth: number) => {
    if (depth <= 0) return null;
    const guides = [];
    for (let i = 0; i < depth; i += 1) {
      guides.push(
        <span
          key={i}
          className="ce-indent-guide"
          style={{ left: `${i * 14 + 13}px` }}
          aria-hidden="true"
        />,
      );
    }
    return guides;
  };

  const renderInlineCreateRow = (parentDir: string, depth: number) => {
    if (!inlineEdit || inlineEdit.mode === 'rename' || inlineEdit.parentDir !== parentDir) {
      return null;
    }
    const isDir = inlineEdit.mode === 'create-dir';
    return (
      <div
        key={`inline-create:${parentDir}`}
        className="ce-inline-edit-wrap"
        style={{ paddingLeft: `${depth * 14 + 8}px` }}
      >
        {renderIndentGuides(depth)}
        {isDir ? (
          <Folder size={14} className="ce-folder-icon" aria-hidden="true" />
        ) : (
          <FileCode2 size={14} className="ce-file-icon ce-file-icon--ts" aria-hidden="true" />
        )}
        <div className="ce-inline-input-col">
          <input
            ref={inlineInputRef}
            type="text"
            className="ce-inline-input"
            value={inlineDraft}
            disabled={mutating}
            placeholder={isDir ? 'Folder name...' : 'File name...'}
            aria-label={isDir ? 'New folder name' : 'New file name'}
            aria-invalid={inlineError ? true : undefined}
            spellCheck={false}
            autoComplete="off"
            onChange={(e) => {
              setInlineDraft(e.target.value);
              if (inlineError) setInlineError('');
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                void submitInlineEdit();
              } else if (e.key === 'Escape') {
                e.preventDefault();
                setInlineEdit(null);
                setInlineError('');
                if (parentDir) focusTreeRow(parentDir);
              }
            }}
          />
          {inlineError && <div className="ce-inline-error">{inlineError}</div>}
        </div>
        <button
          type="button"
          className="ce-icon-btn ce-icon-btn--sm"
          title="Cancel"
          aria-label="Cancel"
          onClick={() => {
            setInlineEdit(null);
            setInlineError('');
            if (parentDir) focusTreeRow(parentDir);
          }}
        >
          <X size={12} aria-hidden="true" />
        </button>
      </div>
    );
  };

  return (
    <div
      className="ce-list ce-tree"
      role="tree"
      aria-label="Workspace files"
      aria-multiselectable="true"
      data-drop-target={dropTargetDir === '' || undefined}
      onKeyDown={handleTreeKeyDown}
      onDragOver={(e) => {
        if (e.target !== e.currentTarget) return;
        const sources = dragPathsRef.current;
        if (sources.length > 0 && !canDropTreeNodes(sources, '')) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = sources.length > 0 ? 'move' : 'copy';
        if (dropTargetDir !== '') setDropTargetDir('');
      }}
      onDragLeave={(e) => {
        if (e.target === e.currentTarget && dropTargetDir === '') {
          setDropTargetDir(null);
        }
      }}
      onDrop={(e) => {
        if (e.target === e.currentTarget) {
          void handleDropOnDir(e, '');
        }
      }}
      onContextMenu={(e) => {
        if (e.target === e.currentTarget) {
          openContextMenu(e, '', true, true);
        }
      }}
    >
      {renderInlineCreateRow('', 0)}

      {loadingDirs.has('') && visibleNodes.length === 0 ? (
        <div className="ce-loading-row">Loading files...</div>
      ) : needle && visibleNodes.length === 0 ? (
        <div className="ce-empty">
          <span>No loaded files match filter.</span>
          <button type="button" className="ce-btn ce-empty-reset" onClick={() => setFilter('')}>
            Clear filter
          </button>
        </div>
      ) : (
        visibleNodes.map((node) => {
          const isRenaming = inlineEdit?.mode === 'rename' && inlineEdit.targetPath === node.path;
          const isFocused = effectiveFocusPath === node.path;
          const isActive = !node.isDirectory && activeFilePath === node.path;

          if (isRenaming) {
            return (
              <div
                key={node.path}
                className="ce-inline-edit-wrap"
                style={{ paddingLeft: `${node.depth * 14 + 8}px` }}
              >
                {renderIndentGuides(node.depth)}
                {node.isDirectory ? (
                  <Folder size={14} className="ce-folder-icon" aria-hidden="true" />
                ) : (
                  <FileCode2
                    size={14}
                    className={`ce-file-icon ${fileAccentClass(node.name)}`}
                    aria-hidden="true"
                  />
                )}
                <div className="ce-inline-input-col">
                  <input
                    ref={inlineInputRef}
                    type="text"
                    className="ce-inline-input"
                    value={inlineDraft}
                    disabled={mutating}
                    aria-label={`Rename ${node.name}`}
                    aria-invalid={inlineError ? true : undefined}
                    spellCheck={false}
                    autoComplete="off"
                    onChange={(e) => {
                      setInlineDraft(e.target.value);
                      if (inlineError) setInlineError('');
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        void submitInlineEdit();
                      } else if (e.key === 'Escape') {
                        e.preventDefault();
                        setInlineEdit(null);
                        setInlineError('');
                        focusTreeRow(node.path);
                      }
                    }}
                  />
                  {inlineError && <div className="ce-inline-error">{inlineError}</div>}
                </div>
                <button
                  type="button"
                  className="ce-icon-btn ce-icon-btn--sm"
                  title="Cancel rename"
                  aria-label="Cancel rename"
                  onClick={() => {
                    setInlineEdit(null);
                    setInlineError('');
                    focusTreeRow(node.path);
                  }}
                >
                  <X size={12} aria-hidden="true" />
                </button>
              </div>
            );
          }

          if (node.isDirectory) {
            const hasDirtyChild = dirtyDirs.has(node.path);
            const dirDiag = treeDiagnostics.byDir.get(node.path);
            return (
              <div key={node.path} className="ce-tree-branch">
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
                    const dragList =
                      selectedPaths.has(node.path) && selectedPaths.size > 1
                        ? filterMinimalBatchTargets([...selectedPaths])
                        : [node.path];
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
                  {renderIndentGuides(node.depth)}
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
                      setFocusedPath(node.path);
                      if (e.metaKey || e.ctrlKey || e.shiftKey) {
                        const nextSel = resolveTreeSelection(
                          selectedPaths,
                          selectionAnchorRef.current,
                          visibleNodes.map((n) => n.path),
                          node.path,
                          { multi: e.metaKey || e.ctrlKey, range: e.shiftKey },
                        );
                        setSelectedPaths(nextSel.selected);
                        selectionAnchorRef.current = nextSel.anchor;
                        return;
                      }
                      setSelectedPaths(new Set([node.path]));
                      selectionAnchorRef.current = node.path;
                      toggleFolder(node.path);
                    }}
                    title={node.path}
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
                          <span
                            className="ce-diag-num ce-diag-num--error"
                            title={`${dirDiag.errors} errors`}
                          >
                            {dirDiag.errors}
                          </span>
                        )}
                        {dirDiag.warnings > 0 && (
                          <span
                            className="ce-diag-num ce-diag-num--warning"
                            title={`${dirDiag.warnings} warnings`}
                          >
                            {dirDiag.warnings}
                          </span>
                        )}
                      </span>
                    )}
                    {hasDirtyChild && (
                      <span className="ce-dot ce-dot--warning" title="Contains modified files" />
                    )}
                  </button>
                  <span className="ce-row-actions">
                    <button
                      type="button"
                      className="ce-icon-btn ce-icon-btn--sm"
                      title={`New file in ${node.name}`}
                      aria-label={`New file in ${node.name}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        void startInlineCreate('create-file', node.path);
                      }}
                    >
                      <FilePlus2 size={11} aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      className="ce-icon-btn ce-icon-btn--sm"
                      title={`Rename ${node.name}`}
                      aria-label={`Rename ${node.name}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        startInlineRename(node.path, true);
                      }}
                    >
                      <Pencil size={11} aria-hidden="true" />
                    </button>
                  </span>
                </div>
                {node.isExpanded && renderInlineCreateRow(node.path, node.depth + 1)}
                {node.isExpanded && loadingDirs.has(node.path) && (
                  <div
                    className="ce-loading-row"
                    style={{ paddingLeft: `${(node.depth + 1) * 14 + 22}px` }}
                  >
                    Loading...
                  </div>
                )}
              </div>
            );
          }

          const gitInfo = gitMap.get(node.path);
          const badge = gitInfo ? gitStatusBadge(gitInfo) : null;
          const fileDiag = treeDiagnostics.byFile.get(node.path);
          const isPinned = pinned.includes(node.path);

          return (
            <div
              key={node.path}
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
                const dragList =
                  selectedPaths.has(node.path) && selectedPaths.size > 1
                    ? filterMinimalBatchTargets([...selectedPaths])
                    : [node.path];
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
              {renderIndentGuides(node.depth)}
              <button
                ref={(el) => {
                  if (el) rowRefs.current.set(node.path, el);
                  else rowRefs.current.delete(node.path);
                }}
                type="button"
                role="treeitem"
                aria-selected={
                  selectedPaths.has(node.path) || isActive || focusedPath === node.path
                }
                aria-level={node.depth + 1}
                tabIndex={isFocused ? 0 : -1}
                className="ce-tree-row-main"
                style={{ paddingLeft: `${node.depth * 14 + 22}px` }}
                onFocus={() => setFocusedPath(node.path)}
                onClick={(e) => {
                  setFocusedPath(node.path);
                  if (e.metaKey || e.ctrlKey || e.shiftKey) {
                    const nextSel = resolveTreeSelection(
                      selectedPaths,
                      selectionAnchorRef.current,
                      visibleNodes.map((n) => n.path),
                      node.path,
                      { multi: e.metaKey || e.ctrlKey, range: e.shiftKey },
                    );
                    setSelectedPaths(nextSel.selected);
                    selectionAnchorRef.current = nextSel.anchor;
                    return;
                  }
                  setSelectedPaths(new Set([node.path]));
                  selectionAnchorRef.current = node.path;
                  actions.openFileSurface(node.path, undefined, undefined, projectId);
                }}
                title={node.path}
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
                      <span
                        className="ce-diag-num ce-diag-num--error"
                        title={`${fileDiag.errors} errors`}
                      >
                        {fileDiag.errors}
                      </span>
                    )}
                    {fileDiag.warnings > 0 && (
                      <span
                        className="ce-diag-num ce-diag-num--warning"
                        title={`${fileDiag.warnings} warnings`}
                      >
                        {fileDiag.warnings}
                      </span>
                    )}
                  </span>
                )}
                {aiTouchedSet.has(node.path) && (
                  <span className="ce-ai-badge" title={t('explorer.aiBadgeTitle')}>
                    {t('explorer.aiBadge')}
                  </span>
                )}
                {badge && (
                  <span
                    className={`ce-git-letter ce-git-letter--${badge.tone}`}
                    title={`Git status: ${badge.code}`}
                  >
                    {badge.code}
                  </span>
                )}
              </button>
              <span className="ce-row-actions">
                <button
                  type="button"
                  className="ce-icon-btn ce-icon-btn--sm"
                  data-pinned={isPinned || undefined}
                  title={isPinned ? t('editor.unpin') : t('editor.pin')}
                  aria-label={isPinned ? `Unpin ${node.name}` : `Pin ${node.name}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    togglePin(node.path);
                  }}
                >
                  <Pin size={11} aria-hidden="true" />
                </button>
                <button
                  type="button"
                  className="ce-icon-btn ce-icon-btn--sm"
                  title={`Rename ${node.name}`}
                  aria-label={`Rename ${node.name}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    startInlineRename(node.path, false);
                  }}
                >
                  <Pencil size={11} aria-hidden="true" />
                </button>
              </span>
            </div>
          );
        })
      )}
    </div>
  );
}
