/**
 * @file 封装分支编排工作台弹窗的全部业务操作处理器与云会话同步副作用。
 * @implementation 负责波次创建/JSON 批量导入、云任务启动与轮询、审批与失败回传、设计文档差异下发、任务关闭/清理及协调会话跳转。
 * @updated 2026-12-26T02:45:00-06:00
 */
import { useCallback, useEffect, useRef } from 'react';
import type { BranchTaskCard, ParsedImportWave } from '@shared/branch-orchestration';
import {
  extractConcreteCloudSessionUrl,
  resolveCloudSessionNavigationTarget,
  selectIdleDefaultTabIds,
  type DesktopBrowserBridge,
  type DesktopBrowserState,
} from '@shared/desktop/browser';
import { CLOUD_SESSION_STATUS_I18N_KEY } from '@/app/browser/multi-slot-control-bar';
import { updateDraft } from '@/app/drafts';
import { splitPaths, type DraftWaveTask } from './types';
import type { BranchWaveState } from './use-branch-wave-state';

export interface UseBranchWaveActionsInput {
  projectId: string;
  state?: DesktopBrowserState;
  bridge: DesktopBrowserBridge;
  onStatusChange?: (message: string | null) => void;
  waveState: BranchWaveState;
}

export function useBranchWaveActions({
  projectId,
  state,
  bridge,
  onStatusChange,
  waveState,
}: UseBranchWaveActionsInput) {
  const {
    t,
    setOpen,
    setCreating,
    setImporting,
    setBatchImporting,
    activeWaveId,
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
    launchMode,
    setCopiedCmd,
    setPreflightWaveId,
    setRemoteApprovingTaskId,
    setFeedbackSendingTaskId,
    setConfirmCloseTaskId,
    docDiffPlan,
    setDocDiffPlan,
    docDeltaSelected,
    setDocDeltaSelected,
    docDeltaPrompts,
    setDocDeltaPrompts,
    setPendingCleanup,
    cleanupTimerRef,
    navigate,
    setThumbnailsByTask,
    setPollFeedbackByTask,
    followUpDrafts,
    setFollowUpDrafts,
    setSendingFollowUpTaskId,
    setLocalError,
    setActionNotice,
    detailQuery,
    createWave,
    preflight,
    launchCloud,
    openCoordinatorSession,
    startParentSync,
    pollCloud,
    sendFollowUp,
    syncCloudSession,
    syncedSessionKeyRef,
    feedbackFailure,
    resolveApproval,
    planDocDiff,
    dispatchDocDelta,
    closeTask,
    reopenTask,
    cleanupMerged,
    detail,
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

  async function handleLaunchWaveCloud(taskIds?: string[]) {
    if (!activeWaveId) return;
    setLocalError(null);
    const boundIds = new Set(
      (detail?.tasks ?? [])
        .map((item) => item.cloudBinding?.tabId)
        .filter((id): id is string => Boolean(id)),
    );
    const idleDefaultTabIds = selectIdleDefaultTabIds(state?.tabs ?? [], boundIds);
    try {
      // Close the modal first so Electron re-attaches the native WebContentsView before CDP clicks.
      setOpen(false);
      onStatusChange?.(t('cloudSessions.launchingStatus'));
      await new Promise((resolve) => setTimeout(resolve, 250));

      const res = await launchCloud.mutateAsync({
        waveId: activeWaveId,
        payload: {
          providerId: 'gemini-web',
          sessionKind: 'task',
          mode: launchMode,
          staggerMs: 2_000,
          ...(taskIds && taskIds.length > 0 ? { taskIds } : {}),
        },
      });
      const firstNewTabId = res.results.find((item) => Boolean(item.tabId))?.tabId;
      if (firstNewTabId) {
        try {
          await bridge.command(projectId, 'select-tab', firstNewTabId);
        } catch {
          // Non-fatal: tab may already be active.
        }
        for (const idleTabId of idleDefaultTabIds) {
          if (idleTabId === firstNewTabId) continue;
          try {
            await bridge.command(projectId, 'close-tab', idleTabId);
          } catch {
            // Non-fatal: idle default tab may already be closed.
          }
        }
      }
      const summary = res.results
        .map((item) => `${item.branchName}: ${t(CLOUD_SESSION_STATUS_I18N_KEY[item.status])}`)
        .join(' | ');
      onStatusChange?.(summary || null);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      setLocalError(message, activeWaveId);
      setOpen(true);
      onStatusChange?.(t('cloudSessions.launchFailed', { message }));
    }
  }

  function getEffectiveSessionUrl(task: BranchTaskCard): string | undefined {
    if (task.cloudBinding?.sessionUrl) {
      return task.cloudBinding.sessionUrl;
    }
    const boundTabId = task.cloudBinding?.tabId;
    if (boundTabId && state?.tabs) {
      const liveTab = state.tabs.find((tab) => tab.id === boundTabId);
      const liveSessionUrl = extractConcreteCloudSessionUrl(liveTab?.url);
      if (liveSessionUrl) return liveSessionUrl;
    }
    return undefined;
  }

  const syncCloudSessionRef = useRef(syncCloudSession.mutate);
  syncCloudSessionRef.current = syncCloudSession.mutate;

  // Passively lock & persist the first concrete sessionUrl when a prefilled/launched tab navigates to /app/<id>.
  useEffect(() => {
    const waveId = detailQuery.data?.wave.id;
    const tasks = detailQuery.data?.tasks;
    const tabs = state?.tabs;
    if (!waveId || !tasks || !tabs || tabs.length === 0) return;
    for (const task of tasks) {
      const binding = task.cloudBinding;
      if (!binding?.tabId || binding.sessionUrl) continue;
      const liveTab = tabs.find((tab) => tab.id === binding.tabId);
      const concreteUrl = extractConcreteCloudSessionUrl(liveTab?.url);
      if (!concreteUrl) continue;
      const key = `${task.id}:${binding.tabId}:${concreteUrl}`;
      if (syncedSessionKeyRef.current.has(key)) continue;
      syncedSessionKeyRef.current.add(key);
      syncCloudSessionRef.current({
        waveId,
        taskId: task.id,
        payload: { sessionUrl: concreteUrl },
      });
    }
  }, [detailQuery.data?.wave.id, detailQuery.data?.tasks, state?.tabs]);

  async function handleOpenCloudSession(task: BranchTaskCard) {
    const sessionUrl = getEffectiveSessionUrl(task);
    const target = resolveCloudSessionNavigationTarget({
      tabId: task.cloudBinding?.tabId,
      sessionUrl,
      openTabs: state?.tabs ?? [],
    });
    if (target.kind === 'none') return;
    setLocalError(null);
    try {
      if (target.kind === 'select-tab') {
        try {
          await bridge.command(projectId, 'select-tab', target.tabId);
        } catch (err) {
          if (sessionUrl) {
            await bridge.command(projectId, 'open-tab', sessionUrl);
          } else {
            throw err;
          }
        }
      } else {
        await bridge.command(projectId, 'open-tab', target.url);
      }
      setOpen(false);
    } catch (error) {
      setLocalError(error instanceof Error ? error.message : String(error), activeWaveId);
    }
  }

  async function handleTakeoverTab(tabId: string) {
    try {
      await bridge.command(projectId, 'select-tab', tabId);
      await bridge.command(projectId, 'take', tabId);
      setOpen(false);
    } catch (error) {
      setLocalError(error instanceof Error ? error.message : String(error), activeWaveId);
    }
  }

  async function handleReleaseAndResume(waveId: string, taskId: string, tabId?: string) {
    setLocalError(null);
    try {
      if (tabId) {
        await bridge.command(projectId, 'release', tabId);
      }
      await resolveApproval.mutateAsync({
        waveId,
        taskId,
        payload: { action: 'resume' },
      });
    } catch (error) {
      setLocalError(error instanceof Error ? error.message : String(error), waveId);
    }
  }

  async function handleRemoteApproveLowRisk(
    waveId: string,
    taskId: string,
    branchName: string,
    approvalId: string,
  ) {
    setLocalError(null);
    setRemoteApprovingTaskId(taskId);
    try {
      await resolveApproval.mutateAsync({
        waveId,
        taskId,
        payload: { action: 'remote_approve', approvalId },
      });
      setActionNotice(t('branchWaves.remoteApprovedNotice', { branch: branchName }), waveId);
    } catch (error) {
      setLocalError(error instanceof Error ? error.message : String(error), waveId);
    } finally {
      setRemoteApprovingTaskId((cur) => (cur === taskId ? null : cur));
    }
  }

  async function handleFeedbackFailure(waveId: string, taskId: string, branchName: string) {
    const verifySnap = detail?.taskVerifications?.[taskId];
    setLocalError(null);
    setFeedbackSendingTaskId(taskId);
    try {
      const res = await feedbackFailure.mutateAsync({
        waveId,
        taskId,
        payload: {
          ...(verifySnap?.commandResults ? { commandResults: verifySnap.commandResults } : {}),
          ...(verifySnap?.outOfScopeFiles ? { outOfScopeFiles: verifySnap.outOfScopeFiles } : {}),
        },
      });
      setActionNotice(
        t('branchWaves.feedbackSentNotice', { branch: branchName, turn: res.turnCount }),
        waveId,
      );
    } catch (error) {
      setLocalError(error instanceof Error ? error.message : String(error), waveId);
    } finally {
      setFeedbackSendingTaskId((cur) => (cur === taskId ? null : cur));
    }
  }

  async function handleScanDocDiff(waveId: string) {
    setLocalError(null);
    try {
      const plan = await planDocDiff.mutateAsync({ waveId });
      setDocDiffPlan({ waveId, plan });
      const nextSelected: Record<string, boolean> = {};
      const nextPrompts: Record<string, string> = {};
      for (const draft of plan.drafts) {
        nextSelected[draft.taskId] = true;
        nextPrompts[draft.taskId] = draft.suggestedPrompt;
      }
      setDocDeltaSelected(nextSelected);
      setDocDeltaPrompts(nextPrompts);
    } catch (error) {
      setLocalError(error instanceof Error ? error.message : String(error), waveId);
    }
  }

  async function handleDispatchDocDelta(waveId: string) {
    if (!docDiffPlan || docDiffPlan.waveId !== waveId) return;
    const items = docDiffPlan.plan.drafts
      .filter((d) => docDeltaSelected[d.taskId])
      .map((d) => ({
        taskId: d.taskId,
        promptText: (docDeltaPrompts[d.taskId] ?? d.suggestedPrompt).trim(),
      }))
      .filter((item) => item.promptText.length > 0);
    if (items.length === 0) return;

    setLocalError(null);
    try {
      const res = await dispatchDocDelta.mutateAsync({
        waveId,
        payload: { items, extendMaxTurns: true },
      });
      const okCount = res.results.filter((r) => r.ok).length;
      const failedItems = res.results.filter((r) => !r.ok);
      if (okCount > 0) {
        setActionNotice(
          t('branchWaves.docDeltaDispatched', { ok: okCount, total: res.results.length }),
          waveId,
        );
      }
      if (failedItems.length > 0) {
        setLocalError(
          failedItems.map((f) => `${f.taskId}: ${f.error ?? 'failed'}`).join(' | '),
          waveId,
        );
        const failedIds = new Set(failedItems.map((f) => f.taskId));
        setDocDeltaSelected((prev) => {
          const next: Record<string, boolean> = {};
          for (const key of Object.keys(prev)) {
            next[key] = failedIds.has(key);
          }
          return next;
        });
      } else {
        setDocDiffPlan(null);
      }
    } catch (error) {
      setLocalError(error instanceof Error ? error.message : String(error), waveId);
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
  }, []);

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
  }, [projectId, cancelPendingCleanup]);

  useEffect(() => {
    return () => {
      if (cleanupTimerRef.current) {
        clearTimeout(cleanupTimerRef.current);
        cleanupTimerRef.current = null;
      }
    };
  }, []);

  const pollMutateRef = useRef(pollCloud.mutateAsync);
  pollMutateRef.current = pollCloud.mutateAsync;
  const pollInFlightRef = useRef(false);

  function navigateToSession(sessionId: string) {
    setOpen(false);
    void navigate({ to: '/sessions/$sessionId', params: { sessionId } });
  }

  async function handleOpenCoordinatorSession(
    waveId: string,
    opts?: { taskId?: string; streamId?: string },
  ) {
    setLocalError(null);
    try {
      const res = await openCoordinatorSession.mutateAsync({
        waveId,
        payload: {
          ...(opts?.taskId ? { taskId: opts.taskId } : {}),
          ...(opts?.streamId ? { streamId: opts.streamId } : {}),
        },
      });
      updateDraft(res.sessionId, (draft) => ({ ...draft, text: res.draftText }));
      if (!res.onParentBranch) {
        setActionNotice(
          t('branchWaves.coordination.notOnParentBranchHint', {
            current: res.currentBranch ?? 'detached HEAD',
            parent: res.parentBranch,
          }),
          waveId,
        );
      }
      navigateToSession(res.sessionId);
    } catch (error) {
      setLocalError(error instanceof Error ? error.message : String(error), waveId);
    }
  }

  async function handleStartParentSync(waveId: string, options: { reverifyAfterSync: boolean }) {
    setLocalError(null);
    try {
      await startParentSync.mutateAsync({
        waveId,
        payload: { pushRemote: true, reverifyAfterSync: options.reverifyAfterSync },
      });
    } catch (error) {
      setLocalError(error instanceof Error ? error.message : String(error), waveId);
    }
  }

  const handlePollCloud = useCallback(
    async (targetWaveId: string, captureThumbnails: boolean, silent = false) => {
      if (pollInFlightRef.current) return;
      pollInFlightRef.current = true;
      if (!silent) {
        setLocalError(null);
      }
      try {
        const res = await pollMutateRef.current({
          waveId: targetWaveId,
          payload: { captureThumbnails },
        });
        setThumbnailsByTask((prev) => {
          const next = { ...prev };
          for (const item of res.results) {
            if (item.thumbnailDataUrl) {
              next[item.taskId] = {
                waveId: targetWaveId,
                dataUrl: item.thumbnailDataUrl,
                polledAt: res.polledAt,
              };
            }
          }
          return next;
        });
        setPollFeedbackByTask((prev) => {
          const next = { ...prev };
          for (const item of res.results) {
            next[item.taskId] = {
              waveId: targetWaveId,
              message: item.message,
              pollErrorKind: item.pollErrorKind,
              polledAt: res.polledAt,
            };
          }
          return next;
        });
        if (!silent) {
          const paused = res.results.filter((r) => r.pollErrorKind === 'human_controlled').length;
          const failed = res.results.filter(
            (r) => Boolean(r.pollErrorKind) && r.pollErrorKind !== 'human_controlled',
          ).length;
          const approvals = res.results.filter(
            (r) => !r.pollErrorKind && r.status === 'needs_approval',
          ).length;
          const ready = res.results.filter(
            (r) => !r.pollErrorKind && r.status === 'ready_for_verify',
          ).length;
          const thumbs = res.results.filter((r) => Boolean(r.thumbnailDataUrl)).length;
          setActionNotice(
            captureThumbnails || paused > 0 || failed > 0
              ? t('branchWaves.pollSummaryDetailed', {
                  count: res.results.length,
                  thumbs,
                  approvals,
                  ready,
                  paused,
                  failed,
                })
              : t('branchWaves.pollSummary', {
                  count: res.results.length,
                  approvals,
                  ready,
                }),
            targetWaveId,
          );
        }
      } catch (error) {
        if (!silent) {
          setLocalError(error instanceof Error ? error.message : String(error), targetWaveId);
        }
      } finally {
        pollInFlightRef.current = false;
      }
    },
    [t],
  );

  async function handleSendFollowUp(waveId: string, taskId: string, branchName: string) {
    const draft = (followUpDrafts[taskId] ?? '').trim();
    if (!draft) return;
    setLocalError(null);
    setSendingFollowUpTaskId(taskId);
    try {
      const res = await sendFollowUp.mutateAsync({
        waveId,
        taskId,
        payload: { promptText: draft },
      });
      setFollowUpDrafts((prev) => ({ ...prev, [taskId]: '' }));
      setActionNotice(
        t('branchWaves.followUpSent', { branch: branchName, turn: res.turnCount }),
        waveId,
      );
    } catch (error) {
      setLocalError(error instanceof Error ? error.message : String(error), waveId);
    } finally {
      setSendingFollowUpTaskId((cur) => (cur === taskId ? null : cur));
    }
  }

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
    [createWave, projectId, t],
  );

  const handleCopyBranchName = useCallback(async (taskId: string, branchName: string) => {
    try {
      await navigator.clipboard.writeText(branchName);
      setCopiedBranchTaskId(taskId);
      window.setTimeout(() => {
        setCopiedBranchTaskId((prev) => (prev === taskId ? null : prev));
      }, 1500);
    } catch {
      // Clipboard unavailable; ignore silently.
    }
  }, []);

  return {
    updateDraftTask,
    addDraftTask,
    removeDraftTask,
    handleCreateWave,
    handleLaunchWaveCloud,
    getEffectiveSessionUrl,
    handleOpenCloudSession,
    handleTakeoverTab,
    handleReleaseAndResume,
    handleRemoteApproveLowRisk,
    handleFeedbackFailure,
    handleScanDocDiff,
    handleDispatchDocDelta,
    handleCloseTask,
    handleReopenTask,
    cancelPendingCleanup,
    scheduleCleanupMerged,
    navigateToSession,
    handleOpenCoordinatorSession,
    handleStartParentSync,
    handlePollCloud,
    handleSendFollowUp,
    handleCopyCommand,
    handleImportWaves,
    handleCopyBranchName,
  };
}

export type BranchWaveActions = ReturnType<typeof useBranchWaveActions>;
