/**
 * @file 渲染 Code Explorer IDE 侧边栏文件树与置顶列表，支持文件/目录 CRUD、右键菜单、键盘导航与实时诊断/Git 状态角标。
 * @implementation 遵循 DESIGN.md Operate 模式与 WAI-ARIA tree/tablist 规范，通过受控行内编辑与 Portal 弹层实现零原生弹窗 CRUD，并同步多标签与置顶状态。
 * @updated 2026-12-26
 */
import type {
  ComponentType,
  DragEvent as ReactDragEvent,
  KeyboardEvent as ReactKeyboardEvent,
  MouseEvent as ReactMouseEvent,
} from 'react';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type {
  AtelierHostDiffBlockProps,
  AtelierHostSDK,
  PluginSlotRenderProps,
} from '@atelier/plugin-sdk';
import {
  AlertTriangle,
  ArrowLeftRight,
  ChevronDown,
  ChevronRight,
  ChevronsDownUp,
  ClipboardPaste,
  Copy,
  CopyPlus,
  Crosshair,
  FileCode2,
  FileDiff,
  FilePlus2,
  FileType,
  Folder,
  FolderOpen,
  FolderPlus,
  FolderSearch,
  MessageSquarePlus,
  Pencil,
  Pin,
  Play,
  RefreshCw,
  Scissors,
  Search,
  Sparkles,
  Terminal,
  Trash2,
  X,
} from 'lucide-react';
import { aggregateDiagnosticsByTreePath } from './diagnostics-tree-counts';
import { usePluginI18n } from './i18n';
import { OutlinePanel } from './OutlinePanel';
import { TimelinePanel } from './TimelinePanel';
import {
  flattenVisibleTree,
  getAncestorDirs,
  getParentDir,
  normalizeTreePath,
  resolveTreeKeyAction,
  validateEntryName,
} from './file-tree-navigation';
import {
  buildDuplicateName,
  buildFolderIncludeGlob,
  canPasteIntoTarget,
  resolvePasteDestinationDir,
  type FileTreeClipboardEntry,
} from './file-tree-context-actions';
import {
  buildBatchChatPromptInstruction,
  buildRunTestCommand,
  buildUnifiedFileDiff,
  canDropTreeNodes,
  filterMinimalBatchTargets,
  isTestFilePath,
  resolveDropDestinationDir,
  resolveTreeSelection,
} from './file-tree-enhancements';
import {
  basename,
  copyText,
  fileAccentClass,
  gitStatusBadge,
  PLUGIN_ID,
  type CodeExplorerActions,
  type CopyPathResponse,
  type CreateDirResponse,
  type CreateFileResponse,
  type DeletePathResponse,
  type DirEntry,
  type GitStatusFile,
  type GitStatusResponse,
  type ListDirResponse,
  type ReadFileResponse,
  type RenamePathResponse,
} from './types';
import { FileTreeCompareModal } from './file-tree/FileTreeCompareModal';
import { useFileTreeClipboard } from './file-tree/useFileTreeClipboard';
import { useFileTreeContextActions } from './file-tree/useFileTreeContextActions';
import { useFileTreeCrud } from './file-tree/useFileTreeCrud';
import { FileTreeConfirmDialog } from './file-tree/FileTreeConfirmDialog';
import { FileTreeContextMenu } from './file-tree/FileTreeContextMenu';
import { FileTreeList } from './file-tree/FileTreeList';
import { PinnedFilesList } from './file-tree/PinnedFilesList';
import {
  MAX_DROPPED_FILE_BYTES,
  TREE_DRAG_MIME,
  type CompareModalState,
  type ContextMenuState,
  type FileTreeSidebarProps,
  type InlineEditState,
  type PendingConfirmState,
  type SidebarTab,
} from './file-tree/types';

export type { FileTreeSidebarProps } from './file-tree/types';

