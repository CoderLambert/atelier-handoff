/**
 * @file 封装波次创建、JSON 批量导入、任务关闭/重开、延迟清理与剪贴板辅助操作。
 * @implementation 从 use-branch-wave-actions 拆分出的波次生命周期动作域 hook，统一管理草稿任务与延迟清理定时器。
 * @updated 2026-12-27T04:03:00-06:00
 */
import { useCallback, useEffect, useRef } from 'react';
import type { ParsedImportWave } from '@shared/branch-orchestration';
import type { DesktopBrowserBridge } from '@shared/desktop/browser';
import { splitPaths, type DraftWaveTask } from './types';
import type { BranchWaveState } from './use-branch-wave-state';

export interface UseWaveLifecycleActionsInput {
  projectId: string;
  bridge: DesktopBrowserBridge;
  waveState: BranchWaveState;
}

export function useWaveLifecycleActions({
  projectId,
  bridge,
  waveState,
}: UseWaveLifecycleActionsInput) {
  const {
    t,
    setCreating,
    setImporting,
    setBatchImporting,
    setSelectedWaveId,
    setSelectedBranchGroup,
    setCopiedBranchTaskId,
    waveTitle,
    setWaveTitle,
    parentBranch,
    designDocPath,
    setDesignDocPath,
    draftTasks,
    setDraftTasks,
    setCopiedCmd,
    setPreflightWaveId,
    setConfirmCloseTaskId,
    setPendingCleanup,
    cleanupTimerRef,
    setLocalError,
    setActionNotice,
    createWave,
    preflight,
    closeTask,
    reopenTask,
    cleanupMerged,
  } = waveState;

  function updateDraftTask(id: string, patch: Partial<Omit<DraftWaveTask, 'id'>>) {
    setDraftTasks((prev) => prev.map((item) => (item.id === id ? { ...item, ...patch } : item)));
  }

  function addDraftTask() {
    if (draftTasks.length >= 6) return;
    const next = draftTasks.length + 1;
    setDraftTasks((prev) => [
      ...prev,
      {
        id: `draft-${Date.now()}-${next}`,
        title: '',
        branchName: `feat/branch-${next}`,
        executor: 'cloud-web',
        exclusivePathsText: '',
        promptText: '',
      },
    ]);
  }

  function removeDraftTask(id: string) {
    setDraftTasks((prev) => (prev.length > 1 ? prev.filter((item) => item.id !== id) : prev));
  }

  async function handleCreateWave() {
    setLocalError(null);
    const trimmedTitle = waveTitle.trim();
    const trimmedParent = parentBranch.trim();
    if (!trimmedTitle || !trimmedParent) {
      setLocalError(t('branchWaves.emptyWaveFormError'));
      return;
    }
    const preparedTasks = draftTasks
      .map((item) => ({
        title: item.title.trim() || item.branchName.trim(),
        branchName: item.branchName.trim(),
        executor: item.executor,
        exclusivePaths: splitPaths(item.exclusivePathsText),
        sharedAppendPaths: [],
        verificationCommands: [],
        promptText: item.promptText.trim(),
        dependsOnTaskIds: [],
      }))
      .filter((item) => item.branchName);

    try {
      const trimmedDocPath = designDocPath.trim();
      const detail = await createWave.mutateAsync({
        projectId,
        title: trimmedTitle,
        parentBranch: trimmedParent,
        ...(trimmedDocPath ? { designDocPath: trimmedDocPath } : {}),
        tasks: preparedTasks,
      });
      setSelectedWaveId(detail.wave.id);
      setCreating(false);
      setWaveTitle('');
      setDesignDocPath('');
      preflight.reset();
      setPreflightWaveId(null);
      setActionNotice(null);
      setCopiedCmd(false);
    } catch (error) {
      setLocalError(error instanceof Error ? error.message : String(error));
    }
  }

  async function handleCloseTask(waveId: string, taskId: string) {
    setLocalError(null);
    setConfirmCloseTaskId(null);
    try {
      const res = await closeTask.mutateAsync({ waveId, taskId });
      if (res.closedTabId) {
        await bridge.command(projectId, 'close-tab', res.closedTabId).catch(() => undefined);
      }
    } catch (error) {
      setLocalError(error instanceof Error ? error.message : String(error), waveId);
    }
  }

  async function handleReopenTask(waveId: string, taskId: string) {
    setLocalError(null);
    try {
      await reopenTask.mutateAsync({ waveId, taskId });
    } catch (error) {
      setLocalError(error instanceof Error ? error.message : String(error), waveId);
    }
  }

  const cleanupMutateRef = useRef(cleanupMerged.mutateAsync);
  cleanupMutateRef.current = cleanupMerged.mutateAsync;
  const bridgeRef = useRef(bridge);
  bridgeRef.current = bridge;
  const tRef = useRef(t);
  tRef.current = t;
  const projectIdRef = useRef(projectId);
  projectIdRef.current = projectId;

  const cancelPendingCleanup = useCallback(() => {
    if (cleanupTimerRef.current) {
      clearTimeout(cleanupTimerRef.current);
      cleanupTimerRef.current = null;
    }
    setPendingCleanup(null);
  }, [cleanupTimerRef, setPendingCleanup]);

  function scheduleCleanupMerged(waveId: string, taskIds: string[]) {
    if (taskIds.length === 0) return;
    cancelPendingCleanup();
    setLocalError(null);
    const scheduledProjectId = projectIdRef.current;
    setPendingCleanup({ waveId, taskIds });
    cleanupTimerRef.current = setTimeout(() => {
      cleanupTimerRef.current = null;
      setPendingCleanup(null);
      if (projectIdRef.current !== scheduledProjectId) return;
      void cleanupMutateRef
        .current(waveId)
        .then(async (res) => {
          let closedTabsCount = 0;
          for (const tabId of res.closedTabIds) {
            try {
              await bridgeRef.current.command(scheduledProjectId, 'close-tab', tabId);
              closedTabsCount += 1;
            } catch {
              // Tab may already be closed; do not over-report closed count.
            }
          }
          setActionNotice(
            tRef.current('branchWaves.cleanupDoneNotice', {
              count: res.cleanedTaskIds.length,
              tabs: closedTabsCount,
            }),
            waveId,
          );
        })
        .catch((err) => {
          setLocalError(err instanceof Error ? err.message : String(err), waveId);
        });
    }, 5_000);
  }

  useEffect(() => {
    cancelPendingCleanup();
    setConfirmCloseTaskId(null);
  }, [projectId, cancelPendingCleanup, setConfirmCloseTaskId]);

  useEffect(() => {
    return () => {
      if (cleanupTimerRef.current) {
        clearTimeout(cleanupTimerRef.current);
        cleanupTimerRef.current = null;
      }
    };
  }, [cleanupTimerRef]);

  async function handleCopyCommand(cmd: string) {
    try {
      await navigator.clipboard.writeText(cmd);
      setCopiedCmd(true);
      setTimeout(() => setCopiedCmd(false), 1500);
    } catch {
      setLocalError(t('cloudSessions.clipboardFailed'));
    }
  }

  const handleImportWaves = useCallback(
    async (
      importWaves: readonly ParsedImportWave[],
      onProgress?: (current: number, total: number) => void,
    ) => {
      setBatchImporting(true);
      setLocalError(null);
      setActionNotice(null);
      let firstCreatedId: string | null = null;
      let createdCount = 0;
      try {
        for (let idx = 0; idx < importWaves.length; idx += 1) {
          const item = importWaves[idx];
          if (!item) continue;
          onProgress?.(idx + 1, importWaves.length);
          try {
            const created = await createWave.mutateAsync({
              projectId,
              title: item.title,
              parentBranch: item.parentBranch,
              designDocPath: item.designDocPath ?? null,
              tasks: [...item.tasks],
            });
            createdCount += 1;
            if (!firstCreatedId) {
              firstCreatedId = created.wave.id;
            }
          } catch (err) {
            const msg = err instanceof Error ? err.message : String(err);
            setLocalError(
              t('branchWaves.importJsonPartialError', {
                created: createdCount,
                total: importWaves.length,
                failedIndex: idx + 1,
                title: item.title,
                error: msg,
              }),
            );
            if (firstCreatedId) {
              setSelectedWaveId(firstCreatedId);
            }
            return;
          }
        }
        if (firstCreatedId) {
          setSelectedWaveId(firstCreatedId);
          setSelectedBranchGroup(null);
        }
        setImporting(false);
        setCreating(false);
        setActionNotice(t('branchWaves.importJsonSuccess', { count: createdCount }));
      } finally {
        setBatchImporting(false);
      }
    },
    [
      createWave,
      projectId,
      setActionNotice,
      setBatchImporting,
      setCreating,
      setImporting,
      setLocalError,
      setSelectedBranchGroup,
      setSelectedWaveId,
      t,
    ],
  );

  const handleCopyBranchName = useCallback(
    async (taskId: string, branchName: string) => {
      try {
        await navigator.clipboard.writeText(branchName);
        setCopiedBranchTaskId(taskId);
        window.setTimeout(() => {
          setCopiedBranchTaskId((prev) => (prev === taskId ? null : prev));
        }, 1500);
      } catch {
        // Clipboard unavailable; ignore silently.
      }
    },
    [setCopiedBranchTaskId],
  );

  return {
    updateDraftTask,
    addDraftTask,
    removeDraftTask,
    handleCreateWave,
    handleCloseTask,
    handleReopenTask,
    cancelPendingCleanup,
    scheduleCleanupMerged,
    handleCopyCommand,
    handleImportWaves,
    handleCopyBranchName,
  };
}
