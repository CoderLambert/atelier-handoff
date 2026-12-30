/**
 * @file 渲染 Code Explorer IDE 侧边栏文件树与置顶列表，支持文件/目录 CRUD、右键菜单、键盘导航与实时诊断/Git 状态角标。
 * @implementation 遵循 DESIGN.md Operate 模式与 WAI-ARIA tree/tablist 规范，通过受控行内编辑与 Portal 弹层实现零原生弹窗 CRUD，并同步多标签与置顶状态。
 * @updated 2026-12-28T13:17:00-08:00
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { aggregateDiagnosticsByTreePath } from './diagnostics-tree-counts';
import { type FileTreeClipboardEntry } from './file-tree-context-actions';
import { flattenVisibleTree, getAncestorDirs, normalizeTreePath } from './file-tree-navigation';
import { FileTreeCompareModal } from './file-tree/FileTreeCompareModal';
import { FileTreeConfirmDialog } from './file-tree/FileTreeConfirmDialog';
import { FileTreeContextMenu } from './file-tree/FileTreeContextMenu';
import { FileTreeHeader } from './file-tree/FileTreeHeader';
import { FileTreeList } from './file-tree/FileTreeList';
import { PinnedFilesList } from './file-tree/PinnedFilesList';
import {
  type CompareModalState,
  type ContextMenuState,
  type FileTreeSidebarProps,
  type InlineEditState,
  type PendingConfirmState,
  type SidebarTab,
} from './file-tree/types';
import { useFileTreeClipboard } from './file-tree/useFileTreeClipboard';
import { useFileTreeContextActions } from './file-tree/useFileTreeContextActions';
import { useFileTreeContextMenuState } from './file-tree/useFileTreeContextMenuState';
import { useFileTreeCrud } from './file-tree/useFileTreeCrud';
import { useFileTreeData } from './file-tree/useFileTreeData';
import { useFileTreeKeyboard } from './file-tree/useFileTreeKeyboard';
import { usePluginI18n } from './i18n';
import { OutlinePanel } from './OutlinePanel';
import { TimelinePanel } from './TimelinePanel';
import { PLUGIN_ID, type GitStatusFile } from './types';

export type { FileTreeSidebarProps } from './file-tree/types';

export function FileTreeSidebar({ projectId, sdk, actions }: FileTreeSidebarProps) {
  const [tab, setTab] = useState<SidebarTab>('files');
  const [filter, setFilter] = useState('');
  const [focusedPath, setFocusedPath] = useState<string | null>(null);
  const [inlineEdit, setInlineEdit] = useState<InlineEditState | null>(null);
  const [inlineDraft, setInlineDraft] = useState('');
  const [inlineError, setInlineError] = useState('');
  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null);
  const [clipboard, setClipboard] = useState<FileTreeClipboardEntry | null>(null);
  const [selectedPaths, setSelectedPaths] = useState<ReadonlySet<string>>(() => new Set());
  const [dropTargetDir, setDropTargetDir] = useState<string | null>(null);
  const [compareAnchorPath, setCompareAnchorPath] = useState<string | null>(null);
  const [compareModal, setCompareModal] = useState<CompareModalState | null>(null);
  const [pendingConfirm, setPendingConfirm] = useState<PendingConfirmState | null>(null);
  const [confirmError, setConfirmError] = useState('');
  const [mutating, setMutating] = useState(false);
  const [outlineFocusSeq, setOutlineFocusSeq] = useState(0);

  const selectionAnchorRef = useRef<string | null>(null);
  const dragPathsRef = useRef<readonly string[]>([]);
  const compareReqSeqRef = useRef(0);
  const compareCloseBtnRef = useRef<HTMLButtonElement | null>(null);
  const rowRefs = useRef<Map<string, HTMLElement>>(new Map());
  const inlineInputRef = useRef<HTMLInputElement | null>(null);
  const contextMenuRef = useRef<HTMLDivElement | null>(null);
  const confirmDialogRef = useRef<HTMLDivElement | null>(null);
  const confirmCancelRef = useRef<HTMLButtonElement | null>(null);
  const lastTriggerPathRef = useRef<string | null>(null);

  useEffect(() => {
    return actions.subscribeFocusOutline(() => {
      setTab('files');
      setOutlineFocusSeq((seq) => seq + 1);
    });
  }, [actions]);

  useEffect(() => {
    setClipboard(null);
    setSelectedPaths(new Set());
    selectionAnchorRef.current = null;
    dragPathsRef.current = [];
    setDropTargetDir(null);
    setCompareAnchorPath(null);
    setCompareModal(null);
  }, [projectId]);

  const [pinned, togglePin] = actions.usePinnedFiles(projectId);
  const { diagnostics } = actions.useProjectDiagnostics(projectId);
  const { locale, t } = usePluginI18n();
  const editorTabs = actions.useEditorTabs(projectId);
  const workspaceSearch = actions.useWorkspaceSearch(projectId);
  const aiTouchedFiles = actions.useAiTouchedFiles(projectId);
  const aiTouchedSet = useMemo(
    () => new Set(aiTouchedFiles.map((item) => item.path)),
    [aiTouchedFiles],
  );
  const activeFilePath = editorTabs.state.activePath;

  const onResetOverlays = useCallback(() => {
    setInlineEdit(null);
    setContextMenu(null);
    setPendingConfirm(null);
    setConfirmError('');
    setMutating(false);
  }, []);
  const onResetFocus = useCallback(() => setFocusedPath(null), []);
  const onCloseContextMenu = useCallback(() => setContextMenu(null), []);

  const {
    dirCache,
    setDirCache,
    dirCacheRef,
    expanded,
    setExpanded,
    loadingDirs,
    expandingAll,
    gitFiles,
    error,
    refreshGenRef,
    fetchDir,
    refreshGit,
    refreshAll,
    toggleFolder,
    expandFolder,
    collapseFolder,
    handleExpandSubfolders,
    handleCollapseSubfolders,
    handleRefreshFolder,
    handleExpandAll,
    handleCollapseAll,
  } = useFileTreeData({ projectId, sdk, onResetOverlays, onResetFocus, onCloseContextMenu, t });

  const treeDiagnostics = useMemo(() => aggregateDiagnosticsByTreePath(diagnostics), [diagnostics]);
  const gitMap = useMemo(() => {
    const map = new Map<string, GitStatusFile>();
    for (const f of gitFiles) {
      if (f?.path) map.set(normalizeTreePath(f.path), f);
    }
    return map;
  }, [gitFiles]);
  const dirtyDirs = useMemo(() => {
    const set = new Set<string>();
    for (const f of gitFiles) {
      const parts = normalizeTreePath(String(f?.path || '')).split('/');
      for (let i = 1; i < parts.length; i += 1) {
        set.add(parts.slice(0, i).join('/'));
      }
    }
    return set;
  }, [gitFiles]);
  const visibleNodes = useMemo(
    () => flattenVisibleTree(dirCache, expanded, filter),
    [dirCache, expanded, filter],
  );
  const visibleNodeByPath = useMemo(() => {
    const map = new Map<string, (typeof visibleNodes)[number]>();
    for (const node of visibleNodes) map.set(node.path, node);
    return map;
  }, [visibleNodes]);

  const focusTreeRow = useCallback((targetPath: string | null) => {
    if (!targetPath) return;
    setFocusedPath(targetPath);
    requestAnimationFrame(() => {
      const el = rowRefs.current.get(targetPath);
      if (el) {
        el.focus();
        el.scrollIntoView?.({ block: 'nearest' });
      }
    });
  }, []);

  useEffect(() => {
    if (!inlineEdit) return;
    requestAnimationFrame(() => {
      const input = inlineInputRef.current;
      if (!input) return;
      input.focus();
      if (inlineEdit.mode === 'rename' && !inlineEdit.isDirectory) {
        const dotIdx = inlineEdit.originalName.lastIndexOf('.');
        if (dotIdx > 0) {
          input.setSelectionRange(0, dotIdx);
          return;
        }
      }
      input.select();
    });
  }, [inlineEdit]);

  useEffect(() => {
    if (!pendingConfirm) return;
    requestAnimationFrame(() => confirmCancelRef.current?.focus());
  }, [pendingConfirm]);

  const { openContextMenu } = useFileTreeContextMenuState({
    contextMenu,
    setContextMenu,
    contextMenuRef,
    rowRefs,
    lastTriggerPathRef,
    selectionAnchorRef,
    setFocusedPath,
    setSelectedPaths,
    focusTreeRow,
  });

  const {
    startInlineCreate,
    startInlineRename,
    requestDelete,
    performRename,
    performDelete,
    submitInlineEdit,
  } = useFileTreeCrud({
    projectId,
    sdk,
    actions,
    editorTabs,
    focusedPath,
    activeFilePath,
    visibleNodeByPath,
    dirCacheRef,
    refreshGenRef,
    lastTriggerPathRef,
    inlineEdit,
    inlineDraft,
    mutating,
    fetchDir,
    expandFolder,
    refreshGit,
    focusTreeRow,
    setTab,
    setFilter,
    setExpanded,
    setDirCache,
    setContextMenu,
    setInlineEdit,
    setInlineDraft,
    setInlineError,
    setPendingConfirm,
    setConfirmError,
    setMutating,
    setFocusedPath,
    t,
  });

  const revealPathInTree = useCallback(
    async (targetPath: string) => {
      const clean = normalizeTreePath(targetPath);
      if (!clean) return;
      setTab('files');
      setFilter('');
      const ancestors = getAncestorDirs(clean);
      for (const dir of ancestors) {
        if (!dirCacheRef.current[dir]) await fetchDir(dir);
      }
      setExpanded((prev) => {
        const next = new Set(prev);
        for (const dir of ancestors) next.add(dir);
        return next;
      });
      setSelectedPaths(new Set([clean]));
      selectionAnchorRef.current = clean;
      focusTreeRow(clean);
    },
    [dirCacheRef, fetchDir, focusTreeRow, setExpanded],
  );

  const handleRevealActiveFile = useCallback(async () => {
    if (!activeFilePath) return;
    await revealPathInTree(activeFilePath);
  }, [activeFilePath, revealPathInTree]);

  useEffect(() => {
    return actions.subscribeRevealInExplorer((targetPath) => void revealPathInTree(targetPath));
  }, [actions, revealPathInTree]);

  const {
    handleBatchAddToChat,
    handleAskAiPrompt,
    handleRunTestInTerminal,
    handleOpenCompare,
    handleFindInFolder,
    handleRevealInFileManager,
    handleOpenInTerminal,
    handleAddToChat,
  } = useFileTreeContextActions({
    projectId,
    sdk,
    actions,
    workspaceSearch,
    compareModal,
    compareReqSeqRef,
    compareCloseBtnRef,
    lastTriggerPathRef,
    focusTreeRow,
    setContextMenu,
    setCompareModal,
    locale,
    t,
  });

  const {
    requestBatchDelete,
    performBatchDelete,
    handleDropOnDir,
    handleCut,
    handleCopy,
    handlePaste,
    handleDuplicate,
  } = useFileTreeClipboard({
    projectId,
    sdk,
    actions,
    editorTabs,
    clipboard,
    mutating,
    dirCacheRef,
    refreshGenRef,
    dragPathsRef,
    lastTriggerPathRef,
    selectionAnchorRef,
    fetchDir,
    refreshGit,
    focusTreeRow,
    setContextMenu,
    setClipboard,
    setSelectedPaths,
    setDropTargetDir,
    setExpanded,
    setDirCache,
    setPendingConfirm,
    setConfirmError,
    setMutating,
    t,
  });

  const handleTreeKeyDown = useFileTreeKeyboard({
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
  });

  const needle = filter.trim().toLowerCase();
  const filteredPinned = useMemo(
    () => (needle ? pinned.filter((p) => p.toLowerCase().includes(needle)) : pinned),
    [pinned, needle],
  );
  const firstVisiblePath = visibleNodes[0]?.path ?? null;
  const effectiveFocusPath =
    focusedPath && visibleNodeByPath.has(focusedPath) ? focusedPath : firstVisiblePath;
  const portalRoot = typeof document !== 'undefined' ? document.body : null;

  return (
    <div data-plugin-id={PLUGIN_ID} className="ce-sidebar">
      <FileTreeHeader
        tab={tab}
        setTab={setTab}
        pinnedCount={pinned.length}
        filter={filter}
        setFilter={setFilter}
        selectedCount={selectedPaths.size}
        activeFilePath={activeFilePath}
        expandingAll={expandingAll}
        onOpenSearch={actions.openSearchSurface}
        onClearSelection={() => {
          setSelectedPaths(new Set());
          selectionAnchorRef.current = null;
        }}
        onCreateFile={() => void startInlineCreate('create-file')}
        onCreateFolder={() => void startInlineCreate('create-dir')}
        onRevealActive={() => void handleRevealActiveFile()}
        onExpandAll={() => void handleExpandAll()}
        onCollapseAll={handleCollapseAll}
        onRefreshAll={refreshAll}
        t={t}
      />

      {error && <div className="ce-error">{error}</div>}

      {tab === 'files' && (
        <>
          <FileTreeList
            projectId={projectId}
            actions={actions}
            visibleNodes={visibleNodes}
            loadingDirs={loadingDirs}
            expandingAll={expandingAll}
            needle={needle}
            activeFilePath={activeFilePath}
            focusedPath={focusedPath}
            effectiveFocusPath={effectiveFocusPath}
            selectedPaths={selectedPaths}
            dropTargetDir={dropTargetDir}
            clipboard={clipboard}
            inlineEdit={inlineEdit}
            inlineDraft={inlineDraft}
            inlineError={inlineError}
            mutating={mutating}
            pinned={pinned}
            gitMap={gitMap}
            dirtyDirs={dirtyDirs}
            treeDiagnostics={treeDiagnostics}
            aiTouchedSet={aiTouchedSet}
            rowRefs={rowRefs}
            inlineInputRef={inlineInputRef}
            selectionAnchorRef={selectionAnchorRef}
            dragPathsRef={dragPathsRef}
            handleTreeKeyDown={handleTreeKeyDown}
            handleDropOnDir={handleDropOnDir}
            openContextMenu={openContextMenu}
            focusTreeRow={focusTreeRow}
            toggleFolder={toggleFolder}
            handleExpandSubfolders={handleExpandSubfolders}
            handleCollapseSubfolders={handleCollapseSubfolders}
            startInlineCreate={startInlineCreate}
            startInlineRename={startInlineRename}
            submitInlineEdit={submitInlineEdit}
            togglePin={togglePin}
            setFilter={setFilter}
            setFocusedPath={setFocusedPath}
            setSelectedPaths={setSelectedPaths}
            setDropTargetDir={setDropTargetDir}
            setInlineEdit={setInlineEdit}
            setInlineDraft={setInlineDraft}
            setInlineError={setInlineError}
            t={t}
          />
          <OutlinePanel
            activePath={activeFilePath}
            activeContent={
              activeFilePath
                ? (editorTabs.state.tabs.find((item) => item.path === activeFilePath)
                    ?.draftContent ?? '')
                : ''
            }
            sdk={sdk}
            projectId={projectId}
            focusRequestSeq={outlineFocusSeq}
            onSelectSymbol={(sym) => {
              if (activeFilePath) {
                actions.openFileSurface(activeFilePath, sym.line, sym.column, projectId);
              }
            }}
          />
          <TimelinePanel
            activePath={activeFilePath}
            sdk={sdk}
            projectId={projectId}
            onOpenFile={(targetPath) => actions.openFileSurface(targetPath, 1, 1, projectId)}
          />
        </>
      )}

      {tab === 'pinned' && (
        <PinnedFilesList
          filteredPinned={filteredPinned}
          aiTouchedFiles={aiTouchedFiles}
          needle={needle}
          activeFilePath={activeFilePath}
          setFilter={setFilter}
          projectId={projectId}
          actions={actions}
          gitMap={gitMap}
          onTogglePin={togglePin}
        />
      )}

      {contextMenu && portalRoot && (
        <FileTreeContextMenu
          contextMenu={contextMenu}
          portalRoot={portalRoot}
          contextMenuRef={contextMenuRef}
          sdk={sdk}
          actions={actions}
          projectId={projectId}
          clipboard={clipboard}
          gitMap={gitMap}
          selectedPaths={selectedPaths}
          dirCacheRef={dirCacheRef}
          pinned={pinned}
          mutating={mutating}
          expandingAll={expandingAll}
          compareAnchorPath={compareAnchorPath}
          setContextMenu={setContextMenu}
          setCompareAnchorPath={setCompareAnchorPath}
          togglePin={togglePin}
          startInlineCreate={(...args) => {
            void startInlineCreate(...args);
          }}
          startInlineRename={startInlineRename}
          requestDelete={requestDelete}
          requestBatchDelete={requestBatchDelete}
          handleCut={handleCut}
          handleCopy={handleCopy}
          handlePaste={handlePaste}
          handleDuplicate={(...args) => {
            void handleDuplicate(...args);
          }}
          handleFindInFolder={handleFindInFolder}
          handleRevealInFileManager={(path) => {
            void handleRevealInFileManager(path);
          }}
          handleOpenInTerminal={(...args) => {
            void handleOpenInTerminal(...args);
          }}
          handleAddToChat={(...args) => {
            void handleAddToChat(...args);
          }}
          handleBatchAddToChat={(...args) => {
            void handleBatchAddToChat(...args);
          }}
          handleAskAiPrompt={handleAskAiPrompt}
          handleRunTestInTerminal={(...args) => {
            void handleRunTestInTerminal(...args);
          }}
          handleOpenCompare={(...args) => {
            void handleOpenCompare(...args);
          }}
          handleExpandSubfolders={handleExpandSubfolders}
          handleCollapseSubfolders={handleCollapseSubfolders}
          handleRefreshFolder={handleRefreshFolder}
        />
      )}

      {pendingConfirm && portalRoot && (
        <FileTreeConfirmDialog
          pendingConfirm={pendingConfirm}
          portalRoot={portalRoot}
          mutating={mutating}
          confirmError={confirmError}
          confirmDialogRef={confirmDialogRef}
          confirmCancelRef={confirmCancelRef}
          lastTriggerPathRef={lastTriggerPathRef}
          setPendingConfirm={setPendingConfirm}
          focusTreeRow={focusTreeRow}
          performDelete={performDelete}
          performBatchDelete={performBatchDelete}
          performRename={performRename}
        />
      )}

      {compareModal && portalRoot && (
        <FileTreeCompareModal
          compareModal={compareModal}
          portalRoot={portalRoot}
          sdk={sdk}
          compareCloseBtnRef={compareCloseBtnRef}
          lastTriggerPathRef={lastTriggerPathRef}
          focusTreeRow={focusTreeRow}
          setCompareModal={setCompareModal}
          handleOpenCompare={(...args) => {
            void handleOpenCompare(...args);
          }}
        />
      )}
    </div>
  );
}
