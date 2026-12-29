/**
 * @file 封装 FileTreeSidebar 的行内新建、重命名与单个删除 CRUD 逻辑。
 * @implementation 协调目录缓存、标签页/置顶路径同步、脏文件确认与受控行内输入框状态。
 * @updated 2026-12-26T19:18:00-08:00
 */
import { useCallback, type Dispatch, type MutableRefObject, type SetStateAction } from 'react';
import type { AtelierHostSDK } from '@atelier/plugin-sdk';
import type { PluginMessageKey } from '../i18n';
import { getParentDir, validateEntryName, type VisibleTreeNode } from '../file-tree-navigation';
import {
  basename,
  type CodeExplorerActions,
  type CreateDirResponse,
  type CreateFileResponse,
  type DeletePathResponse,
  type DirEntry,
  type EditorTabsActions,
  type RenamePathResponse,
} from '../types';
import type { ContextMenuState, InlineEditState, PendingConfirmState } from './types';

export interface UseFileTreeCrudOptions {
  readonly projectId: string | null;
  readonly sdk: AtelierHostSDK;
  readonly actions: CodeExplorerActions;
  readonly editorTabs: EditorTabsActions;
  readonly focusedPath: string | null;
  readonly activeFilePath: string | null;
  readonly visibleNodeByPath: ReadonlyMap<string, VisibleTreeNode>;
  readonly dirCacheRef: MutableRefObject<Record<string, readonly DirEntry[]>>;
  readonly refreshGenRef: MutableRefObject<number>;
  readonly lastTriggerPathRef: MutableRefObject<string | null>;
  readonly inlineEdit: InlineEditState | null;
  readonly inlineDraft: string;
  readonly mutating: boolean;
  readonly fetchDir: (dirPath: string) => Promise<readonly DirEntry[]>;
  readonly expandFolder: (dirPath: string) => Promise<void>;
  readonly refreshGit: () => Promise<void>;
  readonly focusTreeRow: (targetPath: string | null) => void;
  readonly setTab: Dispatch<SetStateAction<'files' | 'pinned'>>;
  readonly setFilter: Dispatch<SetStateAction<string>>;
  readonly setExpanded: Dispatch<SetStateAction<Set<string>>>;
  readonly setDirCache: Dispatch<SetStateAction<Record<string, readonly DirEntry[]>>>;
  readonly setContextMenu: Dispatch<SetStateAction<ContextMenuState | null>>;
  readonly setInlineEdit: Dispatch<SetStateAction<InlineEditState | null>>;
  readonly setInlineDraft: Dispatch<SetStateAction<string>>;
  readonly setInlineError: Dispatch<SetStateAction<string>>;
  readonly setPendingConfirm: Dispatch<SetStateAction<PendingConfirmState | null>>;
  readonly setConfirmError: Dispatch<SetStateAction<string>>;
  readonly setMutating: Dispatch<SetStateAction<boolean>>;
  readonly setFocusedPath: Dispatch<SetStateAction<string | null>>;
  readonly t: (key: PluginMessageKey, params?: Readonly<Record<string, string | number>>) => string;
}

export function useFileTreeCrud(opts: UseFileTreeCrudOptions) {
  const {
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
  } = opts;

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
    [
      dirCacheRef,
      expandFolder,
      fetchDir,
      resolveCreationTargetDir,
      setContextMenu,
      setInlineDraft,
      setInlineEdit,
      setInlineError,
      setTab,
    ],
  );

  const startInlineRename = useCallback(
    (targetPath: string, isDirectory: boolean) => {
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
    },
    [setContextMenu, setInlineDraft, setInlineEdit, setInlineError],
  );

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
    [
      editorTabs,
      lastTriggerPathRef,
      setConfirmError,
      setContextMenu,
      setInlineEdit,
      setPendingConfirm,
    ],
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
    [
      actions,
      editorTabs,
      fetchDir,
      focusTreeRow,
      projectId,
      refreshGenRef,
      refreshGit,
      sdk,
      setConfirmError,
      setDirCache,
      setExpanded,
      setInlineEdit,
      setInlineError,
      setMutating,
      setPendingConfirm,
      t,
    ],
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
    [
      actions,
      editorTabs,
      fetchDir,
      focusTreeRow,
      projectId,
      refreshGenRef,
      refreshGit,
      sdk,
      setConfirmError,
      setDirCache,
      setExpanded,
      setFocusedPath,
      setMutating,
      setPendingConfirm,
      t,
    ],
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
    lastTriggerPathRef,
    mutating,
    performRename,
    projectId,
    refreshGenRef,
    refreshGit,
    sdk,
    setConfirmError,
    setInlineEdit,
    setInlineError,
    setMutating,
    setPendingConfirm,
  ]);

  return {
    resolveCreationTargetDir,
    startInlineCreate,
    startInlineRename,
    requestDelete,
    performRename,
    performDelete,
    submitInlineEdit,
  };
}
