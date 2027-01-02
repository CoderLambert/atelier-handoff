/**
 * @file 封装云端任务启动、会话跳转与锁定、人工接管/审批、失败回传、轮询与追问动作。
 * @implementation 记录发射前已有标签，回收空闲页，协调重新发射、人工接管与云端追问。协调单卡发射和波次队列。失败预填在原标签重试，不回收其他标签。
 * @updated 2027-01-02T14:51:46+08:00
 */
import { useCallback, useEffect, useRef } from 'react';
import { retryPrefillRequest } from '@/use-query/branch-orchestration/use-branch-launch-cloud';
import { retryablePrefillTab, type BranchTaskCard } from '@shared/branch-orchestration';
import {
  extractConcreteCloudSessionUrl,
  resolveCloudSessionNavigationTarget,
  selectIdleDefaultTabIds,
} from '@shared/desktop/browser';
import { CLOUD_SESSION_STATUS_I18N_KEY } from '@/app/browser/multi-slot-control-bar';
import { useCloudQueue, type UseWaveCloudActionsInput } from './use-cloud-queue';
export function useWaveCloudActions({
  projectId,
  state,
  bridge,
  onStatusChange,
  waveState,
}: UseWaveCloudActionsInput) {
  const {
    t,
    setOpen,
    activeWaveId,
    launchMode,
    setRemoteApprovingTaskId,
    setFeedbackSendingTaskId,
    setThumbnailsByTask,
    setPollFeedbackByTask,
    followUpDrafts,
    setFollowUpDrafts,
    setSendingFollowUpTaskId,
    setLocalError,
    setActionNotice,
    detailQuery,
    launchCloud,
    pollCloud,
    sendFollowUp,
    syncCloudSession,
    syncedSessionKeyRef,
    feedbackFailure,
    resolveApproval,
    detail,
  } = waveState;

  const queue = useCloudQueue({ projectId, state, bridge, waveState, onStatusChange });
  async function handleLaunchWaveCloud(taskIds: string[]) {
    if (queue.progress || launchCloud.isPending) return;
    if (!activeWaveId) return;
    setLocalError(null);
    const single =
      taskIds.length === 1 ? detail?.tasks.find((task) => task.id === taskIds[0]) : undefined;
    const retryId = single && retryablePrefillTab(single);
    const retryTab = state?.tabs.find((tab) => tab.id === retryId);
    if (single && retryTab) {
      if (retryTab.control || state?.busy || state?.transferring) {
        setLocalError(
          t('branchWaves.slot.retryFailed', { branch: single.branchName }),
          activeWaveId,
        );
        return;
      }
      setOpen(false);
      onStatusChange?.(t('cloudSessions.launchingStatus'));
      try {
        const response = await launchCloud.mutateAsync(
          retryPrefillRequest(
            activeWaveId,
            single.id,
            retryTab.id,
            single.updatedAt,
            state?.tabs.map((tab) => tab.id) ?? [],
          ),
        );
        onStatusChange?.(
          t(
            response.results[0]?.status === 'prefilled'
              ? 'branchWaves.slot.retried'
              : 'branchWaves.slot.retryFailed',
            { branch: single.branchName },
          ),
        );
      } catch {
        onStatusChange?.(t('branchWaves.slot.retryFailed', { branch: single.branchName }));
      }
      return;
    }
    const previousBoundIds = new Set(
      (detail?.tasks ?? [])
        .map((item) => item.cloudBinding?.tabId)
        .filter((id): id is string => Boolean(id)),
    );
    const controlledTabIds = new Set(
      (state?.tabs ?? []).filter((tab) => Boolean(tab.control)).map((tab) => tab.id),
    );
    const idleDefaultTabIds = selectIdleDefaultTabIds(state?.tabs ?? [], previousBoundIds);
    try {
      // Close the modal first so Electron re-attaches the native WebContentsView before CDP clicks.
      setOpen(false);
      onStatusChange?.(t('cloudSessions.launchingStatus'));
      await new Promise<void>((resolve) => {
        setTimeout(resolve, 250);
      });

      // Reclaim idle default tabs upfront so newly opened task tabs occupy live grid slots & tab quota cleanly.
      for (const idleTabId of idleDefaultTabIds) {
        try {
          await bridge.command(projectId, 'close-tab', idleTabId);
        } catch {
          // Non-fatal: idle default tab may already be closed.
        }
      }

      const res = await launchCloud.mutateAsync({
        waveId: activeWaveId,
        existingTabIds: state?.tabs.map((tab) => tab.id) ?? [],
        payload: {
          providerId: 'gemini-web',
          sessionKind: 'task',
          mode: launchMode,
          staggerMs: 2_000,
          ...(taskIds && taskIds.length > 0 ? { taskIds } : {}),
        },
      });
      const activeBoundIds = new Set(
        res.detail.tasks
          .map((item) => item.cloudBinding?.tabId)
          .filter((id): id is string => Boolean(id)),
      );
      const firstNewTabId = res.results.find((item) => Boolean(item.tabId))?.tabId;
      if (firstNewTabId) {
        try {
          await bridge.command(projectId, 'select-tab', firstNewTabId);
        } catch {
          // Non-fatal: tab may already be active.
        }
      }
      // Close superseded tabs from re-launched tasks (e.g. old fallback_clipboard/failed tabs replaced by fresh tabs).
      for (const oldTabId of previousBoundIds) {
        if (activeBoundIds.has(oldTabId) || controlledTabIds.has(oldTabId)) continue;
        try {
          await bridge.command(projectId, 'close-tab', oldTabId);
        } catch {
          // Non-fatal: superseded tab may already be closed.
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
  }, [detailQuery.data?.wave.id, detailQuery.data?.tasks, state?.tabs, syncedSessionKeyRef]);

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

  const pollMutateRef = useRef(pollCloud.mutateAsync);
  pollMutateRef.current = pollCloud.mutateAsync;
  const pollInFlightRef = useRef(false);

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
    [setActionNotice, setLocalError, setPollFeedbackByTask, setThumbnailsByTask, t],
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

  return {
    queue,
    handleLaunchWaveCloud,
    getEffectiveSessionUrl,
    handleOpenCloudSession,
    handleTakeoverTab,
    handleReleaseAndResume,
    handleRemoteApproveLowRisk,
    handleFeedbackFailure,
    handlePollCloud,
    handleSendFollowUp,
  };
}
