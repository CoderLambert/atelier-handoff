/**
 * @file 封装 CodeViewerSurface 的单文件保存、全量保存、409 冲突记录与脏标签关闭确认流程。
 * @implementation 复用 runSaveAllDirtyTabs 与 editorTabs 共享缓冲区，保持乐观并发 mtimeMs 校验。
 * @updated 2027-01-01T16:56:40+08:00
 */
import { useCallback, type Dispatch, type MutableRefObject, type SetStateAction } from 'react';
import type { AtelierHostSDK } from '@atelier/plugin-sdk';
import { saveBinaryDraft } from './binary-document';
import { getEditorTab, runSaveAllDirtyTabs } from '../editor-tabs-store';
import type { PluginMessageKey } from '../i18n';
import { basename, type EditorTabsActions } from '../types';
import { isDependencyReadOnlyPath, type ConflictState } from './types';

export interface UseTabSaveLifecycleOptions {
  readonly projectId: string | null;
  readonly sdk: AtelierHostSDK;
  readonly editorTabs: EditorTabsActions;
  readonly filePath: string;
  readonly streaming: boolean;
  readonly statPending: boolean;
  readonly readOnlyPaths: ReadonlySet<string>;
  readonly pendingClosePath: string | null;
  readonly editorTabsRef: MutableRefObject<EditorTabsActions>;
  readonly activeFilePathRef: MutableRefObject<string>;
  readonly cursorRef: MutableRefObject<{ readonly line: number; readonly column: number }>;
  readonly loadGenRef: MutableRefObject<number>;
  readonly savingRef: MutableRefObject<boolean>;
  readonly savingAllRef: MutableRefObject<boolean>;
  readonly savedInCurrentLoadRef: MutableRefObject<boolean>;
  readonly prevProjectIdRef: MutableRefObject<string | null>;
  readonly setSaving: Dispatch<SetStateAction<boolean>>;
  readonly setError: Dispatch<SetStateAction<string>>;
  readonly setConflictsByPath: Dispatch<SetStateAction<Readonly<Record<string, ConflictState>>>>;
  readonly setPendingClosePath: Dispatch<SetStateAction<string | null>>;
  readonly t: (key: PluginMessageKey, params?: Readonly<Record<string, string | number>>) => string;
}

