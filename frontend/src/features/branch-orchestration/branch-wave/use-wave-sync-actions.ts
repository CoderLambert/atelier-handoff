/**
 * @file 封装设计文档差异扫描下发、父分支同步与协调会话跳转操作。
 * @implementation 从 use-branch-wave-actions 拆分出的同步与协调动作域 hook。
 * @updated 2026-12-27T04:03:00-06:00
 */
import { updateDraft } from '@/app/drafts';
import type { BranchWaveState } from './use-branch-wave-state';

export interface UseWaveSyncActionsInput {
  waveState: BranchWaveState;
}

export function useWaveSyncActions({ waveState }: UseWaveSyncActionsInput) {
  const {
    t,
    setOpen,
    docDiffPlan,
    setDocDiffPlan,
    docDeltaSelected,
    setDocDeltaSelected,
    docDeltaPrompts,
    setDocDeltaPrompts,
    navigate,
    setLocalError,
    setActionNotice,
    openCoordinatorSession,
    startParentSync,
    planDocDiff,
    dispatchDocDelta,
  } = waveState;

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

  return {
    handleScanDocDiff,
    handleDispatchDocDelta,
    navigateToSession,
    handleOpenCoordinatorSession,
    handleStartParentSync,
  };
}
