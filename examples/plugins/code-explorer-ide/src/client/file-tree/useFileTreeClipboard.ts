/**
 * @file 封装 FileTreeSidebar 的批量删除、拖拽移动/外部拖入与剪贴板（剪切/复制/粘贴/创建副本）操作。
 * @implementation 维护冲突重命名、脏缓冲区校验与多路径批量 fs 变更后的目录缓存和 Git 状态刷新。
 * @updated 2026-12-26T19:18:00-08:00
 */
import {
  useCallback,
  type Dispatch,
  type DragEvent as ReactDragEvent,
  type MutableRefObject,
  type SetStateAction,
} from 'react';
import type { AtelierHostSDK } from '@atelier/plugin-sdk';
import type { PluginMessageKey } from '../i18n';
import { getParentDir, normalizeTreePath, validateEntryName } from '../file-tree-navigation';
import {
  buildDuplicateName,
  canPasteIntoTarget,
  resolvePasteDestinationDir,
  type FileTreeClipboardEntry,
} from '../file-tree-context-actions';
import { canDropTreeNodes, filterMinimalBatchTargets } from '../file-tree-enhancements';
import {
  basename,
  type CodeExplorerActions,
  type CopyPathResponse,
  type CreateFileResponse,
  type DeletePathResponse,
  type DirEntry,
  type EditorTabsActions,
  type ListDirResponse,
  type RenamePathResponse,
} from '../types';
import {
  MAX_DROPPED_FILE_BYTES,
  TREE_DRAG_MIME,
  type ContextMenuState,
  type PendingConfirmState,
} from './types';

export interface UseFileTreeClipboardOptions {
  readonly projectId: string | null;
  readonly sdk: AtelierHostSDK;
  readonly actions: CodeExplorerActions;
  readonly editorTabs: EditorTabsActions;
  readonly clipboard: FileTreeClipboardEntry | null;
  readonly mutating: boolean;
  readonly dirCacheRef: MutableRefObject<Record<string, readonly DirEntry[]>>;
  readonly refreshGenRef: MutableRefObject<number>;
  readonly dragPathsRef: MutableRefObject<readonly string[]>;
  readonly lastTriggerPathRef: MutableRefObject<string | null>;
  readonly selectionAnchorRef: MutableRefObject<string | null>;
  readonly fetchDir: (dirPath: string) => Promise<readonly DirEntry[]>;
  readonly refreshGit: () => Promise<void>;
  readonly focusTreeRow: (targetPath: string | null) => void;
  readonly setContextMenu: Dispatch<SetStateAction<ContextMenuState | null>>;
  readonly setClipboard: Dispatch<SetStateAction<FileTreeClipboardEntry | null>>;
  readonly setSelectedPaths: Dispatch<SetStateAction<ReadonlySet<string>>>;
  readonly setDropTargetDir: Dispatch<SetStateAction<string | null>>;
  readonly setExpanded: Dispatch<SetStateAction<Set<string>>>;
  readonly setDirCache: Dispatch<SetStateAction<Record<string, readonly DirEntry[]>>>;
  readonly setPendingConfirm: Dispatch<SetStateAction<PendingConfirmState | null>>;
  readonly setConfirmError: Dispatch<SetStateAction<string>>;
  readonly setMutating: Dispatch<SetStateAction<boolean>>;
  readonly t: (key: PluginMessageKey, params?: Readonly<Record<string, string | number>>) => string;
}