export function useTabSaveLifecycle(opts: UseTabSaveLifecycleOptions) {
  const {
    projectId,
    sdk,
    editorTabs,
    filePath,
    streaming,
    statPending,
    readOnlyPaths,
    pendingClosePath,
    editorTabsRef,
    activeFilePathRef,
    cursorRef,
    loadGenRef,
    savingRef,
    savingAllRef,
    savedInCurrentLoadRef,
    prevProjectIdRef,
    setSaving,
    setConflictsByPath,
    setPendingClosePath,
    t,
  } = opts;

  const saveTabContent = useCallback(
    async (
      targetPath: string,
      textToSave: string,
      forceOverwrite = false,
      silent = false,
    ): Promise<boolean> => {
      const saveFn = sdk.workbench?.files?.saveContent;
      const targetTab = getEditorTab(editorTabsRef.current.state, targetPath);
      if (
        !saveFn ||
        !targetPath ||
        savingRef.current ||
        isDependencyReadOnlyPath(targetPath) ||
        readOnlyPaths.has(targetPath)
      )
        return false;
      if (targetPath === filePath && (streaming || statPending)) return false;

      const saveGen = loadGenRef.current;
      savingRef.current = true;
      setSaving(true);
      setConflictsByPath((prev) => {
        if (!(targetPath in prev)) return prev;
        const next = { ...prev };
        delete next[targetPath];
        return next;
      });
      try {
        const binary = editorTabs.getBuffer(targetPath)?.binary;
        const res = binary
          ? await saveBinaryDraft(sdk, editorTabs, projectId, targetPath, t)
          : await saveFn({
              path: targetPath,
              content: textToSave,
              ...(forceOverwrite || targetTab?.mtimeMs === undefined
                ? {}
                : { expectedMtimeMs: targetTab.mtimeMs }),
              projectId,
            });
        if (targetPath === filePath && loadGenRef.current !== saveGen) return false;
        if (res.ok) {
          if (targetPath === filePath) savedInCurrentLoadRef.current = true;
          if (!binary)
            editorTabs.markSaved(targetPath, textToSave, {
              mtimeMs: res.data.mtimeMs,
              fileSize: res.data.bytesWritten,
            });
          if (!silent) {
            sdk.ui.toast({
              message: `Saved ${basename(targetPath)}`,
              tone: 'info',
              durationMs: 1800,
            });
          }
          return true;
        }
        if (res.reason === 'conflict') {
          setConflictsByPath((prev) => ({
            ...prev,
            [targetPath]: {
              path: targetPath,
              message:
                res.message ||
                'File was modified on disk (for example by an Agent or external tool).',
              currentMtimeMs:
                'details' in res && typeof res.details?.currentMtimeMs === 'number'
                  ? res.details.currentMtimeMs
                  : undefined,
            },
          }));
          return false;
        }
        sdk.ui.toast({
          message: res.message || `Failed to save ${basename(targetPath)}`,
          tone: 'error',
          durationMs: 3200,
        });
        return false;
      } catch (err) {
        if (targetPath === filePath && loadGenRef.current !== saveGen) return false;
        sdk.ui.toast({
          message: err instanceof Error ? err.message : 'Failed to save file',
          tone: 'error',
          durationMs: 3200,
        });
        return false;
      } finally {
        savingRef.current = false;
        setSaving(false);
      }
    },
    [
      editorTabs,
      editorTabsRef,
      filePath,
      loadGenRef,
      projectId,
      readOnlyPaths,
      savedInCurrentLoadRef,
      savingRef,
      sdk,
      setConflictsByPath,
      setSaving,
      statPending,
      streaming,
      t,
    ],
  );

  const handleSave = useCallback(
    async (textToSave: string, forceOverwrite = false) => {
      if (!filePath) return;
      await saveTabContent(filePath, textToSave, forceOverwrite);
    },
    [filePath, saveTabContent],
  );

  const handleSaveAllDirtyTabs = useCallback(async () => {
    if (savingAllRef.current || savingRef.current) return;
    const dirtyPaths = editorTabsRef.current.state.tabs
      .filter(
        (tab) => tab.isDirty && !isDependencyReadOnlyPath(tab.path) && !readOnlyPaths.has(tab.path),
      )
      .map((tab) => tab.path);
    if (dirtyPaths.length === 0) {
      sdk.ui.toast({
        message: t('editor.noDirtyTabsToSave'),
        tone: 'info',
        durationMs: 1800,
      });
      return;
    }
    const startProjectId = projectId;
    savingAllRef.current = true;
    let result: Awaited<ReturnType<typeof runSaveAllDirtyTabs>>;
    try {
      result = await runSaveAllDirtyTabs({
        dirtyPaths,
        startProjectId,
        getCurrentProjectId: () => prevProjectIdRef.current,
        getLatestTab: (targetPath) => getEditorTab(editorTabsRef.current.state, targetPath),
        isReadOnlyPath: (targetPath) =>
          isDependencyReadOnlyPath(targetPath) || readOnlyPaths.has(targetPath),
        saveTab: (targetPath, draftContent) =>
          saveTabContent(targetPath, draftContent, false, true),
      });
    } finally {
      savingAllRef.current = false;
    }
    if (result.abortedByProjectSwitch) return;
    if (result.failedCount === 0 && result.savedCount > 0) {
      sdk.ui.toast({
        message: t('editor.savedAllCount', { count: result.savedCount }),
        tone: 'info',
        durationMs: 2000,
      });
    } else if (result.failedCount > 0) {
      if (result.firstFailedPath && result.firstFailedPath !== activeFilePathRef.current) {
        editorTabsRef.current.setActiveTab(result.firstFailedPath);
      }
      sdk.ui.toast({
        message: t('editor.savedAllPartial', {
          saved: result.savedCount,
          failed: result.failedCount,
        }),
        tone: 'warning',
        durationMs: 3200,
      });
    }
  }, [
    activeFilePathRef,
    editorTabsRef,
    prevProjectIdRef,
    projectId,
    readOnlyPaths,
    saveTabContent,
    savingAllRef,
    savingRef,
    sdk,
    t,
  ]);

  const handleRequestCloseTab = useCallback(
    async (targetPath: string) => {
      const before = editorTabs.getBuffer(targetPath);
      if (!before) return;
      const flush = before.binary?.flush;
      const flushed = before.isDirty || !flush || (await flush().catch(() => false));
      const targetTab = editorTabs.getBuffer(targetPath);
      if (
        !targetTab ||
        projectId !== sdk.context.getActiveProjectId() ||
        targetTab.binary?.flush !== flush
      )
        return;
      if (!flushed || targetTab.isDirty) {
        setPendingClosePath(targetPath);
        if (targetPath !== filePath) {
          editorTabs.setActiveTab(targetPath);
        }
        return;
      }
      if (pendingClosePath === targetPath) setPendingClosePath(null);
      editorTabs.closeTab(targetPath, targetPath === filePath ? cursorRef.current : undefined);
    },
    [cursorRef, editorTabs, filePath, pendingClosePath, projectId, sdk, setPendingClosePath],
  );

  const handleSaveAndClose = useCallback(async () => {
    if (!pendingClosePath) return;
    const targetTab = getEditorTab(editorTabs.state, pendingClosePath);
    if (!targetTab) {
      setPendingClosePath(null);
      return;
    }
    const ok = await saveTabContent(pendingClosePath, targetTab.draftContent, false);
    if (ok && !editorTabs.getBuffer(pendingClosePath)?.isDirty) {
      editorTabs.closeTab(
        pendingClosePath,
        pendingClosePath === filePath ? cursorRef.current : undefined,
      );
      setPendingClosePath(null);
    }
  }, [cursorRef, editorTabs, filePath, pendingClosePath, saveTabContent, setPendingClosePath]);

  const handleDiscardAndClose = useCallback(() => {
    if (!pendingClosePath) return;
    editorTabs.closeTab(
      pendingClosePath,
      pendingClosePath === filePath ? cursorRef.current : undefined,
    );
    setPendingClosePath(null);
  }, [cursorRef, editorTabs, filePath, pendingClosePath, setPendingClosePath]);

  return {
    saveTabContent,
    handleSave,
    handleSaveAllDirtyTabs,
    handleRequestCloseTab,
    handleSaveAndClose,
    handleDiscardAndClose,
  };
}
