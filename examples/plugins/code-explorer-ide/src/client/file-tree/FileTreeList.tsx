/**
 * @file 渲染 Code Explorer IDE 的可展开文件树列表、行内新建/重命名输入框、拖拽目标与诊断/Git/AI 徽章。
 * @implementation 协调 WAI-ARIA tree 容器与根级拖放/右键事件，将行内编辑、目录分支与文件行委托至 list/ 子模块。
 * @updated 2026-12-29T23:44:00-08:00
 */
import type {
  Dispatch,
  DragEvent as ReactDragEvent,
  KeyboardEvent as ReactKeyboardEvent,
  MouseEvent as ReactMouseEvent,
  MutableRefObject,
  SetStateAction,
} from 'react';
import type { aggregateDiagnosticsByTreePath } from '../diagnostics-tree-counts';
import type { FileTreeClipboardEntry } from '../file-tree-context-actions';
import { canDropTreeNodes } from '../file-tree-enhancements';
import type { VisibleTreeNode } from '../file-tree-navigation';
import type { PluginMessageKey } from '../i18n';
import type { CodeExplorerActions, GitStatusFile } from '../types';
import { DirectoryRow } from './list/DirectoryRow';
import { FileRow } from './list/FileRow';
import { InlineCreateRow } from './list/InlineCreateRow';
import { InlineRenameRow } from './list/InlineRenameRow';
import type { InlineEditState } from './types';

export interface FileTreeListProps {
  readonly projectId: string | null;
  readonly actions: CodeExplorerActions;
  readonly visibleNodes: readonly VisibleTreeNode[];
  readonly loadingDirs: ReadonlySet<string>;
  readonly expandingAll: boolean;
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
  readonly handleExpandSubfolders: (dirPath: string) => void | Promise<void>;
  readonly handleCollapseSubfolders: (dirPath: string) => void;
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
    expandingAll,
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
    handleExpandSubfolders,
    handleCollapseSubfolders,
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
      <InlineCreateRow
        parentDir=""
        depth={0}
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
              <InlineRenameRow
                key={node.path}
                node={node}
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
            );
          }

          if (node.isDirectory) {
            return (
              <DirectoryRow
                key={node.path}
                node={node}
                isFocused={isFocused}
                visibleNodes={visibleNodes}
                loadingDirs={loadingDirs}
                expandingAll={expandingAll}
                focusedPath={focusedPath}
                selectedPaths={selectedPaths}
                dropTargetDir={dropTargetDir}
                clipboard={clipboard}
                inlineEdit={inlineEdit}
                inlineDraft={inlineDraft}
                inlineError={inlineError}
                mutating={mutating}
                dirtyDirs={dirtyDirs}
                treeDiagnostics={treeDiagnostics}
                rowRefs={rowRefs}
                inlineInputRef={inlineInputRef}
                selectionAnchorRef={selectionAnchorRef}
                dragPathsRef={dragPathsRef}
                handleDropOnDir={handleDropOnDir}
                openContextMenu={openContextMenu}
                focusTreeRow={focusTreeRow}
                toggleFolder={toggleFolder}
                handleExpandSubfolders={handleExpandSubfolders}
                handleCollapseSubfolders={handleCollapseSubfolders}
                startInlineCreate={startInlineCreate}
                startInlineRename={startInlineRename}
                submitInlineEdit={submitInlineEdit}
                setFocusedPath={setFocusedPath}
                setSelectedPaths={setSelectedPaths}
                setDropTargetDir={setDropTargetDir}
                setInlineEdit={setInlineEdit}
                setInlineDraft={setInlineDraft}
                setInlineError={setInlineError}
                t={t}
              />
            );
          }

          return (
            <FileRow
              key={node.path}
              node={node}
              isActive={isActive}
              isFocused={isFocused}
              projectId={projectId}
              actions={actions}
              visibleNodes={visibleNodes}
              focusedPath={focusedPath}
              selectedPaths={selectedPaths}
              dropTargetDir={dropTargetDir}
              clipboard={clipboard}
              mutating={mutating}
              pinned={pinned}
              gitMap={gitMap}
              treeDiagnostics={treeDiagnostics}
              aiTouchedSet={aiTouchedSet}
              rowRefs={rowRefs}
              selectionAnchorRef={selectionAnchorRef}
              dragPathsRef={dragPathsRef}
              handleDropOnDir={handleDropOnDir}
              openContextMenu={openContextMenu}
              startInlineRename={startInlineRename}
              togglePin={togglePin}
              setFocusedPath={setFocusedPath}
              setSelectedPaths={setSelectedPaths}
              setDropTargetDir={setDropTargetDir}
              t={t}
            />
          );
        })
      )}
    </div>
  );
}