export function useFileTreeClipboard(opts: UseFileTreeClipboardOptions) {
  const {
    projectId,
    sdk,
    actions,
    editorTabs,
    clipboard,
    mutating,
    dirCacheRef,
    refreshGenRef,
    dragPathsRef,
    selectionAnchorRef,
    fetchDir,
    refreshGit,
    focusTreeRow,
    setContextMenu,
    setClipboard,
    setSelectedPaths,
    setDropTargetDir,
    setExpanded,
    setPendingConfirm,
    setConfirmError,
    setMutating,
    t,
  } = opts;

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
    [dirCacheRef, editorTabs, setConfirmError, setContextMenu, setPendingConfirm],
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
    [
      actions,
      editorTabs,
      fetchDir,
      projectId,
      refreshGenRef,
      refreshGit,
      sdk,
      selectionAnchorRef,
      setConfirmError,
      setMutating,
      setPendingConfirm,
      setSelectedPaths,
      t,
    ],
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
    [
      actions,
      dragPathsRef,
      editorTabs,
      fetchDir,
      mutating,
      projectId,
      refreshGenRef,
      refreshGit,
      sdk,
      selectionAnchorRef,
      setDropTargetDir,
      setExpanded,
      setMutating,
      setSelectedPaths,
      t,
    ],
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
    [sdk, setClipboard, setContextMenu, t],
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
    [sdk, setClipboard, setContextMenu, t],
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
      const gen = refreshGenRef.current;
      setMutating(true);
      try {
        const sourceName = basename(clipboard.path);
        const destPath = await resolveUniqueDestPath(
          destDir,
          sourceName,
          clipboard.isDirectory,
          true,
        );
        if (refreshGenRef.current !== gen) return;
        if (clipboard.mode === 'cut') {
          await sdk.worker.call<RenamePathResponse>(
            'fs.rename',
            { fromPath: clipboard.path, toPath: destPath },
            { projectId },
          );
          if (refreshGenRef.current !== gen) return;
          editorTabs.renamePath(clipboard.path, destPath);
          actions.renamePinnedPath(projectId, clipboard.path, destPath);
          const sourceParent = getParentDir(clipboard.path);
          setClipboard(null);
          await Promise.all([fetchDir(sourceParent), fetchDir(destDir), refreshGit()]);
          if (refreshGenRef.current !== gen) return;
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
          if (refreshGenRef.current !== gen) return;
          await Promise.all([fetchDir(destDir), refreshGit()]);
          if (refreshGenRef.current !== gen) return;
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
        if (refreshGenRef.current !== gen) return;
        sdk.ui.toast({
          message: err instanceof Error ? err.message : 'Paste failed.',
          tone: 'error',
          durationMs: 2800,
        });
      } finally {
        if (refreshGenRef.current === gen) {
          setMutating(false);
        }
      }
    },
    [
      actions,
      clipboard,
      editorTabs,
      focusTreeRow,
      fetchDir,
      refreshGenRef,
      refreshGit,
      mutating,
      projectId,
      resolveUniqueDestPath,
      sdk,
      setClipboard,
      setContextMenu,
      setExpanded,
      setMutating,
      t,
    ],
  );

  const handleDuplicate = useCallback(
    async (targetPath: string, isDirectory: boolean) => {
      setContextMenu(null);
      const clean = normalizeTreePath(targetPath);
      if (!clean || mutating) return;
      const gen = refreshGenRef.current;
      setMutating(true);
      try {
        const parentDir = getParentDir(clean);
        const destPath = await resolveUniqueDestPath(
          parentDir,
          basename(clean),
          isDirectory,
          false,
        );
        if (refreshGenRef.current !== gen) return;
        await sdk.worker.call<CopyPathResponse>(
          'fs.copy',
          { fromPath: clean, toPath: destPath },
          { projectId },
        );
        if (refreshGenRef.current !== gen) return;
        await Promise.all([fetchDir(parentDir), refreshGit()]);
        if (refreshGenRef.current !== gen) return;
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
        if (refreshGenRef.current !== gen) return;
        sdk.ui.toast({
          message: err instanceof Error ? err.message : 'Duplicate failed.',
          tone: 'error',
          durationMs: 2800,
        });
      } finally {
        if (refreshGenRef.current === gen) {
          setMutating(false);
        }
      }
    },
    [
      actions,
      focusTreeRow,
      fetchDir,
      refreshGenRef,
      refreshGit,
      mutating,
      projectId,
      resolveUniqueDestPath,
      sdk,
      setContextMenu,
      setMutating,
      t,
    ],
  );

  return {
    requestBatchDelete,
    performBatchDelete,
    handleDropOnDir,
    handleCut,
    handleCopy,
    handlePaste,
    handleDuplicate,
  };
}
