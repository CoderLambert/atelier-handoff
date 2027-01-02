/**
 * @file 集中管理分支编排工作台弹窗的本地状态、React Query 查询与变更句柄及派生视图集合。
 * @implementation 承接波次选择、聚焦目标滚动高亮、视图切换、确认态与全部变更 mutation 实例，供动作钩子与子面板消费。
 * @updated 2027-01-02T12:25:00+08:00
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from '@tanstack/react-router';
import type { BranchTaskStatus, PlanDesignDocDiffResponse } from '@shared/branch-orchestration';
import { BRANCH_TASK_STATUS_I18N_KEY } from '@/app/browser/multi-slot-control-bar';
import { useUiTranslation } from '@/i18n';
import {
  useBranchWaveDetail,
  useBranchWaves,
  useCleanupMergedTasks,
  useCloseBranchTask,
  useCreateBranchWave,
  useDeleteBranchWave,
  useDispatchDesignDocDelta,
  useFeedbackTaskFailure,
  useLaunchWaveCloudTasks,
  useMergeWave,
  useOpenBranchCoordinatorSession,
  usePlanDesignDocDiff,
  usePollWaveCloudTasks,
  usePreflightBranchWave,
  useSyncLocalParentBranch,
  useReopenBranchTask,
  useResolveCloudTaskApproval,
  useRollbackWaveMerge,
  useSendCloudTaskFollowUp,
  useStartBranchParentSync,
  useStartDryRunMergeWave,
  useStartVerifyBranchTask,
  useSyncCloudSession,
  useUpdateBranchTaskStatus,
} from '@/use-query/branch-orchestration/use-branch-orchestration';
import type { BranchWaveFocusTarget, DraftWaveTask } from './types';

export interface UseBranchWaveStateInput {
  projectId: string;
  controlledOpen?: boolean;
  onControlledOpenChange?: (open: boolean) => void;
  focusTarget?: BranchWaveFocusTarget | null;
  onFocusTargetHandled?: () => void;
}

export function useBranchWaveState({
  projectId,
  controlledOpen,
  onControlledOpenChange,
  focusTarget,
  onFocusTargetHandled,
}: UseBranchWaveStateInput) {
  const { t } = useUiTranslation('browser');
  const [uncontrolledOpen, setUncontrolledOpen] = useState(false);
  const open = controlledOpen ?? uncontrolledOpen;
  const setOpen = useCallback(
    (next: boolean) => {
      if (controlledOpen === undefined) {
        setUncontrolledOpen(next);
      }
      onControlledOpenChange?.(next);
    },
    [controlledOpen, onControlledOpenChange],
  );
  const [highlightedTaskId, setHighlightedTaskId] = useState<string | null>(null);
  const [selectedWaveId, setSelectedWaveId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [importing, setImporting] = useState(false);
  const [batchImporting, setBatchImporting] = useState(false);
  const [selectedBranchGroup, setSelectedBranchGroup] = useState<string | null>(null);
  const [copiedBranchTaskId, setCopiedBranchTaskId] = useState<string | null>(null);
  const [waveTitle, setWaveTitle] = useState('');
  const [parentBranch, setParentBranch] = useState('main');
  const [designDocPath, setDesignDocPath] = useState('');
  const [draftTasks, setDraftTasks] = useState<DraftWaveTask[]>([
    {
      id: 'draft-1',
      title: '',
      branchName: 'feat/branch-1',
      executor: 'cloud-web',
      exclusivePathsText: '',
      promptText: '',
    },
  ]);
  const [launchMode, setLaunchMode] = useState<'prefill' | 'auto-send'>('prefill');
  const [copiedCmd, setCopiedCmd] = useState(false);
  const [preflightWaveId, setPreflightWaveId] = useState<string | null>(null);
  const [inspectedLogStream, setInspectedLogStream] = useState<{
    streamId: string;
    title: string;
  } | null>(null);
  const [remoteApprovingTaskId, setRemoteApprovingTaskId] = useState<string | null>(null);
  const [feedbackSendingTaskId, setFeedbackSendingTaskId] = useState<string | null>(null);
  const [confirmCloseTaskId, setConfirmCloseTaskId] = useState<string | null>(null);
  const [docDiffPlan, setDocDiffPlan] = useState<{
    waveId: string;
    plan: PlanDesignDocDiffResponse;
  } | null>(null);
  const [docDeltaSelected, setDocDeltaSelected] = useState<Record<string, boolean>>({});
  const [docDeltaPrompts, setDocDeltaPrompts] = useState<Record<string, string>>({});
  const [pendingCleanup, setPendingCleanup] = useState<{
    waveId: string;
    taskIds: string[];
  } | null>(null);
  const cleanupTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const navigate = useNavigate();
  const [viewMode, setViewMode] = useState<'board' | 'monitor' | 'timeline'>('board');
  const [timelineTaskFilterId, setTimelineTaskFilterId] = useState<string | null>(null);
  const [thumbnailsByTask, setThumbnailsByTask] = useState<
    Record<string, { waveId: string; dataUrl: string; polledAt: string }>
  >({});
  const [pollFeedbackByTask, setPollFeedbackByTask] = useState<
    Record<string, { waveId: string; message: string; pollErrorKind?: string; polledAt: string }>
  >({});
  const [followUpDrafts, setFollowUpDrafts] = useState<Record<string, string>>({});
  const [sendingFollowUpTaskId, setSendingFollowUpTaskId] = useState<string | null>(null);
  const [pendingConfirm, setPendingConfirm] = useState<{
    waveId: string;
    kind: 'merge' | 'main' | 'rollback';
  } | null>(null);
  const [actionNoticeState, setActionNoticeState] = useState<{
    waveId: string;
    text: string;
  } | null>(null);
  const [localErrorState, setLocalErrorState] = useState<{
    waveId: string | null;
    text: string;
  } | null>(null);

  const setLocalError = useCallback((text: string | null, waveId: string | null = null) => {
    setLocalErrorState(text ? { waveId, text } : null);
  }, []);
  const setActionNotice = useCallback((text: string | null, waveId?: string) => {
    setActionNoticeState(text && waveId ? { waveId, text } : null);
  }, []);

  const wavesQuery = useBranchWaves(projectId, open);
  const waves = useMemo(() => wavesQuery.data?.waves ?? [], [wavesQuery.data?.waves]);
  const activeWaveId = selectedWaveId ?? waves[0]?.id ?? null;
  const detailQuery = useBranchWaveDetail(projectId, activeWaveId, open && !creating);

  const createWave = useCreateBranchWave(projectId);
  const deleteWave = useDeleteBranchWave(projectId);
  const preflight = usePreflightBranchWave(projectId);
  const syncLocalParent = useSyncLocalParentBranch(projectId);
  const launchCloud = useLaunchWaveCloudTasks(projectId);
  const startVerifyTask = useStartVerifyBranchTask(projectId);
  const updateTaskStatus = useUpdateBranchTaskStatus(projectId);
  const startDryRunMerge = useStartDryRunMergeWave(projectId);
  const mergeWave = useMergeWave(projectId);
  const rollbackMerge = useRollbackWaveMerge(projectId);
  const openCoordinatorSession = useOpenBranchCoordinatorSession(projectId);
  const startParentSync = useStartBranchParentSync(projectId);
  const pollCloud = usePollWaveCloudTasks(projectId);
  const sendFollowUp = useSendCloudTaskFollowUp(projectId);
  const syncCloudSession = useSyncCloudSession(projectId);
  const syncedSessionKeyRef = useRef<Set<string>>(new Set());
  const feedbackFailure = useFeedbackTaskFailure(projectId);
  const resolveApproval = useResolveCloudTaskApproval(projectId);
  const planDocDiff = usePlanDesignDocDiff(projectId);
  const dispatchDocDelta = useDispatchDesignDocDelta(projectId);
  const closeTask = useCloseBranchTask(projectId);
  const reopenTask = useReopenBranchTask(projectId);
  const cleanupMerged = useCleanupMergedTasks(projectId);

  useEffect(() => {
    if (selectedWaveId && !waves.some((w) => w.id === selectedWaveId)) {
      setSelectedWaveId(waves[0]?.id ?? null);
    }
  }, [selectedWaveId, waves]);

  function taskStatusLabel(status: BranchTaskStatus): string {
    return t(BRANCH_TASK_STATUS_I18N_KEY[status]);
  }

  const detail = detailQuery.data;
  const conflicts = detail?.conflicts ?? [];
  const syncPreflight =
    detail && syncLocalParent.data?.waveId === detail.wave.id
      ? syncLocalParent.data.preflight
      : undefined;
  const manualPreflight = preflight.isSuccess ? preflight.data : undefined;
  const preflightResult =
    preflightWaveId === detail?.wave.id
      ? syncPreflight && (!manualPreflight || syncLocalParent.submittedAt >= preflight.submittedAt)
        ? syncPreflight
        : (manualPreflight ?? syncPreflight)
      : undefined;
  const actionNotice =
    actionNoticeState && actionNoticeState.waveId === detail?.wave.id
      ? actionNoticeState.text
      : null;
  const localError =
    localErrorState &&
    (localErrorState.waveId === null || localErrorState.waveId === detail?.wave.id)
      ? localErrorState.text
      : null;
  const activeConfirm =
    pendingConfirm && pendingConfirm.waveId === detail?.wave.id ? pendingConfirm.kind : null;
  const isWaveDryRunning = detail?.latestDryRun?.status === 'running' || startDryRunMerge.isPending;
  const isGitActionPending = isWaveDryRunning || mergeWave.isPending || rollbackMerge.isPending;
  const verifiedTasks = (detail?.tasks ?? []).filter((task) => task.status === 'verified');
  const mergedTasks = (detail?.tasks ?? []).filter((task) => task.status === 'merged');
  const softHiddenTaskIds = new Set(
    pendingCleanup && pendingCleanup.waveId === detail?.wave.id ? pendingCleanup.taskIds : [],
  );
  const activeDocDiffPlan =
    docDiffPlan && docDiffPlan.waveId === detail?.wave.id ? docDiffPlan.plan : null;
  const eligibleCloudTasks = (detail?.tasks ?? []).filter(
    (task) =>
      task.executor === 'cloud-web' &&
      (task.status === 'draft' ||
        task.status === 'failed' ||
        task.status === 'fallback_clipboard' ||
        task.status === 'needs_human_auth'),
  );
  const boundCloudTasks = (detail?.tasks ?? []).filter(
    (task) => task.executor === 'cloud-web' && Boolean(task.cloudBinding?.tabId),
  );
  useEffect(() => {
    if (!open || !focusTarget) return;
    setCreating(false);
    setViewMode('board');
    setSelectedWaveId(focusTarget.waveId);
    setHighlightedTaskId(focusTarget.taskId);
  }, [open, focusTarget]);

  useEffect(() => {
    if (!open || !focusTarget || !detail) return;
    if (detail.wave.id !== focusTarget.waveId) return;
    if (!detail.tasks.some((task) => task.id === focusTarget.taskId)) return;
    const raf = requestAnimationFrame(() => {
      const card = document.querySelector<HTMLElement>(
        `[data-branch-wave-task-id="${CSS.escape(focusTarget.taskId)}"]`,
      );
      card?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      onFocusTargetHandled?.();
    });
    const clearHighlight = setTimeout(() => {
      setHighlightedTaskId((current) => (current === focusTarget.taskId ? null : current));
    }, 2_600);
    return () => {
      cancelAnimationFrame(raf);
      clearTimeout(clearHighlight);
    };
  }, [open, focusTarget, detail, onFocusTargetHandled]);

  return {
    t,
    open,
    setOpen,
    highlightedTaskId,
    setHighlightedTaskId,
    selectedWaveId,
    setSelectedWaveId,
    creating,
    setCreating,
    importing,
    setImporting,
    batchImporting,
    setBatchImporting,
    selectedBranchGroup,
    setSelectedBranchGroup,
    copiedBranchTaskId,
    setCopiedBranchTaskId,
    waveTitle,
    setWaveTitle,
    parentBranch,
    setParentBranch,
    designDocPath,
    setDesignDocPath,
    draftTasks,
    setDraftTasks,
    launchMode,
    setLaunchMode,
    copiedCmd,
    setCopiedCmd,
    preflightWaveId,
    setPreflightWaveId,
    inspectedLogStream,
    setInspectedLogStream,
    remoteApprovingTaskId,
    setRemoteApprovingTaskId,
    feedbackSendingTaskId,
    setFeedbackSendingTaskId,
    confirmCloseTaskId,
    setConfirmCloseTaskId,
    docDiffPlan,
    setDocDiffPlan,
    docDeltaSelected,
    setDocDeltaSelected,
    docDeltaPrompts,
    setDocDeltaPrompts,
    pendingCleanup,
    setPendingCleanup,
    cleanupTimerRef,
    navigate,
    viewMode,
    setViewMode,
    timelineTaskFilterId,
    setTimelineTaskFilterId,
    thumbnailsByTask,
    setThumbnailsByTask,
    pollFeedbackByTask,
    setPollFeedbackByTask,
    followUpDrafts,
    setFollowUpDrafts,
    sendingFollowUpTaskId,
    setSendingFollowUpTaskId,
    pendingConfirm,
    setPendingConfirm,
    setLocalError,
    setActionNotice,
    waves,
    activeWaveId,
    detailQuery,
    createWave,
    deleteWave,
    preflight,
    syncLocalParent,
    launchCloud,
    startVerifyTask,
    updateTaskStatus,
    startDryRunMerge,
    mergeWave,
    rollbackMerge,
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
    taskStatusLabel,
    detail,
    conflicts,
    preflightResult,
    actionNotice,
    localError,
    activeConfirm,
    isWaveDryRunning,
    isGitActionPending,
    verifiedTasks,
    mergedTasks,
    softHiddenTaskIds,
    activeDocDiffPlan,
    eligibleCloudTasks,
    boundCloudTasks,
  };
}

export type BranchWaveState = ReturnType<typeof useBranchWaveState>;