export function FileTreeSidebar({ projectId, sdk, actions }: FileTreeSidebarProps) {
  const [tab, setTab] = useState<SidebarTab>('files');
  const [filter, setFilter] = useState('');
  const [dirCache, setDirCache] = useState<Record<string, readonly DirEntry[]>>({});
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set(['']));
  const [loadingDirs, setLoadingDirs] = useState<Set<string>>(() => new Set());
  const [gitFiles, setGitFiles] = useState<readonly GitStatusFile[]>([]);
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
  const [error, setError] = useState('');
  const [outlineFocusSeq, setOutlineFocusSeq] = useState(0);
  const selectionAnchorRef = useRef<string | null>(null);
  const dragPathsRef = useRef<readonly string[]>([]);
  const compareReqSeqRef = useRef(0);
  const compareCloseBtnRef = useRef<HTMLButtonElement | null>(null);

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

  const rowRefs = useRef<Map<string, HTMLElement>>(new Map());
  const tabRefs = useRef<Record<SidebarTab, HTMLButtonElement | null>>({
    files: null,
    pinned: null,
  });
  const inlineInputRef = useRef<HTMLInputElement | null>(null);
  const contextMenuRef = useRef<HTMLDivElement | null>(null);
  const confirmDialogRef = useRef<HTMLDivElement | null>(null);
  const confirmCancelRef = useRef<HTMLButtonElement | null>(null);
  const lastTriggerPathRef = useRef<string | null>(null);
  const refreshGenRef = useRef(0);
  const dirCacheRef = useRef<Record<string, readonly DirEntry[]>>(dirCache);
  dirCacheRef.current = dirCache;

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
    for (const node of visibleNodes) {
      map.set(node.path, node);
    }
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

  const fetchDir = useCallback(
    async (dirPath: string): Promise<readonly DirEntry[]> => {
      const gen = refreshGenRef.current;
      setLoadingDirs((prev) => new Set(prev).add(dirPath));
      try {
        const res = await sdk.worker.call<ListDirResponse>(
          'fs.listDir',
          { dir: dirPath },
          { projectId },
        );
        if (refreshGenRef.current !== gen) return [];
        const entries = Array.isArray(res?.entries) ? res.entries : [];
        setDirCache((prev) => ({ ...prev, [dirPath]: entries }));
        setError('');
        return entries;
      } catch (err) {
        if (refreshGenRef.current === gen) {
          setError(err instanceof Error ? err.message : String(err));
        }
        return [];
      } finally {
        if (refreshGenRef.current === gen) {
          setLoadingDirs((prev) => {
            const next = new Set(prev);
            next.delete(dirPath);
            return next;
          });
        }
      }
    },
    [projectId, sdk],
  );

  const refreshGit = useCallback(async () => {
    const gen = refreshGenRef.current;
    try {
      const status = await sdk.worker.call<GitStatusResponse>('git.status', {}, { projectId });
      if (refreshGenRef.current !== gen) return;
      setGitFiles(Array.isArray(status?.files) ? status.files : []);
    } catch {
      if (refreshGenRef.current === gen) {
        setGitFiles([]);
      }
    }
  }, [projectId, sdk]);

  const refreshAll = useCallback(() => {
    refreshGenRef.current += 1;
    setDirCache({});
    setGitFiles([]);
    setError('');
    setLoadingDirs(new Set());
    setExpanded(new Set(['']));
    setInlineEdit(null);
    setContextMenu(null);
    setPendingConfirm(null);
    setConfirmError('');
    setMutating(false);
    void fetchDir('');
    void refreshGit();
  }, [fetchDir, refreshGit]);

  useEffect(() => {
    refreshAll();
    let unsubEvent: (() => void) | null = null;
    let alive = true;
    void sdk.worker
      .onEvent(
        (evt) => {
          if (evt?.event === 'run.completed') void refreshGit();
        },
        { projectId },
      )
      .then((fn) => {
        if (alive) unsubEvent = fn;
        else fn?.();
      })
      .catch(() => undefined);
    return () => {
      alive = false;
      unsubEvent?.();
    };
  }, [projectId, refreshAll, refreshGit, sdk]);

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
    requestAnimationFrame(() => {
      confirmCancelRef.current?.focus();
    });
  }, [pendingConfirm]);

  useLayoutEffect(() => {
    if (!contextMenu || !contextMenuRef.current || typeof window === 'undefined') return;
    const el = contextMenuRef.current;
    el.style.maxHeight = `${Math.max(120, window.innerHeight - 16)}px`;
    const rect = el.getBoundingClientRect();
    const maxX = Math.max(8, window.innerWidth - rect.width - 8);
    const maxY = Math.max(8, window.innerHeight - rect.height - 8);
    const clampedX = Math.max(8, Math.min(contextMenu.x, maxX));
    const clampedY = Math.max(8, Math.min(contextMenu.y, maxY));
    el.style.left = `${clampedX}px`;
    el.style.top = `${clampedY}px`;
  }, [contextMenu]);

  useEffect(() => {
    if (!contextMenu) return;
    const rafId = window.requestAnimationFrame(() => {
      const firstItem =
        contextMenuRef.current?.querySelector<HTMLButtonElement>('[role="menuitem"]');
      firstItem?.focus({ preventScroll: true });
    });
    const closeMenu = (restoreFocus: boolean) => {
      setContextMenu(null);
      if (restoreFocus && lastTriggerPathRef.current) {
        focusTreeRow(lastTriggerPathRef.current);
      }
    };
    const onPointerDown = (event: MouseEvent) => {
      if (contextMenuRef.current && !contextMenuRef.current.contains(event.target as Node)) {
        closeMenu(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        closeMenu(true);
        return;
      }
      if (
        event.key === 'ArrowDown' ||
        event.key === 'ArrowUp' ||
        event.key === 'Home' ||
        event.key === 'End'
      ) {
        const items = Array.from(
          contextMenuRef.current?.querySelectorAll<HTMLButtonElement>(
            '[role="menuitem"]:not([disabled])',
          ) ?? [],
        );
        if (items.length === 0) return;
        event.preventDefault();
        event.stopPropagation();
        const activeIdx = items.indexOf(document.activeElement as HTMLButtonElement);
        let nextIdx = 0;
        if (event.key === 'Home') nextIdx = 0;
        else if (event.key === 'End') nextIdx = items.length - 1;
        else if (event.key === 'ArrowDown')
          nextIdx = activeIdx < 0 ? 0 : (activeIdx + 1) % items.length;
        else nextIdx = activeIdx <= 0 ? items.length - 1 : activeIdx - 1;
        items[nextIdx]?.focus({ preventScroll: true });
      }
    };
    const onViewportChange = () => closeMenu(false);
    const onScroll = (event: Event) => {
      const target = event.target;
      // Ignore scrolling inside the context menu itself (e.g. when viewport-clamped near bottom)
      if (target instanceof Node && contextMenuRef.current?.contains(target)) return;
      // Ignore unrelated scrollable panes (e.g. streaming Agent chat sidebar)
      if (target instanceof HTMLElement && contextMenu.targetPath) {
        const rowEl = rowRefs.current.get(contextMenu.targetPath);
        if (rowEl && !target.contains(rowEl)) return;
      }
      closeMenu(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    window.addEventListener('resize', onViewportChange);
    window.addEventListener('scroll', onScroll, true);
    return () => {
      window.cancelAnimationFrame(rafId);
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('resize', onViewportChange);
      window.removeEventListener('scroll', onScroll, true);
    };
  }, [contextMenu, focusTreeRow]);

  const toggleFolder = useCallback(
    (dirPath: string) => {
      setExpanded((prev) => {
        const next = new Set(prev);
        if (next.has(dirPath)) {
          next.delete(dirPath);
        } else {
          next.add(dirPath);
          if (!dirCacheRef.current[dirPath]) {
            void fetchDir(dirPath);
          }
        }
        return next;
      });
    },
    [fetchDir],
  );

  const expandFolder = useCallback(
    async (dirPath: string) => {
      setExpanded((prev) => {
        if (prev.has(dirPath)) return prev;
        const next = new Set(prev);
        next.add(dirPath);
        return next;
      });
      if (!dirCacheRef.current[dirPath]) {
        await fetchDir(dirPath);
      }
    },
    [fetchDir],
  );

  const collapseFolder = useCallback((dirPath: string) => {
    setExpanded((prev) => {
      if (!prev.has(dirPath)) return prev;
      const next = new Set(prev);
      next.delete(dirPath);
      return next;
    });
  }, []);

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
        if (!dirCacheRef.current[dir]) {
          await fetchDir(dir);
        }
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
    [fetchDir, focusTreeRow],
  );

  const handleRevealActiveFile = useCallback(async () => {
    if (!activeFilePath) return;
    await revealPathInTree(activeFilePath);
  }, [activeFilePath, revealPathInTree]);

  useEffect(() => {
    return actions.subscribeRevealInExplorer((targetPath) => {
      void revealPathInTree(targetPath);
    });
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

  const handleCollapseSubfolders = useCallback((dirPath: string) => {
    const clean = normalizeTreePath(dirPath);
    setContextMenu(null);
    setExpanded((prev) => {
      const next = new Set<string>();
      for (const item of prev) {
        if (clean) {
          if (item === clean || item.startsWith(`${clean}/`)) continue;
        } else if (item !== '') {
          continue;
        }
        next.add(item);
      }
      next.add('');
      return next;
    });
  }, []);

  const handleRefreshFolder = useCallback(
    (dirPath: string) => {
      setContextMenu(null);
      void Promise.all([fetchDir(normalizeTreePath(dirPath)), refreshGit()]);
    },
    [fetchDir, refreshGit],
  );

  const handleCollapseAll = useCallback(() => {
    setExpanded(new Set(['']));
    setFocusedPath(null);
  }, []);

  const handleTreeKeyDown = useCallback(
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
      if (action.type === 'focus') {
        focusTreeRow(action.path);
      } else if (action.type === 'expand') {
        void expandFolder(action.path);
      } else if (action.type === 'collapse') {
        collapseFolder(action.path);
      } else if (action.type === 'toggle') {
        toggleFolder(action.path);
      } else if (action.type === 'open') {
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
      handleCopy,
      handleCut,
      handlePaste,
      expandFolder,
      focusedPath,
      focusTreeRow,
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

  const openContextMenu = useCallback(
    (event: ReactMouseEvent, targetPath: string, isDirectory: boolean, isRoot = false) => {
      event.preventDefault();
      event.stopPropagation();
      if (!isRoot && targetPath) {
        setFocusedPath(targetPath);
        lastTriggerPathRef.current = targetPath;
        setSelectedPaths((prev) => {
          if (prev.has(targetPath) && prev.size > 1) return prev;
          selectionAnchorRef.current = targetPath;
          return new Set([targetPath]);
        });
      } else if (isRoot) {
        setSelectedPaths(new Set());
      }
      const menuWidth = 232;
      const menuHeight = isRoot ? 260 : isDirectory ? 460 : 560;
      const x = Math.max(
        8,
        Math.min(
          event.clientX,
          (typeof window !== 'undefined' ? window.innerWidth : 1024) - menuWidth - 8,
        ),
      );
      const y = Math.max(
        8,
        Math.min(
          event.clientY,
          (typeof window !== 'undefined' ? window.innerHeight : 768) - menuHeight - 8,
        ),
      );
      setContextMenu({ x, y, targetPath, isDirectory, isRoot });
    },
    [],
  );

  const handleTabKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    const order: readonly SidebarTab[] = ['files', 'pinned'];
    const idx = order.indexOf(tab);
    let nextTab: SidebarTab | null = null;
    if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
      nextTab = order[(idx + 1) % order.length] ?? 'files';
    } else if (event.key === 'Home') {
      nextTab = 'files';
    } else if (event.key === 'End') {
      nextTab = 'pinned';
    }
    if (nextTab) {
      event.preventDefault();
      setTab(nextTab);
      tabRefs.current[nextTab]?.focus();
    }
  };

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
      <div className="ce-sidebar-sticky">
        <div className="ce-sidebar-bar">
          <div
            className="ce-tabs"
            role="tablist"
            aria-label="Explorer views"
            onKeyDown={handleTabKeyDown}
          >
            <button
              ref={(el) => {
                tabRefs.current.files = el;
              }}
              type="button"
              role="tab"
              aria-selected={tab === 'files'}
              tabIndex={tab === 'files' ? 0 : -1}
              className="ce-btn"
              data-active={tab === 'files'}
              onClick={() => setTab('files')}
            >
              {t('explorer.tabFiles')}
            </button>
            <button
              ref={(el) => {
                tabRefs.current.pinned = el;
              }}
              type="button"
              role="tab"
              aria-selected={tab === 'pinned'}
              tabIndex={tab === 'pinned' ? 0 : -1}
              className="ce-btn"
              data-active={tab === 'pinned'}
              onClick={() => setTab('pinned')}
            >
              {t('explorer.tabPinned')}
              {pinned.length > 0 && <span className="ce-tab-count">{pinned.length}</span>}
            </button>
          </div>
          <div className="ce-sidebar-actions">
            <button
              type="button"
              className="ce-icon-btn"
              title="Search in workspace"
              aria-label="Search in workspace"
              onClick={actions.openSearchSurface}
            >
              <Search size={13} aria-hidden="true" />
            </button>
          </div>
        </div>

        <div className="ce-filter-wrap">
          <Search size={12} className="ce-filter-icon" aria-hidden="true" />
          <input
            type="text"
            className={
              filter
                ? 'ce-input ce-input--with-icon ce-input--clearable'
                : 'ce-input ce-input--with-icon'
            }
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder={t('explorer.filterPlaceholder')}
            aria-label={t('explorer.filterAria')}
            spellCheck={false}
            autoComplete="off"
          />
          {filter && (
            <button
              type="button"
              className="ce-icon-btn ce-icon-btn--sm ce-filter-clear"
              onClick={() => setFilter('')}
              title="Clear filter"
              aria-label="Clear filter"
            >
              <X size={11} aria-hidden="true" />
            </button>
          )}
        </div>

        {tab === 'files' && (
          <div className="ce-section-header">
            <span className="ce-section-title">
              {t('explorer.sectionTitle')}
              {selectedPaths.size > 1 && (
                <button
                  type="button"
                  className="ce-selection-pill"
                  title={t('explorer.clearSelection')}
                  onClick={() => {
                    setSelectedPaths(new Set());
                    selectionAnchorRef.current = null;
                  }}
                >
                  {t('explorer.selectedCount', { count: selectedPaths.size })}
                </button>
              )}
            </span>
            <div className="ce-section-actions">
              <button
                type="button"
                className="ce-icon-btn ce-icon-btn--sm"
                title={t('explorer.newFile')}
                aria-label={t('explorer.newFile')}
                onClick={() => void startInlineCreate('create-file')}
              >
                <FilePlus2 size={13} aria-hidden="true" />
              </button>
              <button
                type="button"
                className="ce-icon-btn ce-icon-btn--sm"
                title={t('explorer.newFolder')}
                aria-label={t('explorer.newFolder')}
                onClick={() => void startInlineCreate('create-dir')}
              >
                <FolderPlus size={13} aria-hidden="true" />
              </button>
              <button
                type="button"
                className="ce-icon-btn ce-icon-btn--sm"
                title={t('explorer.revealActive')}
                aria-label={t('explorer.revealActive')}
                disabled={!activeFilePath}
                onClick={() => void handleRevealActiveFile()}
              >
                <Crosshair size={13} aria-hidden="true" />
              </button>
              <button
                type="button"
                className="ce-icon-btn ce-icon-btn--sm"
                title={t('explorer.collapseAll')}
                aria-label={t('explorer.collapseAll')}
                onClick={handleCollapseAll}
              >
                <ChevronsDownUp size={13} aria-hidden="true" />
              </button>
              <button
                type="button"
                className="ce-icon-btn ce-icon-btn--sm"
                title={t('explorer.refreshTree')}
                aria-label={t('explorer.refreshTree')}
                onClick={refreshAll}
              >
                <RefreshCw size={13} aria-hidden="true" />
              </button>
            </div>
          </div>
        )}
      </div>

      {error && <div className="ce-error">{error}</div>}

      {tab === 'files' && (
        <FileTreeList
          projectId={projectId}
          actions={actions}
          visibleNodes={visibleNodes}
          loadingDirs={loadingDirs}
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
      )}

      {tab === 'files' && (
        <>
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
            onOpenFile={(targetPath) => {
              actions.openFileSurface(targetPath, 1, 1, projectId);
            }}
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
          compareAnchorPath={compareAnchorPath}
          setContextMenu={setContextMenu}
          setCompareAnchorPath={setCompareAnchorPath}
          togglePin={togglePin}
          startInlineCreate={startInlineCreate}
          startInlineRename={startInlineRename}
          requestDelete={requestDelete}
          requestBatchDelete={requestBatchDelete}
          handleCut={handleCut}
          handleCopy={handleCopy}
          handlePaste={handlePaste}
          handleDuplicate={handleDuplicate}
          handleFindInFolder={handleFindInFolder}
          handleRevealInFileManager={handleRevealInFileManager}
          handleOpenInTerminal={handleOpenInTerminal}
          handleAddToChat={handleAddToChat}
          handleBatchAddToChat={handleBatchAddToChat}
          handleAskAiPrompt={handleAskAiPrompt}
          handleRunTestInTerminal={handleRunTestInTerminal}
          handleOpenCompare={handleOpenCompare}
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
          handleOpenCompare={handleOpenCompare}
        />
      )}
    </div>
  );
}
