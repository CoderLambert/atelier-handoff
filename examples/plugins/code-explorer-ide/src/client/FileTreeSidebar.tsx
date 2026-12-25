/**
 * @file 渲染 Code Explorer IDE 侧边栏文件树与置顶列表，支持文件/目录 CRUD、右键菜单、键盘导航与实时诊断/Git 状态角标。
 * @implementation 遵循 DESIGN.md Operate 模式与 WAI-ARIA tree/tablist 规范，通过受控行内编辑与 Portal 弹层实现零原生弹窗 CRUD，并同步多标签与置顶状态。
 * @updated 2026-12-22T20:50:00-08:00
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

type SidebarTab = 'files' | 'pinned';

type InlineEditState =
  | {
      readonly mode: 'create-file' | 'create-dir';
      readonly parentDir: string;
    }
  | {
      readonly mode: 'rename';
      readonly targetPath: string;
      readonly isDirectory: boolean;
      readonly originalName: string;
    };

interface ContextMenuState {
  readonly x: number;
  readonly y: number;
  readonly targetPath: string;
  readonly isDirectory: boolean;
  readonly isRoot?: boolean;
}

type PendingConfirmState =
  | {
      readonly kind: 'delete';
      readonly targetPath: string;
      readonly isDirectory: boolean;
      readonly dirtyPaths: readonly string[];
    }
  | {
      readonly kind: 'delete-batch';
      readonly targets: readonly { readonly path: string; readonly isDirectory: boolean }[];
      readonly dirtyPaths: readonly string[];
    }
  | {
      readonly kind: 'rename-dirty';
      readonly fromPath: string;
      readonly toPath: string;
      readonly isDirectory: boolean;
      readonly dirtyPaths: readonly string[];
    };

interface CompareModalState {
  readonly leftPath: string;
  readonly rightPath: string;
  readonly loading: boolean;
  readonly diff: string;
  readonly additions: number;
  readonly deletions: number;
  readonly identical: boolean;
  readonly error: string;
}

const MAX_DROPPED_FILE_BYTES = 2 * 1024 * 1024;
const TREE_DRAG_MIME = 'application/x-atelier-tree-paths';

export interface FileTreeSidebarProps extends PluginSlotRenderProps {
  readonly sdk: AtelierHostSDK;
  readonly actions: CodeExplorerActions;
}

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

  const resolveCreationTargetDir = useCallback((): string => {
    const anchor = focusedPath || activeFilePath;
    if (!anchor) return '';
    const node = visibleNodeByPath.get(anchor);
    if (node) {
      return node.isDirectory ? node.path : node.parentPath;
    }
    return getParentDir(anchor);
  }, [activeFilePath, focusedPath, visibleNodeByPath]);

  const startInlineCreate = useCallback(
    async (mode: 'create-file' | 'create-dir', explicitParentDir?: string) => {
      const parentDir =
        explicitParentDir !== undefined ? explicitParentDir : resolveCreationTargetDir();
      setTab('files');
      setContextMenu(null);
      setInlineError('');
      setInlineDraft('');
      if (parentDir) {
        await expandFolder(parentDir);
      } else if (!dirCacheRef.current['']) {
        await fetchDir('');
      }
      setInlineEdit({ mode, parentDir });
    },
    [expandFolder, fetchDir, resolveCreationTargetDir],
  );

  const startInlineRename = useCallback((targetPath: string, isDirectory: boolean) => {
    setContextMenu(null);
    setInlineError('');
    const originalName = basename(targetPath);
    setInlineDraft(originalName);
    setInlineEdit({
      mode: 'rename',
      targetPath,
      isDirectory,
      originalName,
    });
  }, []);

  const requestDelete = useCallback(
    (targetPath: string, isDirectory: boolean) => {
      setContextMenu(null);
      setInlineEdit(null);
      lastTriggerPathRef.current = targetPath;
      const dirtyTabs = editorTabs.findDirtyByPrefix(targetPath);
      setConfirmError('');
      setPendingConfirm({
        kind: 'delete',
        targetPath,
        isDirectory,
        dirtyPaths: dirtyTabs.map((t) => t.path),
      });
    },
    [editorTabs],
  );

  const performRename = useCallback(
    async (fromPath: string, toPath: string, isDirectory: boolean, fromConfirmDialog = false) => {
      const gen = refreshGenRef.current;
      setMutating(true);
      try {
        await sdk.worker.call<RenamePathResponse>('fs.rename', { fromPath, toPath }, { projectId });
        if (refreshGenRef.current !== gen) return;
        editorTabs.renamePath(fromPath, toPath);
        actions.renamePinnedPath(projectId, fromPath, toPath);
        const parentDir = getParentDir(fromPath);
        const prefix = `${fromPath}/`;
        setExpanded((prev) => {
          const next = new Set<string>();
          for (const dir of prev) {
            if (dir === fromPath) next.add(toPath);
            else if (dir.startsWith(prefix)) next.add(`${toPath}/${dir.slice(prefix.length)}`);
            else next.add(dir);
          }
          return next;
        });
        setDirCache((prev) => {
          const next: Record<string, readonly DirEntry[]> = {};
          for (const [key, val] of Object.entries(prev)) {
            if (key === fromPath) next[toPath] = val;
            else if (key.startsWith(prefix)) next[`${toPath}/${key.slice(prefix.length)}`] = val;
            else next[key] = val;
          }
          return next;
        });
        await fetchDir(parentDir);
        if (refreshGenRef.current !== gen) return;
        if (isDirectory) {
          void fetchDir(toPath);
        }
        void refreshGit();
        setInlineEdit(null);
        setPendingConfirm(null);
        setConfirmError('');
        focusTreeRow(toPath);
        sdk.ui.toast({
          message: t('explorer.toastRenamed', { name: basename(toPath) }),
          tone: 'info',
          durationMs: 1800,
        });
      } catch (err) {
        if (refreshGenRef.current !== gen) return;
        const message = err instanceof Error ? err.message : String(err);
        if (fromConfirmDialog) setConfirmError(message);
        else setInlineError(message);
        sdk.ui.toast({ message, tone: 'error', durationMs: 3200 });
      } finally {
        if (refreshGenRef.current === gen) {
          setMutating(false);
        }
      }
    },
    [actions, editorTabs, fetchDir, focusTreeRow, projectId, refreshGit, sdk, t],
  );

  const performDelete = useCallback(
    async (targetPath: string, isDirectory: boolean) => {
      const gen = refreshGenRef.current;
      setMutating(true);
      try {
        await sdk.worker.call<DeletePathResponse>(
          'fs.delete',
          {
            path: targetPath,
            recursive: isDirectory,
          },
          { projectId },
        );
        if (refreshGenRef.current !== gen) return;
        editorTabs.closeByPrefix(targetPath);
        actions.removePinnedByPrefix(projectId, targetPath);
        const parentDir = getParentDir(targetPath);
        const prefix = `${targetPath}/`;
        setExpanded((prev) => {
          const next = new Set<string>();
          for (const dir of prev) {
            if (dir !== targetPath && !dir.startsWith(prefix)) next.add(dir);
          }
          return next;
        });
        setDirCache((prev) => {
          const next: Record<string, readonly DirEntry[]> = {};
          for (const [key, val] of Object.entries(prev)) {
            if (key !== targetPath && !key.startsWith(prefix)) next[key] = val;
          }
          return next;
        });
        await fetchDir(parentDir);
        if (refreshGenRef.current !== gen) return;
        void refreshGit();
        setPendingConfirm(null);
        setConfirmError('');
        if (parentDir) focusTreeRow(parentDir);
        else setFocusedPath(null);
        sdk.ui.toast({
          message: t('explorer.toastDeleted', { name: basename(targetPath) }),
          tone: 'info',
          durationMs: 1800,
        });
      } catch (err) {
        if (refreshGenRef.current !== gen) return;
        const message = err instanceof Error ? err.message : String(err);
        setConfirmError(message);
        sdk.ui.toast({ message, tone: 'error', durationMs: 3200 });
      } finally {
        if (refreshGenRef.current === gen) {
          setMutating(false);
        }
      }
    },
    [actions, editorTabs, fetchDir, projectId, refreshGit, sdk, t],
  );

  const submitInlineEdit = useCallback(async () => {
    if (!inlineEdit || mutating) return;
    const validation = validateEntryName(inlineDraft);
    if (!validation.ok) {
      setInlineError(validation.error);
      return;
    }

    if (inlineEdit.mode === 'rename') {
      if (validation.name === inlineEdit.originalName) {
        setInlineEdit(null);
        focusTreeRow(inlineEdit.targetPath);
        return;
      }
      const parentDir = getParentDir(inlineEdit.targetPath);
      const toPath = parentDir ? `${parentDir}/${validation.name}` : validation.name;
      const dirtyTabs = editorTabs.findDirtyByPrefix(inlineEdit.targetPath);
      if (dirtyTabs.length > 0) {
        setInlineEdit(null);
        lastTriggerPathRef.current = inlineEdit.targetPath;
        setConfirmError('');
        setPendingConfirm({
          kind: 'rename-dirty',
          fromPath: inlineEdit.targetPath,
          toPath,
          isDirectory: inlineEdit.isDirectory,
          dirtyPaths: dirtyTabs.map((t) => t.path),
        });
        return;
      }
      await performRename(inlineEdit.targetPath, toPath, inlineEdit.isDirectory);
      return;
    }

    const targetPath = inlineEdit.parentDir
      ? `${inlineEdit.parentDir}/${validation.name}`
      : validation.name;
    const gen = refreshGenRef.current;
    setMutating(true);
    try {
      if (inlineEdit.mode === 'create-file') {
        const res = await sdk.worker.call<CreateFileResponse>(
          'fs.createFile',
          {
            path: targetPath,
            content: '',
          },
          { projectId },
        );
        if (refreshGenRef.current !== gen) return;
        await fetchDir(inlineEdit.parentDir);
        if (refreshGenRef.current !== gen) return;
        void refreshGit();
        setInlineEdit(null);
        focusTreeRow(res.path);
        actions.openFileSurface(res.path, undefined, undefined, projectId);
        sdk.ui.toast({
          message: `Created ${basename(res.path)}`,
          tone: 'info',
          durationMs: 1800,
        });
      } else {
        const res = await sdk.worker.call<CreateDirResponse>(
          'fs.createDir',
          {
            path: targetPath,
          },
          { projectId },
        );
        if (refreshGenRef.current !== gen) return;
        await fetchDir(inlineEdit.parentDir);
        if (refreshGenRef.current !== gen) return;
        await expandFolder(res.path);
        if (refreshGenRef.current !== gen) return;
        void refreshGit();
        setInlineEdit(null);
        focusTreeRow(res.path);
        sdk.ui.toast({
          message: `Created folder ${basename(res.path)}`,
          tone: 'info',
          durationMs: 1800,
        });
      }
    } catch (err) {
      if (refreshGenRef.current !== gen) return;
      const message = err instanceof Error ? err.message : String(err);
      setInlineError(message);
    } finally {
      if (refreshGenRef.current === gen) {
        setMutating(false);
      }
    }
  }, [
    actions,
    editorTabs,
    expandFolder,
    fetchDir,
    focusTreeRow,
    inlineDraft,
    inlineEdit,
    mutating,
    performRename,
    projectId,
    refreshGit,
    sdk,
  ]);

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

  const handleBatchAddToChat = useCallback(
    async (paths: readonly string[]) => {
      setContextMenu(null);
      const minimal = filterMinimalBatchTargets(paths)
        .map((p) => normalizeTreePath(p))
        .filter((p) => p.length > 0);
      if (minimal.length === 0 || !sdk.workbench?.chat?.insertToComposer) return;
      const result = await sdk.workbench.chat.insertToComposer({
        contextPaths: minimal,
        focus: true,
      });
      if (result.ok) {
        sdk.ui.toast({
          message: t('explorer.toastBatchAddedToChat', { count: minimal.length }),
          tone: 'info',
          durationMs: 1800,
        });
      } else {
        sdk.ui.toast({
          message: result.message || 'Unable to add paths to chat.',
          tone: 'error',
          durationMs: 2400,
        });
      }
    },
    [sdk, t],
  );

  const handleAskAiPrompt = useCallback(
    async (paths: readonly string[], kind: 'review-changes' | 'explain-folder') => {
      setContextMenu(null);
      const minimal = filterMinimalBatchTargets(paths)
        .map((p) => normalizeTreePath(p))
        .filter((p) => p.length > 0);
      if (minimal.length === 0 || !sdk.workbench?.chat?.insertToComposer) return;
      const promptText = buildBatchChatPromptInstruction(kind, locale);
      const result = await sdk.workbench.chat.insertToComposer({
        contextPaths: minimal,
        text: promptText,
        mode: 'append',
        focus: true,
      });
      if (result.ok) {
        sdk.ui.toast({
          message: t('explorer.toastAiPromptInserted'),
          tone: 'info',
          durationMs: 1800,
        });
      } else {
        sdk.ui.toast({
          message: result.message || 'Unable to insert prompt into chat.',
          tone: 'error',
          durationMs: 2400,
        });
      }
    },
    [locale, sdk, t],
  );

  const handleRunTestInTerminal = useCallback(
    async (targetPath: string) => {
      setContextMenu(null);
      const command = buildRunTestCommand(targetPath);
      if (!command) return;
      if (!sdk.workbench?.terminal?.isAvailable()) {
        sdk.ui.toast({
          message: t('explorer.toastTerminalUnavailable'),
          tone: 'info',
          durationMs: 2400,
        });
        return;
      }
      const result = await sdk.workbench.terminal.runInTab({
        command,
        title: `Test: ${basename(targetPath)}`,
        reuseByTitle: true,
        focus: true,
      });
      if (result.ok) {
        sdk.ui.toast({
          message: t('explorer.toastTestStarted', { name: basename(targetPath) }),
          tone: 'info',
          durationMs: 1800,
        });
      } else {
        sdk.ui.toast({
          message: result.message || t('explorer.toastTerminalUnavailable'),
          tone: 'error',
          durationMs: 2800,
        });
      }
    },
    [sdk, t],
  );

  const handleOpenCompare = useCallback(
    async (leftPath: string, rightPath: string) => {
      setContextMenu(null);
      const seq = ++compareReqSeqRef.current;
      setCompareModal({
        leftPath,
        rightPath,
        loading: true,
        diff: '',
        additions: 0,
        deletions: 0,
        identical: false,
        error: '',
      });
      try {
        const [leftRes, rightRes] = await Promise.all([
          sdk.worker.call<ReadFileResponse>('fs.readFile', { path: leftPath }, { projectId }),
          sdk.worker.call<ReadFileResponse>('fs.readFile', { path: rightPath }, { projectId }),
        ]);
        if (compareReqSeqRef.current !== seq) return;
        const leftContent = typeof leftRes?.content === 'string' ? leftRes.content : '';
        const rightContent = typeof rightRes?.content === 'string' ? rightRes.content : '';
        const computed = buildUnifiedFileDiff(leftPath, leftContent, rightPath, rightContent);
        setCompareModal({
          leftPath,
          rightPath,
          loading: false,
          diff: computed.diff,
          additions: computed.additions,
          deletions: computed.deletions,
          identical: computed.identical,
          error: '',
        });
      } catch (err) {
        if (compareReqSeqRef.current !== seq) return;
        const message = err instanceof Error ? err.message : String(err);
        setCompareModal({
          leftPath,
          rightPath,
          loading: false,
          diff: '',
          additions: 0,
          deletions: 0,
          identical: false,
          error: message,
        });
      }
    },
    [projectId, sdk],
  );

  const isCompareModalOpen = Boolean(compareModal);
  useEffect(() => {
    if (!isCompareModalOpen) return;
    const rafId = window.requestAnimationFrame(() => {
      compareCloseBtnRef.current?.focus();
    });
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        setCompareModal(null);
        if (lastTriggerPathRef.current) focusTreeRow(lastTriggerPathRef.current);
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => {
      window.cancelAnimationFrame(rafId);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [isCompareModalOpen, focusTreeRow]);

  const requestBatchDelete = useCallback(
    (rawPaths: readonly string[]) => {
      setContextMenu(null);
      const minimal = filterMinimalBatchTargets(rawPaths);
      if (minimal.length === 0) return;
      const targets = minimal.map((targetPath) => {
        const parent = getParentDir(targetPath);
        const name = basename(targetPath);
        const entry = (dirCacheRef.current[parent] ?? []).find((e) => e.name === name);
        const isDir = Boolean(entry && (entry.isDirectory || entry.kind === 'directory'));
        return { path: targetPath, isDirectory: isDir };
      });
      const dirtySet = new Set<string>();
      for (const item of targets) {
        for (const tab of editorTabs.findDirtyByPrefix(item.path)) {
          dirtySet.add(tab.path);
        }
      }
      setConfirmError('');
      setPendingConfirm({
        kind: 'delete-batch',
        targets,
        dirtyPaths: [...dirtySet],
      });
    },
    [editorTabs],
  );

  const performBatchDelete = useCallback(
    async (targets: readonly { readonly path: string; readonly isDirectory: boolean }[]) => {
      if (targets.length === 0) return;
      const gen = refreshGenRef.current;
      setMutating(true);
      setConfirmError('');
      const parentsToRefresh = new Set<string>();
      let deletedCount = 0;
      try {
        for (const target of targets) {
          await sdk.worker.call<DeletePathResponse>(
            'fs.delete',
            { path: target.path, recursive: target.isDirectory },
            { projectId },
          );
          if (refreshGenRef.current !== gen) return;
          deletedCount += 1;
          parentsToRefresh.add(getParentDir(target.path));
          editorTabs.closeByPrefix(target.path);
          actions.removePinnedByPrefix(projectId, target.path);
        }
        setSelectedPaths(new Set());
        selectionAnchorRef.current = null;
        setPendingConfirm(null);
        setConfirmError('');
        sdk.ui.toast({
          message: t('explorer.toastBatchDeleted', { count: deletedCount }),
          tone: 'info',
          durationMs: 2000,
        });
      } catch (err) {
        if (refreshGenRef.current !== gen) return;
        const message = err instanceof Error ? err.message : String(err);
        setConfirmError(message);
        sdk.ui.toast({ message, tone: 'error', durationMs: 3200 });
      } finally {
        if (refreshGenRef.current === gen) {
          if (deletedCount > 0) {
            for (const parent of parentsToRefresh) {
              await fetchDir(parent);
              if (refreshGenRef.current !== gen) break;
            }
            if (refreshGenRef.current === gen) {
              void refreshGit();
            }
          }
          if (refreshGenRef.current === gen) {
            setMutating(false);
          }
        }
      }
    },
    [actions, editorTabs, fetchDir, projectId, refreshGit, sdk, t],
  );

  const handleDropOnDir = useCallback(
    async (event: ReactDragEvent, targetDir: string) => {
      event.preventDefault();
      event.stopPropagation();
      setDropTargetDir(null);
      if (mutating) return;

      const cleanDest = normalizeTreePath(targetDir);

      // 1. Internal tree drag-and-drop move
      let internalSources = dragPathsRef.current;
      if (internalSources.length === 0) {
        const rawJson = event.dataTransfer.getData(TREE_DRAG_MIME);
        if (rawJson) {
          try {
            const parsed: unknown = JSON.parse(rawJson);
            if (Array.isArray(parsed)) {
              internalSources = parsed.filter((x): x is string => typeof x === 'string');
            }
          } catch {
            // ignore malformed drag payload
          }
        }
      }
      dragPathsRef.current = [];

      if (internalSources.length > 0) {
        if (!canDropTreeNodes(internalSources, cleanDest)) return;
        const minimal = filterMinimalBatchTargets(internalSources).filter(
          (src) => getParentDir(src) !== cleanDest,
        );
        if (minimal.length === 0) return;

        const gen = refreshGenRef.current;
        setMutating(true);
        const dirsToRefresh = new Set<string>([cleanDest]);
        let movedCount = 0;
        try {
          for (const src of minimal) {
            const toPath = cleanDest ? `${cleanDest}/${basename(src)}` : basename(src);
            await sdk.worker.call<RenamePathResponse>(
              'fs.rename',
              { fromPath: src, toPath },
              { projectId },
            );
            if (refreshGenRef.current !== gen) return;
            movedCount += 1;
            dirsToRefresh.add(getParentDir(src));
            editorTabs.renamePath(src, toPath);
            actions.renamePinnedPath(projectId, src, toPath);
          }
          setSelectedPaths(new Set());
          selectionAnchorRef.current = null;
          sdk.ui.toast({
            message: t('explorer.toastBatchMoved', {
              count: movedCount,
              dest: cleanDest || '/',
            }),
            tone: 'info',
            durationMs: 2000,
          });
        } catch (err) {
          if (refreshGenRef.current !== gen) return;
          sdk.ui.toast({
            message: err instanceof Error ? err.message : String(err),
            tone: 'error',
            durationMs: 3200,
          });
        } finally {
          if (refreshGenRef.current === gen) {
            if (movedCount > 0) {
              if (cleanDest) {
                setExpanded((prev) => {
                  const next = new Set(prev);
                  next.add(cleanDest);
                  return next;
                });
              }
              for (const dir of dirsToRefresh) {
                await fetchDir(dir);
                if (refreshGenRef.current !== gen) break;
              }
              if (refreshGenRef.current === gen) {
                void refreshGit();
              }
            }
            if (refreshGenRef.current === gen) {
              setMutating(false);
            }
          }
        }
        return;
      }

      // 2. External OS files dropped into workspace folder
      const droppedFiles = Array.from(event.dataTransfer.files ?? []);
      if (droppedFiles.length === 0) return;

      const gen = refreshGenRef.current;
      setMutating(true);
      let uploaded = 0;
      let skipped = 0;
      const decoder = new TextDecoder('utf-8', { fatal: true });
      try {
        for (const file of droppedFiles) {
          if (!file.name || file.size > MAX_DROPPED_FILE_BYTES) {
            skipped += 1;
            continue;
          }
          const validation = validateEntryName(file.name);
          if (!validation.ok) {
            skipped += 1;
            continue;
          }
          let content: string;
          try {
            const buf = await file.arrayBuffer();
            content = decoder.decode(buf);
          } catch {
            skipped += 1;
            continue;
          }
          if (content.includes('\u0000')) {
            skipped += 1;
            continue;
          }
          const destPath = cleanDest ? `${cleanDest}/${validation.name}` : validation.name;
          try {
            await sdk.worker.call<CreateFileResponse>(
              'fs.createFile',
              { path: destPath, content },
              { projectId },
            );
            if (refreshGenRef.current !== gen) return;
            uploaded += 1;
          } catch {
            skipped += 1;
          }
        }
      } finally {
        if (refreshGenRef.current === gen) {
          if (uploaded > 0) {
            if (cleanDest) {
              setExpanded((prev) => {
                const next = new Set(prev);
                next.add(cleanDest);
                return next;
              });
            }
            await fetchDir(cleanDest);
            if (refreshGenRef.current === gen) {
              void refreshGit();
              sdk.ui.toast({
                message: t('explorer.toastUploadedFiles', {
                  count: uploaded,
                  dest: cleanDest || '/',
                }),
                tone: 'info',
                durationMs: 2200,
              });
            }
          }
          if (skipped > 0 && refreshGenRef.current === gen) {
            sdk.ui.toast({
              message: t('explorer.toastUploadSkipped', { count: skipped }),
              tone: 'warning',
              durationMs: 2800,
            });
          }
          setMutating(false);
        }
      }
    },
    [actions, editorTabs, fetchDir, mutating, projectId, refreshGit, sdk, t],
  );

  const handleFindInFolder = useCallback(
    (dirPath: string) => {
      workspaceSearch.setIncludePattern(buildFolderIncludeGlob(dirPath));
      actions.openSearchSurface();
      setContextMenu(null);
    },
    [actions, workspaceSearch],
  );

  const handleRevealInFileManager = useCallback(
    async (targetPath: string) => {
      setContextMenu(null);
      try {
        await sdk.worker.call('fs.reveal', { path: targetPath }, { projectId });
      } catch (err) {
        const message = err instanceof Error ? err.message : t('explorer.toastRevealFailed');
        sdk.ui.toast({
          message: message || t('explorer.toastRevealFailed'),
          tone: 'error',
          durationMs: 2800,
        });
      }
    },
    [projectId, sdk, t],
  );

  const handleOpenInTerminal = useCallback(
    async (targetPath: string, isDirectory: boolean) => {
      setContextMenu(null);
      if (!sdk.workbench?.terminal?.isAvailable()) {
        sdk.ui.toast({
          message: t('explorer.toastTerminalUnavailable'),
          tone: 'info',
          durationMs: 2400,
        });
        return;
      }
      const cwdRelative = resolvePasteDestinationDir(targetPath, isDirectory);
      const result = await sdk.workbench.terminal.runInTab({
        command: 'pwd',
        cwdRelative: cwdRelative || undefined,
        title: cwdRelative ? basename(cwdRelative) : 'Terminal',
        focus: true,
      });
      if (!result.ok) {
        sdk.ui.toast({
          message: result.message || t('explorer.toastTerminalUnavailable'),
          tone: 'error',
          durationMs: 2800,
        });
      }
    },
    [sdk, t],
  );

  const handleAddToChat = useCallback(
    async (targetPath: string, _isDirectory: boolean) => {
      setContextMenu(null);
      const cleanPath = normalizeTreePath(targetPath);
      if (!cleanPath || !sdk.workbench?.chat?.insertToComposer) return;
      const result = await sdk.workbench.chat.insertToComposer({
        contextPaths: [cleanPath],
        focus: true,
      });
      if (result.ok) {
        sdk.ui.toast({
          message: t('explorer.toastAddedToChat', { name: basename(targetPath) }),
          tone: 'info',
          durationMs: 1600,
        });
      } else {
        sdk.ui.toast({
          message: result.message || 'Unable to add path to chat.',
          tone: 'error',
          durationMs: 2400,
        });
      }
    },
    [sdk, t],
  );

  const handleCut = useCallback(
    (targetPath: string, isDirectory: boolean) => {
      const clean = normalizeTreePath(targetPath);
      if (!clean) return;
      setClipboard({ path: clean, mode: 'cut', isDirectory });
      setContextMenu(null);
      sdk.ui.toast({
        message: t('explorer.toastCut', { name: basename(clean) }),
        tone: 'info',
        durationMs: 1800,
      });
    },
    [sdk, t],
  );

  const handleCopy = useCallback(
    (targetPath: string, isDirectory: boolean) => {
      const clean = normalizeTreePath(targetPath);
      if (!clean) return;
      setClipboard({ path: clean, mode: 'copy', isDirectory });
      setContextMenu(null);
      sdk.ui.toast({
        message: t('explorer.toastCopied', { name: basename(clean) }),
        tone: 'info',
        durationMs: 1400,
      });
    },
    [sdk, t],
  );

  const resolveUniqueDestPath = useCallback(
    async (destDir: string, sourceName: string, isDirectory: boolean, allowOriginal: boolean) => {
      const listing = await sdk.worker.call<ListDirResponse>(
        'fs.listDir',
        { dir: destDir },
        { projectId },
      );
      const existingNames = new Set(
        (Array.isArray(listing?.entries) ? listing.entries : []).map((entry) => entry.name),
      );
      const finalName =
        allowOriginal && !existingNames.has(sourceName)
          ? sourceName
          : buildDuplicateName(sourceName, existingNames, isDirectory);
      return destDir ? `${destDir}/${finalName}` : finalName;
    },
    [projectId, sdk],
  );

  const handlePaste = useCallback(
    async (targetPath: string, isDirectory: boolean) => {
      setContextMenu(null);
      const destDir = resolvePasteDestinationDir(targetPath, isDirectory);
      if (!clipboard || !canPasteIntoTarget(clipboard, destDir) || mutating) return;
      setMutating(true);
      try {
        const sourceName = basename(clipboard.path);
        const destPath = await resolveUniqueDestPath(
          destDir,
          sourceName,
          clipboard.isDirectory,
          true,
        );
        if (clipboard.mode === 'cut') {
          await sdk.worker.call<RenamePathResponse>(
            'fs.rename',
            { fromPath: clipboard.path, toPath: destPath },
            { projectId },
          );
          editorTabs.renamePath(clipboard.path, destPath);
          actions.renamePinnedPath(projectId, clipboard.path, destPath);
          const sourceParent = getParentDir(clipboard.path);
          setClipboard(null);
          await Promise.all([fetchDir(sourceParent), fetchDir(destDir), refreshGit()]);
          sdk.ui.toast({
            message: t('explorer.toastMoved', { path: destPath }),
            tone: 'success',
            durationMs: 2000,
          });
        } else {
          await sdk.worker.call<CopyPathResponse>(
            'fs.copy',
            { fromPath: clipboard.path, toPath: destPath },
            { projectId },
          );
          await Promise.all([fetchDir(destDir), refreshGit()]);
          sdk.ui.toast({
            message: t('explorer.toastPasted', { name: basename(destPath) }),
            tone: 'success',
            durationMs: 2000,
          });
        }
        if (destDir) {
          setExpanded((prev) => {
            const next = new Set(prev);
            next.add(destDir);
            return next;
          });
        }
        focusTreeRow(destPath);
      } catch (err) {
        sdk.ui.toast({
          message: err instanceof Error ? err.message : 'Paste failed.',
          tone: 'error',
          durationMs: 2800,
        });
      } finally {
        setMutating(false);
      }
    },
    [
      actions,
      clipboard,
      editorTabs,
      focusTreeRow,
      fetchDir,
      refreshGit,
      mutating,
      projectId,
      resolveUniqueDestPath,
      sdk,
      t,
    ],
  );

  const handleDuplicate = useCallback(
    async (targetPath: string, isDirectory: boolean) => {
      setContextMenu(null);
      const clean = normalizeTreePath(targetPath);
      if (!clean || mutating) return;
      setMutating(true);
      try {
        const parentDir = getParentDir(clean);
        const destPath = await resolveUniqueDestPath(
          parentDir,
          basename(clean),
          isDirectory,
          false,
        );
        await sdk.worker.call<CopyPathResponse>(
          'fs.copy',
          { fromPath: clean, toPath: destPath },
          { projectId },
        );
        await Promise.all([fetchDir(parentDir), refreshGit()]);
        sdk.ui.toast({
          message: t('explorer.toastDuplicated', { name: basename(destPath) }),
          tone: 'success',
          durationMs: 2000,
        });
        focusTreeRow(destPath);
        if (!isDirectory) {
          actions.openFileSurface(destPath, undefined, undefined, projectId);
        }
      } catch (err) {
        sdk.ui.toast({
          message: err instanceof Error ? err.message : 'Duplicate failed.',
          tone: 'error',
          durationMs: 2800,
        });
      } finally {
        setMutating(false);
      }
    },
    [
      actions,
      focusTreeRow,
      fetchDir,
      refreshGit,
      mutating,
      projectId,
      resolveUniqueDestPath,
      sdk,
      t,
    ],
  );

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
              const isRenaming =
                inlineEdit?.mode === 'rename' && inlineEdit.targetPath === node.path;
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
                          <span
                            className="ce-dot ce-dot--warning"
                            title="Contains modified files"
                          />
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
                  onDrop={(e) =>
                    void handleDropOnDir(e, resolveDropDestinationDir(node.path, false))
                  }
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
        <div className="ce-list">
          {aiTouchedFiles.length > 0 && (
            <div className="ce-ai-group">
              <div className="ce-section-header ce-section-header--compact">
                <span className="ce-section-title">{t('explorer.aiModifiedHeader')}</span>
                <button
                  type="button"
                  className="ce-icon-btn ce-icon-btn--sm"
                  title={t('explorer.clearAiTouched')}
                  aria-label={t('explorer.clearAiTouched')}
                  onClick={() => void actions.clearAiTouchedFiles(projectId)}
                >
                  <X size={11} aria-hidden="true" />
                </button>
              </div>
              {aiTouchedFiles.map((entry) => {
                const base = basename(entry.path);
                const dir = getParentDir(entry.path);
                return (
                  <div
                    key={entry.path}
                    className="ce-tree-row"
                    data-active={activeFilePath === entry.path || undefined}
                  >
                    <button
                      type="button"
                      className="ce-tree-row-main"
                      style={{ paddingLeft: '10px' }}
                      onClick={() =>
                        actions.openFileSurface(entry.path, undefined, undefined, projectId)
                      }
                      title={entry.path}
                    >
                      <FileCode2
                        size={14}
                        className={`ce-file-icon ${fileAccentClass(base)}`}
                        aria-hidden="true"
                      />
                      <span className="ce-row-label">{base}</span>
                      {dir && <span className="ce-pinned-dir">{dir}</span>}
                      <span className="ce-ai-badge">{t('explorer.aiBadge')}</span>
                    </button>
                  </div>
                );
              })}
            </div>
          )}
          {filteredPinned.length === 0 ? (
            <div className="ce-empty">
              <span>{needle ? t('explorer.noPinnedFilter') : t('explorer.noPinned')}</span>
              {needle && (
                <button
                  type="button"
                  className="ce-btn ce-empty-reset"
                  onClick={() => setFilter('')}
                >
                  {t('explorer.clearFilter')}
                </button>
              )}
            </div>
          ) : (
            filteredPinned.map((filePath) => {
              const base = basename(filePath);
              const dir = getParentDir(filePath);
              return (
                <div
                  key={filePath}
                  className="ce-tree-row"
                  data-active={activeFilePath === filePath || undefined}
                >
                  <button
                    type="button"
                    className="ce-tree-row-main"
                    style={{ paddingLeft: '10px' }}
                    onClick={() =>
                      actions.openFileSurface(filePath, undefined, undefined, projectId)
                    }
                    title={filePath}
                  >
                    <FileCode2
                      size={14}
                      className={`ce-file-icon ${fileAccentClass(base)}`}
                      aria-hidden="true"
                    />
                    <span className="ce-row-label">{base}</span>
                    {dir && <span className="ce-pinned-dir">{dir}</span>}
                  </button>
                  <span className="ce-row-actions">
                    <button
                      type="button"
                      className="ce-icon-btn ce-icon-btn--sm"
                      title="Unpin"
                      aria-label={`Unpin ${base}`}
                      onClick={() => togglePin(filePath)}
                    >
                      <X size={11} aria-hidden="true" />
                    </button>
                  </span>
                </div>
              );
            })
          )}
        </div>
      )}

      {contextMenu &&
        portalRoot &&
        (() => {
          const pasteDestDir = resolvePasteDestinationDir(
            contextMenu.targetPath,
            contextMenu.isDirectory,
          );
          const pasteAllowed = canPasteIntoTarget(clipboard, pasteDestDir);
          const terminalAvailable = Boolean(sdk.workbench?.terminal?.isAvailable());
          const hasGitChange =
            !contextMenu.isRoot && !contextMenu.isDirectory && gitMap.has(contextMenu.targetPath);
          const isTestFile =
            !contextMenu.isRoot &&
            !contextMenu.isDirectory &&
            isTestFilePath(contextMenu.targetPath);
          const isBatchSelection =
            !contextMenu.isRoot &&
            selectedPaths.size > 1 &&
            selectedPaths.has(contextMenu.targetPath);
          const batchList = isBatchSelection ? filterMinimalBatchTargets([...selectedPaths]) : [];
          const batchSelectedFiles =
            batchList.length === 2
              ? batchList.filter((itemPath) => {
                  const parent = getParentDir(itemPath);
                  const entry = (dirCacheRef.current[parent] ?? []).find(
                    (e) => e.name === basename(itemPath),
                  );
                  return !(entry && (entry.isDirectory || entry.kind === 'directory'));
                })
              : [];
          const modKey =
            typeof navigator !== 'undefined' && /Mac/i.test(navigator.platform) ? '⌘' : 'Ctrl+';

          return createPortal(
            <div data-plugin-id={PLUGIN_ID} className="ce-portal-layer">
              <div
                ref={contextMenuRef}
                className="ce-context-menu"
                role="menu"
                aria-label={t('explorer.menuAria')}
                style={{ left: `${contextMenu.x}px`, top: `${contextMenu.y}px` }}
              >
                {isBatchSelection ? (
                  <>
                    <button
                      type="button"
                      role="menuitem"
                      className="ce-context-item"
                      onClick={() => void handleBatchAddToChat(batchList)}
                    >
                      <MessageSquarePlus size={13} aria-hidden="true" />
                      <span>
                        {t('explorer.menuAddSelectedToChat', { count: batchList.length })}
                      </span>
                    </button>
                    {batchSelectedFiles.length === 2 && (
                      <button
                        type="button"
                        role="menuitem"
                        className="ce-context-item"
                        onClick={() =>
                          void handleOpenCompare(
                            batchSelectedFiles[0] ?? '',
                            batchSelectedFiles[1] ?? '',
                          )
                        }
                      >
                        <ArrowLeftRight size={13} aria-hidden="true" />
                        <span>{t('explorer.menuCompareSelected')}</span>
                      </button>
                    )}
                    <div className="ce-context-sep" role="separator" />
                    <button
                      type="button"
                      role="menuitem"
                      className="ce-context-item ce-context-item--danger"
                      onClick={() => requestBatchDelete(batchList)}
                    >
                      <Trash2 size={13} aria-hidden="true" />
                      <span>{t('explorer.menuDeleteSelected', { count: batchList.length })}</span>
                    </button>
                  </>
                ) : contextMenu.isDirectory ? (
                  <>
                    <button
                      type="button"
                      role="menuitem"
                      className="ce-context-item"
                      onClick={() => void startInlineCreate('create-file', contextMenu.targetPath)}
                    >
                      <FilePlus2 size={13} aria-hidden="true" />
                      <span>{t('explorer.menuNewFile')}</span>
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      className="ce-context-item"
                      onClick={() => void startInlineCreate('create-dir', contextMenu.targetPath)}
                    >
                      <FolderPlus size={13} aria-hidden="true" />
                      <span>{t('explorer.menuNewFolder')}</span>
                    </button>
                    <div className="ce-context-sep" role="separator" />
                    <button
                      type="button"
                      role="menuitem"
                      className="ce-context-item"
                      onClick={() => handleFindInFolder(contextMenu.targetPath)}
                    >
                      <FolderSearch size={13} aria-hidden="true" />
                      <span>
                        {contextMenu.isRoot
                          ? t('explorer.menuFindInWorkspace')
                          : t('explorer.menuFindInFolder')}
                      </span>
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      className="ce-context-item"
                      onClick={() => void handleRevealInFileManager(contextMenu.targetPath)}
                    >
                      <FolderOpen size={13} aria-hidden="true" />
                      <span>{t('explorer.menuRevealInFileManager')}</span>
                    </button>
                    {terminalAvailable && (
                      <button
                        type="button"
                        role="menuitem"
                        className="ce-context-item"
                        onClick={() => void handleOpenInTerminal(contextMenu.targetPath, true)}
                      >
                        <Terminal size={13} aria-hidden="true" />
                        <span>{t('explorer.menuOpenInTerminal')}</span>
                      </button>
                    )}
                    {!contextMenu.isRoot && (
                      <>
                        <button
                          type="button"
                          role="menuitem"
                          className="ce-context-item"
                          onClick={() => void handleAddToChat(contextMenu.targetPath, true)}
                        >
                          <MessageSquarePlus size={13} aria-hidden="true" />
                          <span>{t('explorer.menuAddToChat')}</span>
                        </button>
                        <button
                          type="button"
                          role="menuitem"
                          className="ce-context-item"
                          onClick={() =>
                            void handleAskAiPrompt([contextMenu.targetPath], 'explain-folder')
                          }
                        >
                          <Sparkles size={13} aria-hidden="true" />
                          <span>{t('explorer.menuAskAiExplainFolder')}</span>
                        </button>
                      </>
                    )}
                  </>
                ) : (
                  <>
                    <button
                      type="button"
                      role="menuitem"
                      className="ce-context-item"
                      onClick={() => {
                        actions.openFileSurface(
                          contextMenu.targetPath,
                          undefined,
                          undefined,
                          projectId,
                        );
                        setContextMenu(null);
                      }}
                    >
                      <FileCode2 size={13} aria-hidden="true" />
                      <span>{t('explorer.menuOpen')}</span>
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      className="ce-context-item"
                      onClick={() => {
                        togglePin(contextMenu.targetPath);
                        setContextMenu(null);
                      }}
                    >
                      <Pin size={13} aria-hidden="true" />
                      <span>
                        {pinned.includes(contextMenu.targetPath)
                          ? t('explorer.menuUnpinFile')
                          : t('explorer.menuPinFile')}
                      </span>
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      className="ce-context-item"
                      onClick={() => void handleRevealInFileManager(contextMenu.targetPath)}
                    >
                      <FolderOpen size={13} aria-hidden="true" />
                      <span>{t('explorer.menuRevealInFileManager')}</span>
                    </button>
                    {terminalAvailable && (
                      <button
                        type="button"
                        role="menuitem"
                        className="ce-context-item"
                        onClick={() => void handleOpenInTerminal(contextMenu.targetPath, false)}
                      >
                        <Terminal size={13} aria-hidden="true" />
                        <span>{t('explorer.menuOpenInTerminal')}</span>
                      </button>
                    )}
                    <div className="ce-context-sep" role="separator" />
                    {isTestFile && terminalAvailable && (
                      <button
                        type="button"
                        role="menuitem"
                        className="ce-context-item"
                        onClick={() => void handleRunTestInTerminal(contextMenu.targetPath)}
                      >
                        <Play size={13} aria-hidden="true" />
                        <span>{t('explorer.menuRunTestInTerminal')}</span>
                      </button>
                    )}
                    {hasGitChange && (
                      <>
                        <button
                          type="button"
                          role="menuitem"
                          className="ce-context-item"
                          onClick={() => {
                            actions.openDiffSurface(contextMenu.targetPath);
                            setContextMenu(null);
                          }}
                        >
                          <FileDiff size={13} aria-hidden="true" />
                          <span>{t('explorer.menuOpenChanges')}</span>
                        </button>
                        <button
                          type="button"
                          role="menuitem"
                          className="ce-context-item"
                          onClick={() =>
                            void handleAskAiPrompt([contextMenu.targetPath], 'review-changes')
                          }
                        >
                          <Sparkles size={13} aria-hidden="true" />
                          <span>{t('explorer.menuAskAiReviewChanges')}</span>
                        </button>
                      </>
                    )}
                    <button
                      type="button"
                      role="menuitem"
                      className="ce-context-item"
                      onClick={() => void handleAddToChat(contextMenu.targetPath, false)}
                    >
                      <MessageSquarePlus size={13} aria-hidden="true" />
                      <span>{t('explorer.menuAddToChat')}</span>
                    </button>
                    <div className="ce-context-sep" role="separator" />
                    <button
                      type="button"
                      role="menuitem"
                      className="ce-context-item"
                      onClick={() => {
                        setCompareAnchorPath(contextMenu.targetPath);
                        setContextMenu(null);
                        sdk.ui.toast({
                          message: t('explorer.toastSelectedForCompare', {
                            name: basename(contextMenu.targetPath),
                          }),
                          tone: 'info',
                          durationMs: 2000,
                        });
                      }}
                    >
                      <ArrowLeftRight size={13} aria-hidden="true" />
                      <span>{t('explorer.menuSelectForCompare')}</span>
                    </button>
                    {compareAnchorPath && compareAnchorPath !== contextMenu.targetPath && (
                      <button
                        type="button"
                        role="menuitem"
                        className="ce-context-item"
                        onClick={() =>
                          void handleOpenCompare(compareAnchorPath, contextMenu.targetPath)
                        }
                      >
                        <FileDiff size={13} aria-hidden="true" />
                        <span>
                          {t('explorer.menuCompareWithSelected', {
                            name: basename(compareAnchorPath),
                          })}
                        </span>
                      </button>
                    )}
                  </>
                )}

                {isBatchSelection ? null : contextMenu.isRoot ? (
                  <>
                    <div className="ce-context-sep" role="separator" />
                    <button
                      type="button"
                      role="menuitem"
                      className="ce-context-item"
                      disabled={!pasteAllowed || mutating}
                      onClick={() => void handlePaste('', true)}
                    >
                      <ClipboardPaste size={13} aria-hidden="true" />
                      <span>{t('explorer.menuPaste')}</span>
                      <span className="ce-context-kbd">{`${modKey}V`}</span>
                    </button>
                    <div className="ce-context-sep" role="separator" />
                    <button
                      type="button"
                      role="menuitem"
                      className="ce-context-item"
                      onClick={() => handleCollapseSubfolders('')}
                    >
                      <ChevronsDownUp size={13} aria-hidden="true" />
                      <span>{t('explorer.menuCollapseSubfolders')}</span>
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      className="ce-context-item"
                      onClick={() => handleRefreshFolder('')}
                    >
                      <RefreshCw size={13} aria-hidden="true" />
                      <span>{t('explorer.menuRefreshFolder')}</span>
                    </button>
                  </>
                ) : (
                  <>
                    <div className="ce-context-sep" role="separator" />
                    <button
                      type="button"
                      role="menuitem"
                      className="ce-context-item"
                      onClick={() => handleCut(contextMenu.targetPath, contextMenu.isDirectory)}
                    >
                      <Scissors size={13} aria-hidden="true" />
                      <span>{t('explorer.menuCut')}</span>
                      <span className="ce-context-kbd">{`${modKey}X`}</span>
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      className="ce-context-item"
                      onClick={() => handleCopy(contextMenu.targetPath, contextMenu.isDirectory)}
                    >
                      <Copy size={13} aria-hidden="true" />
                      <span>{t('explorer.menuCopy')}</span>
                      <span className="ce-context-kbd">{`${modKey}C`}</span>
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      className="ce-context-item"
                      disabled={!pasteAllowed || mutating}
                      onClick={() =>
                        void handlePaste(contextMenu.targetPath, contextMenu.isDirectory)
                      }
                    >
                      <ClipboardPaste size={13} aria-hidden="true" />
                      <span>{t('explorer.menuPaste')}</span>
                      <span className="ce-context-kbd">{`${modKey}V`}</span>
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      className="ce-context-item"
                      disabled={mutating}
                      onClick={() =>
                        void handleDuplicate(contextMenu.targetPath, contextMenu.isDirectory)
                      }
                    >
                      <CopyPlus size={13} aria-hidden="true" />
                      <span>{t('explorer.menuDuplicate')}</span>
                    </button>
                    <div className="ce-context-sep" role="separator" />
                    <button
                      type="button"
                      role="menuitem"
                      className="ce-context-item"
                      onClick={() => {
                        void copyText(contextMenu.targetPath)
                          .then(() =>
                            sdk.ui.toast({
                              message: t('explorer.menuCopiedRelativePath'),
                              tone: 'info',
                              durationMs: 1400,
                            }),
                          )
                          .catch(() => undefined);
                        setContextMenu(null);
                      }}
                    >
                      <Copy size={13} aria-hidden="true" />
                      <span>{t('explorer.menuCopyRelativePath')}</span>
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      className="ce-context-item"
                      onClick={() => {
                        void copyText(basename(contextMenu.targetPath))
                          .then(() =>
                            sdk.ui.toast({
                              message: t('explorer.menuCopiedName'),
                              tone: 'info',
                              durationMs: 1400,
                            }),
                          )
                          .catch(() => undefined);
                        setContextMenu(null);
                      }}
                    >
                      <FileType size={13} aria-hidden="true" />
                      <span>{t('explorer.menuCopyName')}</span>
                    </button>
                    {contextMenu.isDirectory && (
                      <>
                        <div className="ce-context-sep" role="separator" />
                        <button
                          type="button"
                          role="menuitem"
                          className="ce-context-item"
                          onClick={() => handleCollapseSubfolders(contextMenu.targetPath)}
                        >
                          <ChevronsDownUp size={13} aria-hidden="true" />
                          <span>{t('explorer.menuCollapseSubfolders')}</span>
                        </button>
                        <button
                          type="button"
                          role="menuitem"
                          className="ce-context-item"
                          onClick={() => handleRefreshFolder(contextMenu.targetPath)}
                        >
                          <RefreshCw size={13} aria-hidden="true" />
                          <span>{t('explorer.menuRefreshFolder')}</span>
                        </button>
                      </>
                    )}
                    <div className="ce-context-sep" role="separator" />
                    <button
                      type="button"
                      role="menuitem"
                      className="ce-context-item"
                      onClick={() =>
                        startInlineRename(contextMenu.targetPath, contextMenu.isDirectory)
                      }
                    >
                      <Pencil size={13} aria-hidden="true" />
                      <span>{t('explorer.menuRename')}</span>
                      <span className="ce-context-kbd">F2</span>
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      className="ce-context-item ce-context-item--danger"
                      onClick={() => requestDelete(contextMenu.targetPath, contextMenu.isDirectory)}
                    >
                      <Trash2 size={13} aria-hidden="true" />
                      <span>{t('explorer.menuDelete')}</span>
                      <span className="ce-context-kbd">Del</span>
                    </button>
                  </>
                )}
              </div>
            </div>,
            portalRoot,
          );
        })()}

      {pendingConfirm &&
        portalRoot &&
        createPortal(
          <div
            data-plugin-id={PLUGIN_ID}
            className="ce-portal-layer ce-dialog-backdrop"
            onMouseDown={(e) => {
              if (e.target === e.currentTarget && !mutating) {
                setPendingConfirm(null);
                if (lastTriggerPathRef.current) focusTreeRow(lastTriggerPathRef.current);
              }
            }}
            onKeyDown={(e) => {
              if (e.key === 'Escape' && !mutating) {
                e.stopPropagation();
                setPendingConfirm(null);
                if (lastTriggerPathRef.current) focusTreeRow(lastTriggerPathRef.current);
                return;
              }
              if (e.key === 'Tab') {
                const focusables = Array.from(
                  confirmDialogRef.current?.querySelectorAll<HTMLElement>(
                    'button:not([disabled]), [href], input:not([disabled]), [tabindex]:not([tabindex="-1"])',
                  ) ?? [],
                );
                if (focusables.length === 0) return;
                const first = focusables[0];
                const last = focusables[focusables.length - 1];
                if (e.shiftKey) {
                  if (
                    document.activeElement === first ||
                    !confirmDialogRef.current?.contains(document.activeElement)
                  ) {
                    e.preventDefault();
                    last?.focus();
                  }
                } else if (
                  document.activeElement === last ||
                  !confirmDialogRef.current?.contains(document.activeElement)
                ) {
                  e.preventDefault();
                  first?.focus();
                }
              }
            }}
          >
            <div
              ref={confirmDialogRef}
              className="ce-dialog"
              role="alertdialog"
              aria-modal="true"
              aria-labelledby="ce-confirm-title"
              aria-describedby="ce-confirm-desc"
            >
              <div className="ce-dialog-header">
                <AlertTriangle size={16} className="ce-dialog-warn-icon" aria-hidden="true" />
                <h3 id="ce-confirm-title" className="ce-dialog-title">
                  {pendingConfirm.kind === 'delete'
                    ? pendingConfirm.isDirectory
                      ? t('explorer.dialogDeleteFolderTitle')
                      : t('explorer.dialogDeleteFileTitle')
                    : pendingConfirm.kind === 'delete-batch'
                      ? t('explorer.dialogDeleteBatchTitle', {
                          count: pendingConfirm.targets.length,
                        })
                      : t('explorer.dialogRenameDirtyTitle')}
                </h3>
              </div>

              <div id="ce-confirm-desc" className="ce-dialog-body">
                {pendingConfirm.kind === 'delete-batch' ? (
                  <>
                    <p className="ce-dialog-text">
                      {t('explorer.dialogDeleteBatchDesc', {
                        count: pendingConfirm.targets.length,
                      })}
                    </p>
                    <div className="ce-dialog-dirty-box">
                      <ul className="ce-dialog-dirty-list">
                        {pendingConfirm.targets.slice(0, 6).map((item) => (
                          <li key={item.path}>{item.path}</li>
                        ))}
                        {pendingConfirm.targets.length > 6 && (
                          <li>
                            {t('explorer.dialogMoreItems', {
                              count: pendingConfirm.targets.length - 6,
                            })}
                          </li>
                        )}
                      </ul>
                    </div>
                    {pendingConfirm.dirtyPaths.length > 0 && (
                      <div className="ce-dialog-dirty-box">
                        <strong>
                          {t('explorer.dialogDeleteDirtyWarn', {
                            count: pendingConfirm.dirtyPaths.length,
                          })}
                        </strong>
                      </div>
                    )}
                  </>
                ) : pendingConfirm.kind === 'delete' ? (
                  <>
                    <p className="ce-dialog-text">
                      {pendingConfirm.isDirectory
                        ? t('explorer.dialogDeleteFolderDesc', { path: pendingConfirm.targetPath })
                        : t('explorer.dialogDeleteFileDesc', { path: pendingConfirm.targetPath })}
                    </p>
                    {pendingConfirm.dirtyPaths.length > 0 && (
                      <div className="ce-dialog-dirty-box">
                        <strong>
                          {t('explorer.dialogDeleteDirtyWarn', {
                            count: pendingConfirm.dirtyPaths.length,
                          })}
                        </strong>
                        <ul className="ce-dialog-dirty-list">
                          {pendingConfirm.dirtyPaths.slice(0, 5).map((p) => (
                            <li key={p}>{p}</li>
                          ))}
                          {pendingConfirm.dirtyPaths.length > 5 && (
                            <li>
                              {t('explorer.dialogMoreItems', {
                                count: pendingConfirm.dirtyPaths.length - 5,
                              })}
                            </li>
                          )}
                        </ul>
                      </div>
                    )}
                  </>
                ) : (
                  <>
                    <p className="ce-dialog-text">
                      {t('explorer.dialogRenameDirtyDesc', {
                        from: pendingConfirm.fromPath,
                        to: pendingConfirm.toPath,
                        count: pendingConfirm.dirtyPaths.length,
                      })}
                    </p>
                    <div className="ce-dialog-dirty-box">
                      <ul className="ce-dialog-dirty-list">
                        {pendingConfirm.dirtyPaths.slice(0, 5).map((p) => (
                          <li key={p}>{p}</li>
                        ))}
                        {pendingConfirm.dirtyPaths.length > 5 && (
                          <li>
                            {t('explorer.dialogMoreItems', {
                              count: pendingConfirm.dirtyPaths.length - 5,
                            })}
                          </li>
                        )}
                      </ul>
                    </div>
                  </>
                )}
              </div>

              {confirmError && (
                <div className="ce-error" role="alert">
                  {confirmError}
                </div>
              )}

              <div className="ce-dialog-footer">
                <button
                  ref={confirmCancelRef}
                  type="button"
                  className="ce-btn ce-btn-outline"
                  disabled={mutating}
                  onClick={() => {
                    setPendingConfirm(null);
                    if (lastTriggerPathRef.current) focusTreeRow(lastTriggerPathRef.current);
                  }}
                >
                  {t('explorer.cancel')}
                </button>
                {pendingConfirm.kind === 'delete-batch' ? (
                  <button
                    type="button"
                    className="ce-btn ce-btn-danger"
                    disabled={mutating}
                    onClick={() => void performBatchDelete(pendingConfirm.targets)}
                  >
                    {mutating ? t('explorer.dialogDeleting') : t('explorer.dialogDeleteConfirm')}
                  </button>
                ) : pendingConfirm.kind === 'delete' ? (
                  <button
                    type="button"
                    className="ce-btn ce-btn-danger"
                    disabled={mutating}
                    onClick={() =>
                      void performDelete(pendingConfirm.targetPath, pendingConfirm.isDirectory)
                    }
                  >
                    {mutating ? t('explorer.dialogDeleting') : t('explorer.dialogDeleteConfirm')}
                  </button>
                ) : (
                  <button
                    type="button"
                    className="ce-btn ce-btn-primary"
                    disabled={mutating}
                    onClick={() =>
                      void performRename(
                        pendingConfirm.fromPath,
                        pendingConfirm.toPath,
                        pendingConfirm.isDirectory,
                        true,
                      )
                    }
                  >
                    {mutating ? t('explorer.dialogRenaming') : t('explorer.dialogRenameConfirm')}
                  </button>
                )}
              </div>
            </div>
          </div>,
          portalRoot,
        )}

      {compareModal &&
        portalRoot &&
        (() => {
          const DiffBlock = sdk.ui.components.DiffBlock as
            ComponentType<AtelierHostDiffBlockProps> | undefined;
          return createPortal(
            <div
              data-plugin-id={PLUGIN_ID}
              className="ce-portal-layer ce-dialog-backdrop"
              onMouseDown={(e) => {
                if (e.target === e.currentTarget) setCompareModal(null);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  e.stopPropagation();
                  setCompareModal(null);
                }
              }}
            >
              <div
                className="ce-compare-dialog"
                role="dialog"
                aria-modal="true"
                aria-label={t('explorer.compareTitle')}
              >
                <div className="ce-compare-header">
                  <div className="ce-compare-title-group">
                    <ArrowLeftRight size={14} aria-hidden="true" />
                    <span className="ce-compare-path" title={compareModal.leftPath}>
                      {compareModal.leftPath}
                    </span>
                    <span className="ce-compare-arrow" aria-hidden="true">
                      ↔
                    </span>
                    <span className="ce-compare-path" title={compareModal.rightPath}>
                      {compareModal.rightPath}
                    </span>
                    {!compareModal.loading && !compareModal.error && !compareModal.identical && (
                      <span className="ce-compare-stats">
                        <span className="ce-compare-stat-add">{`+${compareModal.additions}`}</span>
                        <span className="ce-compare-stat-del">{`-${compareModal.deletions}`}</span>
                      </span>
                    )}
                  </div>
                  <div className="ce-compare-actions">
                    <button
                      type="button"
                      className="ce-btn ce-btn-outline"
                      disabled={compareModal.loading}
                      onClick={() =>
                        void handleOpenCompare(compareModal.rightPath, compareModal.leftPath)
                      }
                    >
                      <ArrowLeftRight size={12} aria-hidden="true" />
                      <span>{t('explorer.compareSwap')}</span>
                    </button>
                    <button
                      ref={compareCloseBtnRef}
                      type="button"
                      className="ce-icon-btn"
                      aria-label={t('explorer.compareClose')}
                      title={t('explorer.compareClose')}
                      onClick={() => {
                        setCompareModal(null);
                        if (lastTriggerPathRef.current) focusTreeRow(lastTriggerPathRef.current);
                      }}
                    >
                      <X size={14} aria-hidden="true" />
                    </button>
                  </div>
                </div>
                <div className="ce-compare-body">
                  {compareModal.loading ? (
                    <div className="ce-empty">{t('explorer.compareLoading')}</div>
                  ) : compareModal.error ? (
                    <div className="ce-error" role="alert">
                      {compareModal.error}
                    </div>
                  ) : compareModal.identical ? (
                    <div className="ce-empty">{t('explorer.compareIdentical')}</div>
                  ) : DiffBlock ? (
                    <DiffBlock
                      diff={compareModal.diff}
                      defaultMode="split"
                      labels={{
                        unified: t('explorer.compareUnified'),
                        split: t('explorer.compareSplit'),
                        empty: t('explorer.compareIdentical'),
                      }}
                    />
                  ) : (
                    <pre className="ce-compare-fallback">{compareModal.diff}</pre>
                  )}
                </div>
              </div>
            </div>,
            portalRoot,
          );
        })()}
    </div>
  );
}
