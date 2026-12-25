/**
 * @file 提供内置浏览器工作区中的并行分支编排波次看板对话框。
 * @implementation 采用 Operate 紧凑界面模式与 @components/ui 共享原语，提供波次创建、exclusivePaths 冲突横幅、Git Preflight 校验与修复命令复制、分支任务卡状态管理及云端批量发射。
 * @updated 2026-12-25T10:15:00-08:00
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Copy,
  ExternalLink,
  Eye,
  Check,
  FileDiff,
  FileJson,
  GitBranch,
  GitMerge,
  Hand,
  Plus,
  Radio,
  RefreshCw,
  RotateCcw,
  Send,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { Badge } from '@components/ui/badge';
import { Button } from '@components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@components/ui/dialog';
import { EmptyState } from '@components/ui/empty-state';
import { Input } from '@components/ui/input';
import { Textarea } from '@components/ui/textarea';
import {
  groupTasksByBranch,
  parseBranchNameGroup,
  type BranchTaskCard,
  type BranchTaskStatus,
  type ExecutorKind,
  type ParsedImportWave,
  type PlanDesignDocDiffResponse,
  type VerificationCommandResult,
} from '@shared/branch-orchestration';
import {
  extractCloudSessionShortId,
  extractConcreteCloudSessionUrl,
  resolveCloudSessionNavigationTarget,
  selectIdleDefaultTabIds,
  type DesktopBrowserBridge,
  type DesktopBrowserState,
} from '@shared/desktop/browser';
import { useUiTranslation } from '@/i18n';
import {
  useBranchWaveDetail,
  useBranchWaves,
  useCleanupMergedTasks,
  useCloseBranchTask,
  useCreateBranchWave,
  useDeleteBranchWave,
  useDispatchDesignDocDelta,
  useDryRunMergeWave,
  useFeedbackTaskFailure,
  useLaunchWaveCloudTasks,
  useMergeWave,
  usePlanDesignDocDiff,
  usePollWaveCloudTasks,
  usePreflightBranchWave,
  useReopenBranchTask,
  useResolveCloudTaskApproval,
  useRollbackWaveMerge,
  useSendCloudTaskFollowUp,
  useSyncCloudSession,
  useUpdateBranchTaskStatus,
  useVerifyBranchTask,
} from '@/use-query/browser/use-branch-orchestration';
import { formatAttentionBadge } from './multi-slot-control-bar';
import {
  BRANCH_TASK_STATUS_I18N_KEY,
  CLOUD_SESSION_STATUS_I18N_KEY,
} from './multi-slot-control-bar';
import { BranchWaveJsonImportPanel } from './branch-wave-json-import';
import { SegmentedRadioGroup } from './segmented-radio-group';

interface DraftWaveTask {
  readonly id: string;
  title: string;
  branchName: string;
  executor: ExecutorKind;
  exclusivePathsText: string;
  promptText: string;
}

function splitPaths(raw: string): string[] {
  return raw
    .split(/[,\n]/)
    .map((entry) => entry.trim())
    .filter(Boolean);
}

export interface BranchWaveFocusTarget {
  readonly waveId: string;
  readonly taskId: string;
}

export function BranchWaveDialog({
  projectId,
  state,
  bridge,
  onStatusChange,
  open: controlledOpen,
  onOpenChange: onControlledOpenChange,
  focusTarget,
  onFocusTargetHandled,
  attentionCount = 0,
}: {
  projectId: string;
  state?: DesktopBrowserState;
  bridge: DesktopBrowserBridge;
  onStatusChange?: (message: string | null) => void;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  focusTarget?: BranchWaveFocusTarget | null;
  onFocusTargetHandled?: () => void;
  attentionCount?: number;
}) {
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
  const [dryRunWaveId, setDryRunWaveId] = useState<string | null>(null);
  const [verifyingTask, setVerifyingTask] = useState<{ waveId: string; taskId: string } | null>(
    null,
  );
  const [verifyResultsByTask, setVerifyResultsByTask] = useState<
    Record<
      string,
      {
        waveId: string;
        lockfileChanged: boolean;
        commandResults: VerificationCommandResult[];
        outOfScopeFiles: string[];
        failedCommand?: { command: string; exitCode: number; output: string };
      }
    >
  >({});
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
  const [viewMode, setViewMode] = useState<'board' | 'monitor'>('board');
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
    kind: 'merge' | 'rollback';
  } | null>(null);
  const [actionNoticeState, setActionNoticeState] = useState<{
    waveId: string;
    text: string;
  } | null>(null);
  const [localErrorState, setLocalErrorState] = useState<{
    waveId: string | null;
    text: string;
  } | null>(null);

  const setLocalError = (text: string | null, waveId: string | null = null) => {
    setLocalErrorState(text ? { waveId, text } : null);
  };
  const setActionNotice = (text: string | null, waveId?: string) => {
    setActionNoticeState(text && waveId ? { waveId, text } : null);
  };

  const wavesQuery = useBranchWaves(projectId, open);
  const waves = wavesQuery.data?.waves ?? [];
  const activeWaveId = selectedWaveId ?? waves[0]?.id ?? null;
  const detailQuery = useBranchWaveDetail(projectId, activeWaveId, open && !creating);

  const createWave = useCreateBranchWave(projectId);
  const deleteWave = useDeleteBranchWave(projectId);
  const preflight = usePreflightBranchWave(projectId);
  const launchCloud = useLaunchWaveCloudTasks(projectId);
  const verifyTask = useVerifyBranchTask(projectId);
  const updateTaskStatus = useUpdateBranchTaskStatus(projectId);
  const dryRunMerge = useDryRunMergeWave(projectId);
  const mergeWave = useMergeWave(projectId);
  const rollbackMerge = useRollbackWaveMerge(projectId);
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

  function renderRemoteGitBadge(task: BranchTaskCard) {
    const gitState = task.gitState;
    if (gitState?.remoteBranchExists || gitState?.latestCommit) {
      const sha = gitState.latestCommit ? gitState.latestCommit.slice(0, 7) : '—';
      const count = gitState.aheadOfParent;
      return (
        <Badge
          variant={count > 0 ? 'secondary' : 'outline'}
          className="font-mono tabular-nums text-[11px] whitespace-nowrap shrink-0"
          title={
            gitState.lastFetchedAt
              ? `${task.branchName} @ ${gitState.lastFetchedAt}`
              : task.branchName
          }
        >
          <GitBranch className="h-3 w-3 mr-1" aria-hidden="true" />
          {count > 0
            ? t('branchWaves.gitRemoteCreatedCommits', { count, sha })
            : t('branchWaves.gitRemoteCreatedZero', { sha })}
        </Badge>
      );
    }
    if (gitState?.remoteBranchExists === false) {
      return (
        <Badge
          variant="outline"
          className="text-[11px] text-muted-foreground whitespace-nowrap shrink-0"
        >
          <GitBranch className="h-3 w-3 mr-1" aria-hidden="true" />
          {t('branchWaves.gitRemoteMissing')}
        </Badge>
      );
    }
    if (task.status !== 'draft') {
      return (
        <Badge
          variant="outline"
          className="text-[11px] text-muted-foreground whitespace-nowrap shrink-0"
        >
          {t('branchWaves.gitRemoteUnchecked')}
        </Badge>
      );
    }
    return null;
  }

  function renderSessionJumpBadge(task: BranchTaskCard) {
    const sessionUrl = getEffectiveSessionUrl(task);
    const shortId = extractCloudSessionShortId(sessionUrl);
    if (!sessionUrl || !shortId) return null;
    return (
      <Button
        type="button"
        size="xs"
        variant="outline"
        className="h-5 px-1.5 font-mono text-[11px] whitespace-nowrap shrink-0"
        title={sessionUrl}
        onClick={() => void handleOpenCloudSession(task)}
      >
        <ExternalLink className="h-2.5 w-2.5 mr-1" aria-hidden="true" />
        {t('branchWaves.sessionBadge', { id: shortId })}
      </Button>
    );
  }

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
      dryRunMerge.reset();
      setPreflightWaveId(null);
      setDryRunWaveId(null);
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
    const verifyRes = verifyResultsByTask[taskId];
    setLocalError(null);
    setFeedbackSendingTaskId(taskId);
    try {
      const res = await feedbackFailure.mutateAsync({
        waveId,
        taskId,
        payload: {
          commandResults: verifyRes?.commandResults ?? [],
          outOfScopeFiles: verifyRes?.outOfScopeFiles ?? [],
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

  const detail = detailQuery.data;
  const conflicts = detail?.conflicts ?? [];
  const preflightResult = preflightWaveId === detail?.wave.id ? preflight.data : undefined;
  const dryRunResult = dryRunWaveId === detail?.wave.id ? dryRunMerge.data : undefined;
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
  const isGitActionPending =
    verifyTask.isPending || dryRunMerge.isPending || mergeWave.isPending || rollbackMerge.isPending;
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

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button
          type="button"
          size="icon-xs"
          variant="ghost"
          className="desktop-browser-icon desktop-browser-branch-trigger"
          aria-label={
            attentionCount > 0
              ? t('branchWaves.triggerAttention', { count: attentionCount })
              : t('branchWaves.trigger')
          }
          title={
            attentionCount > 0
              ? t('branchWaves.triggerAttention', { count: attentionCount })
              : t('branchWaves.trigger')
          }
        >
          <GitBranch data-icon="inline-start" aria-hidden="true" />
          {formatAttentionBadge(attentionCount) ? (
            <span className="desktop-browser-branch-badge" aria-hidden="true">
              {formatAttentionBadge(attentionCount)}
            </span>
          ) : null}
        </Button>
      </DialogTrigger>
      <DialogContent className="branch-wave-workbench-dialog overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{t('branchWaves.title')}</DialogTitle>
          <DialogDescription>{t('branchWaves.description')}</DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
            <div className="flex flex-wrap items-center gap-1.5 min-w-0">
              {waves.map((wave) => {
                const selected = !creating && !importing && wave.id === activeWaveId;
                return (
                  <Button
                    key={wave.id}
                    type="button"
                    size="xs"
                    variant={selected ? 'secondary' : 'outline'}
                    className="whitespace-nowrap shrink-0"
                    onClick={() => {
                      setCreating(false);
                      setImporting(false);
                      setSelectedBranchGroup(null);
                      setSelectedWaveId(wave.id);
                      setLocalError(null);
                      preflight.reset();
                      dryRunMerge.reset();
                      setPreflightWaveId(null);
                      setDryRunWaveId(null);
                      setPendingConfirm(null);
                      setConfirmCloseTaskId(null);
                      setActionNotice(null);
                      setCopiedCmd(false);
                    }}
                  >
                    {wave.title}
                  </Button>
                );
              })}
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <Button
                type="button"
                size="xs"
                variant={importing ? 'secondary' : 'outline'}
                onClick={() => {
                  setImporting((prev) => !prev);
                  setCreating(false);
                  setLocalError(null);
                }}
              >
                <FileJson className="h-3.5 w-3.5 mr-1" aria-hidden="true" />
                {t('branchWaves.importJsonButton')}
              </Button>
              <Button
                type="button"
                size="xs"
                variant={creating ? 'secondary' : 'outline'}
                onClick={() => {
                  setCreating((prev) => !prev);
                  setImporting(false);
                  setLocalError(null);
                }}
              >
                <Plus className="h-3.5 w-3.5 mr-1" aria-hidden="true" />
                {t('branchWaves.newWave')}
              </Button>
            </div>
          </div>

          {localError ? (
            <p className="text-xs text-destructive" role="alert">
              {localError}
            </p>
          ) : null}

          {importing ? (
            <BranchWaveJsonImportPanel
              defaultParentBranch={detail?.wave.parentBranch ?? parentBranch}
              isSubmitting={batchImporting || createWave.isPending}
              onCancel={() => {
                setImporting(false);
                setLocalError(null);
              }}
              onImportWaves={handleImportWaves}
            />
          ) : creating ? (
            <div className="space-y-3 rounded-md border border-border p-3 bg-muted/20">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                <div className="space-y-1">
                  <label className="text-xs font-medium text-muted-foreground" htmlFor="wave-title">
                    {t('branchWaves.waveTitleLabel')}
                  </label>
                  <Input
                    id="wave-title"
                    value={waveTitle}
                    onChange={(e) => setWaveTitle(e.target.value)}
                    placeholder={t('branchWaves.waveTitlePlaceholder')}
                    disabled={createWave.isPending}
                  />
                </div>
                <div className="space-y-1">
                  <label
                    className="text-xs font-medium text-muted-foreground"
                    htmlFor="wave-parent-branch"
                  >
                    {t('branchWaves.parentBranchLabel')}
                  </label>
                  <Input
                    id="wave-parent-branch"
                    value={parentBranch}
                    onChange={(e) => setParentBranch(e.target.value)}
                    placeholder={t('branchWaves.parentBranchPlaceholder')}
                    spellCheck={false}
                    disabled={createWave.isPending}
                  />
                </div>
              </div>
              <div className="space-y-1">
                <label
                  className="text-xs font-medium text-muted-foreground"
                  htmlFor="wave-design-doc-path"
                >
                  {t('branchWaves.designDocPathLabel')}
                </label>
                <Input
                  id="wave-design-doc-path"
                  value={designDocPath}
                  onChange={(e) => setDesignDocPath(e.target.value)}
                  placeholder={t('branchWaves.designDocPathPlaceholder')}
                  spellCheck={false}
                  disabled={createWave.isPending}
                />
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-muted-foreground tabular-nums">
                    {t('cloudSessions.tasksHeading', { count: draftTasks.length })}
                  </span>
                  <Button
                    type="button"
                    size="xs"
                    variant="outline"
                    disabled={createWave.isPending || draftTasks.length >= 6}
                    onClick={addDraftTask}
                  >
                    <Plus className="h-3.5 w-3.5 mr-1" aria-hidden="true" />
                    {t('cloudSessions.addTask')}
                  </Button>
                </div>

                {draftTasks.map((task, idx) => (
                  <div
                    key={task.id}
                    className="rounded-md border border-border p-2.5 space-y-2 bg-background"
                  >
                    <div className="grid grid-cols-1 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] gap-2 items-center">
                      <Input
                        value={task.title}
                        onChange={(e) => updateDraftTask(task.id, { title: e.target.value })}
                        placeholder={t('branchWaves.taskTitlePlaceholder')}
                        disabled={createWave.isPending}
                      />
                      <Input
                        value={task.branchName}
                        onChange={(e) => updateDraftTask(task.id, { branchName: e.target.value })}
                        placeholder={t('cloudSessions.branchPlaceholder', { index: idx + 1 })}
                        spellCheck={false}
                        disabled={createWave.isPending}
                      />
                      {draftTasks.length > 1 ? (
                        <Button
                          type="button"
                          size="icon-xs"
                          variant="ghost"
                          aria-label={t('cloudSessions.removeTask')}
                          onClick={() => removeDraftTask(task.id)}
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        </Button>
                      ) : null}
                    </div>
                    <SegmentedRadioGroup
                      ariaLabel={t('branchWaves.executorLabel')}
                      size="xs"
                      value={task.executor}
                      disabled={createWave.isPending}
                      options={[
                        { value: 'cloud-web', label: t('branchWaves.executor.cloud') },
                        { value: 'local-worktree', label: t('branchWaves.executor.local') },
                      ]}
                      onChange={(executor) => updateDraftTask(task.id, { executor })}
                    />
                    <Input
                      value={task.exclusivePathsText}
                      onChange={(e) =>
                        updateDraftTask(task.id, { exclusivePathsText: e.target.value })
                      }
                      placeholder={t('branchWaves.exclusivePathsPlaceholder')}
                      spellCheck={false}
                      disabled={createWave.isPending}
                    />
                    <Textarea
                      rows={2}
                      value={task.promptText}
                      onChange={(e) => updateDraftTask(task.id, { promptText: e.target.value })}
                      placeholder={t('cloudSessions.promptPlaceholder')}
                      disabled={createWave.isPending}
                    />
                  </div>
                ))}
              </div>

              <div className="flex justify-end gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={createWave.isPending}
                  onClick={() => setCreating(false)}
                >
                  {t('branchWaves.cancel')}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  disabled={createWave.isPending}
                  onClick={() => void handleCreateWave()}
                >
                  {createWave.isPending
                    ? t('branchWaves.creatingWave')
                    : t('branchWaves.createWave')}
                </Button>
              </div>
            </div>
          ) : !detail ? (
            <EmptyState
              title={t('branchWaves.emptyTitle')}
              description={t('branchWaves.emptyDescription')}
              action={
                <div className="flex flex-wrap items-center justify-center gap-2">
                  <Button
                    type="button"
                    size="sm"
                    onClick={() => {
                      setImporting(false);
                      setCreating(true);
                    }}
                  >
                    <Plus className="h-3.5 w-3.5 mr-1" aria-hidden="true" />
                    {t('branchWaves.newWave')}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      setCreating(false);
                      setImporting(true);
                    }}
                  >
                    <FileJson className="h-3.5 w-3.5 mr-1" aria-hidden="true" />
                    {t('branchWaves.importJsonButton')}
                  </Button>
                </div>
              }
            />
          ) : (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border p-3 bg-muted/20">
                <div className="flex flex-wrap items-center gap-2 min-w-0">
                  <span className="text-sm font-semibold">{detail.wave.title}</span>
                  <Badge variant="outline" className="font-mono whitespace-nowrap shrink-0">
                    {detail.wave.parentBranch}
                  </Badge>
                  <Badge
                    variant="secondary"
                    className="font-mono tabular-nums whitespace-nowrap shrink-0"
                  >
                    {t('branchWaves.baseCommit', { sha: detail.wave.baseCommit.slice(0, 8) })}
                  </Badge>
                  {detail.wave.checkpointCommit ? (
                    <Badge
                      variant="outline"
                      className="font-mono tabular-nums whitespace-nowrap shrink-0"
                    >
                      {t('branchWaves.checkpointCommit', {
                        sha: detail.wave.checkpointCommit.slice(0, 8),
                      })}
                    </Badge>
                  ) : null}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <SegmentedRadioGroup
                    ariaLabel={t('branchWaves.viewModeLabel')}
                    size="xs"
                    value={viewMode}
                    options={[
                      { value: 'board', label: t('branchWaves.viewMode.board') },
                      { value: 'monitor', label: t('branchWaves.viewMode.monitor') },
                    ]}
                    onChange={setViewMode}
                  />
                  {boundCloudTasks.length > 0 ? (
                    <>
                      <Button
                        type="button"
                        size="xs"
                        variant="outline"
                        disabled={pollCloud.isPending || isGitActionPending}
                        onClick={() =>
                          void handlePollCloud(detail.wave.id, viewMode === 'monitor', false)
                        }
                      >
                        <Eye className="h-3 w-3 mr-1" aria-hidden="true" />
                        {pollCloud.isPending
                          ? t('branchWaves.pollingCloud')
                          : t('branchWaves.pollCloudNow')}
                      </Button>
                      <Badge variant="outline" className="gap-1 whitespace-nowrap shrink-0">
                        <Radio className="h-3 w-3" aria-hidden="true" />
                        {t('branchWaves.backgroundAutoScheduled')}
                      </Badge>
                    </>
                  ) : null}
                  {detail.wave.designDocPath ? (
                    <Button
                      type="button"
                      size="xs"
                      variant="outline"
                      disabled={planDocDiff.isPending || isGitActionPending}
                      onClick={() => void handleScanDocDiff(detail.wave.id)}
                    >
                      <FileDiff className="h-3 w-3 mr-1" aria-hidden="true" />
                      {planDocDiff.isPending
                        ? t('branchWaves.scanningDocDiff')
                        : t('branchWaves.scanDocDiff')}
                    </Button>
                  ) : null}
                  {mergedTasks.length > 0 && softHiddenTaskIds.size === 0 ? (
                    <Button
                      type="button"
                      size="xs"
                      variant="outline"
                      disabled={cleanupMerged.isPending || isGitActionPending}
                      onClick={() =>
                        scheduleCleanupMerged(
                          detail.wave.id,
                          mergedTasks.map((item) => item.id),
                        )
                      }
                    >
                      <Trash2 className="h-3 w-3 mr-1" aria-hidden="true" />
                      {t('branchWaves.cleanupMerged', { count: mergedTasks.length })}
                    </Button>
                  ) : null}
                  <Button
                    type="button"
                    size="xs"
                    variant="outline"
                    disabled={preflight.isPending}
                    onClick={() => {
                      setLocalError(null);
                      setCopiedCmd(false);
                      const targetWaveId = detail.wave.id;
                      setPreflightWaveId(targetWaveId);
                      void preflight.mutateAsync(targetWaveId).catch((err) => {
                        setLocalError(
                          err instanceof Error ? err.message : String(err),
                          targetWaveId,
                        );
                      });
                    }}
                  >
                    <RefreshCw className="h-3 w-3 mr-1" aria-hidden="true" />
                    {preflight.isPending
                      ? t('branchWaves.preflightChecking')
                      : t('branchWaves.runPreflight')}
                  </Button>
                  <Button
                    type="button"
                    size="xs"
                    variant="outline"
                    disabled={isGitActionPending || verifiedTasks.length === 0}
                    onClick={() => {
                      setLocalError(null);
                      setActionNotice(null);
                      setPendingConfirm(null);
                      const targetWaveId = detail.wave.id;
                      setDryRunWaveId(targetWaveId);
                      void dryRunMerge.mutateAsync({ waveId: targetWaveId }).catch((err) => {
                        setLocalError(
                          err instanceof Error ? err.message : String(err),
                          targetWaveId,
                        );
                      });
                    }}
                  >
                    <GitMerge className="h-3 w-3 mr-1" aria-hidden="true" />
                    {dryRunMerge.isPending
                      ? t('branchWaves.dryRunningMerge')
                      : t('branchWaves.dryRunMerge')}
                  </Button>
                  {detail.wave.checkpointCommit ? (
                    <Button
                      type="button"
                      size="xs"
                      variant={activeConfirm === 'rollback' ? 'secondary' : 'outline'}
                      disabled={isGitActionPending}
                      onClick={() => {
                        setLocalError(null);
                        setPendingConfirm((cur) =>
                          cur?.waveId === detail.wave.id && cur.kind === 'rollback'
                            ? null
                            : { waveId: detail.wave.id, kind: 'rollback' },
                        );
                      }}
                    >
                      <RotateCcw className="h-3 w-3 mr-1" aria-hidden="true" />
                      {rollbackMerge.isPending
                        ? t('branchWaves.rollingBackMerge')
                        : t('branchWaves.rollbackMerge')}
                    </Button>
                  ) : null}
                  <Button
                    type="button"
                    size="xs"
                    variant="ghost"
                    aria-label={t('branchWaves.deleteWave')}
                    disabled={deleteWave.isPending || isGitActionPending}
                    onClick={() => {
                      setLocalError(null);
                      preflight.reset();
                      dryRunMerge.reset();
                      setPreflightWaveId(null);
                      setDryRunWaveId(null);
                      setPendingConfirm(null);
                      setActionNotice(null);
                      setCopiedCmd(false);
                      void deleteWave.mutateAsync(detail.wave.id).catch((err) => {
                        setLocalError(err instanceof Error ? err.message : String(err));
                      });
                    }}
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  </Button>
                </div>
              </div>

              {activeConfirm === 'rollback' ? (
                <div
                  className="rounded-md border border-border bg-muted/25 p-2.5 text-xs flex flex-wrap items-center justify-between gap-2"
                  role="region"
                  aria-live="polite"
                >
                  <span className="text-foreground">
                    {t('branchWaves.confirmRollbackPrompt', {
                      sha: (detail.wave.checkpointCommit ?? '').slice(0, 8),
                    })}
                  </span>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <Button
                      type="button"
                      size="xs"
                      variant="ghost"
                      disabled={isGitActionPending}
                      onClick={() => setPendingConfirm(null)}
                    >
                      {t('branchWaves.cancelAction')}
                    </Button>
                    <Button
                      type="button"
                      size="xs"
                      variant="destructive"
                      disabled={isGitActionPending}
                      onClick={() => {
                        const targetWaveId = detail.wave.id;
                        setPendingConfirm(null);
                        setLocalError(null);
                        setActionNotice(null);
                        void rollbackMerge
                          .mutateAsync({ waveId: targetWaveId, payload: { strategy: 'revert' } })
                          .then((res) => {
                            setActionNotice(
                              t('branchWaves.rollbackSuccess', {
                                count: res.revertedCommits.length,
                              }),
                              targetWaveId,
                            );
                          })
                          .catch((err) => {
                            setLocalError(
                              err instanceof Error ? err.message : String(err),
                              targetWaveId,
                            );
                          });
                      }}
                    >
                      {t('branchWaves.confirmRollbackAction')}
                    </Button>
                  </div>
                </div>
              ) : null}

              {preflightResult ? (
                <div className="rounded-md border border-border p-2.5 text-xs flex flex-wrap items-center justify-between gap-2 bg-muted/15">
                  <div className="flex items-center gap-2 min-w-0">
                    {preflightResult.ok ? (
                      <CheckCircle2
                        className="h-4 w-4 shrink-0 text-foreground"
                        aria-hidden="true"
                      />
                    ) : (
                      <AlertTriangle
                        className="h-4 w-4 shrink-0 text-destructive"
                        aria-hidden="true"
                      />
                    )}
                    <span className={preflightResult.ok ? 'text-foreground' : 'text-destructive'}>
                      {preflightResult.ok
                        ? t('branchWaves.preflightOk', { ref: preflightResult.remoteRef })
                        : t('branchWaves.preflightBlocked', {
                            message: preflightResult.issues[0]?.message ?? '',
                          })}
                    </span>
                  </div>
                  {preflightResult.issues[0]?.suggestedCommand ? (
                    <Button
                      type="button"
                      size="xs"
                      variant="outline"
                      onClick={() => {
                        const cmd = preflightResult.issues[0]?.suggestedCommand;
                        if (cmd) void handleCopyCommand(cmd);
                      }}
                    >
                      <Copy className="h-3 w-3 mr-1" aria-hidden="true" />
                      {copiedCmd ? t('branchWaves.copiedCommand') : t('branchWaves.copyCommand')}
                    </Button>
                  ) : null}
                </div>
              ) : null}

              {actionNotice ? (
                <div className="rounded-md border border-border bg-muted/20 p-2.5 text-xs flex items-center gap-2 text-foreground">
                  <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>{actionNotice}</span>
                </div>
              ) : null}

              {dryRunResult ? (
                <div className="rounded-md border border-border p-2.5 text-xs space-y-1.5 bg-muted/15">
                  <div className="flex items-center gap-2">
                    {dryRunResult.ok ? (
                      <CheckCircle2
                        className="h-4 w-4 shrink-0 text-foreground"
                        aria-hidden="true"
                      />
                    ) : (
                      <AlertTriangle
                        className="h-4 w-4 shrink-0 text-destructive"
                        aria-hidden="true"
                      />
                    )}
                    <span className={dryRunResult.ok ? 'text-foreground' : 'text-destructive'}>
                      {dryRunResult.ok
                        ? t('branchWaves.dryRunOk', {
                            count: dryRunResult.entries.length,
                            branch: dryRunResult.parentBranch,
                          })
                        : t('branchWaves.dryRunConflict', {
                            branch: dryRunResult.parentBranch,
                          })}
                    </span>
                  </div>
                  {!dryRunResult.ok ? (
                    <ul className="space-y-1 pl-5 list-disc font-mono text-foreground">
                      {dryRunResult.entries
                        .filter((entry) => !entry.ok)
                        .map((entry) => (
                          <li key={entry.taskId}>
                            {entry.branchName}: {entry.conflictedFiles.join(', ') || entry.message}
                          </li>
                        ))}
                    </ul>
                  ) : null}
                </div>
              ) : null}

              {conflicts.length > 0 ? (
                <div
                  className="rounded-md border border-destructive/50 bg-destructive/10 p-3 text-xs space-y-1.5"
                  role="alert"
                >
                  <div className="flex items-center gap-1.5 font-medium text-destructive">
                    <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span>{t('branchWaves.conflictBanner', { count: conflicts.length })}</span>
                  </div>
                  <ul className="space-y-1 pl-5 list-disc text-foreground">
                    {conflicts.map((conflict, idx) => (
                      <li
                        key={`${conflict.taskAId}-${conflict.taskBId}-${idx}`}
                        className="font-mono"
                      >
                        {conflict.taskAId} ({conflict.patternA}) ↔ {conflict.taskBId} (
                        {conflict.patternB})
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}

              {pendingCleanup && pendingCleanup.waveId === detail.wave.id ? (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border bg-muted/40 px-3 py-2 text-xs">
                  <span>
                    {t('branchWaves.cleanupUndoBanner', { count: pendingCleanup.taskIds.length })}
                  </span>
                  <Button
                    type="button"
                    size="xs"
                    variant="secondary"
                    onClick={cancelPendingCleanup}
                  >
                    {t('branchWaves.undoCleanup')}
                  </Button>
                </div>
              ) : null}

              {activeDocDiffPlan ? (
                <div className="rounded-md border border-border bg-muted/20 p-3 space-y-2.5 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="space-y-0.5">
                      <div className="font-medium">{t('branchWaves.docDiffHeading')}</div>
                      <div className="text-muted-foreground">{activeDocDiffPlan.diffSummary}</div>
                    </div>
                    <Button
                      type="button"
                      size="xs"
                      variant="ghost"
                      onClick={() => setDocDiffPlan(null)}
                    >
                      {t('branchWaves.cancelAction')}
                    </Button>
                  </div>
                  {activeDocDiffPlan.drafts.length > 0 ? (
                    <div className="space-y-2">
                      {activeDocDiffPlan.drafts.map((draft) => {
                        const selected = Boolean(docDeltaSelected[draft.taskId]);
                        return (
                          <div
                            key={draft.taskId}
                            className="rounded border border-border bg-background p-2 space-y-1.5"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                                <Button
                                  type="button"
                                  size="xs"
                                  variant={selected ? 'secondary' : 'outline'}
                                  aria-pressed={selected}
                                  onClick={() =>
                                    setDocDeltaSelected((prev) => ({
                                      ...prev,
                                      [draft.taskId]: !prev[draft.taskId],
                                    }))
                                  }
                                >
                                  {draft.branchName}
                                </Button>
                                <span className="text-muted-foreground truncate">
                                  {draft.matchedReasons.join(' · ')}
                                </span>
                              </div>
                              <Badge
                                variant="outline"
                                className="tabular-nums whitespace-nowrap shrink-0"
                              >
                                {t('branchWaves.turnsBadge', {
                                  current: draft.currentTurnCount,
                                  max: draft.currentMaxTurns,
                                })}
                              </Badge>
                            </div>
                            {selected ? (
                              <Textarea
                                rows={3}
                                aria-label={t('branchWaves.docDeltaPromptLabel', {
                                  branch: draft.branchName,
                                })}
                                className="text-xs font-mono"
                                value={docDeltaPrompts[draft.taskId] ?? draft.suggestedPrompt}
                                onChange={(e) =>
                                  setDocDeltaPrompts((prev) => ({
                                    ...prev,
                                    [draft.taskId]: e.target.value,
                                  }))
                                }
                              />
                            ) : null}
                          </div>
                        );
                      })}
                      <div className="flex justify-end">
                        <Button
                          type="button"
                          size="xs"
                          disabled={
                            dispatchDocDelta.isPending ||
                            !activeDocDiffPlan.drafts.some((d) => docDeltaSelected[d.taskId])
                          }
                          onClick={() => void handleDispatchDocDelta(detail.wave.id)}
                        >
                          <Send className="h-3 w-3 mr-1" aria-hidden="true" />
                          {dispatchDocDelta.isPending
                            ? t('branchWaves.dispatchingDocDelta')
                            : t('branchWaves.dispatchDocDelta', {
                                count: activeDocDiffPlan.drafts.filter(
                                  (d) => docDeltaSelected[d.taskId],
                                ).length,
                              })}
                        </Button>
                      </div>
                    </div>
                  ) : null}
                </div>
              ) : null}

              {viewMode === 'monitor' ? (
                boundCloudTasks.length === 0 ? (
                  <EmptyState
                    title={t('branchWaves.viewMode.monitor')}
                    description={t('branchWaves.monitorEmpty')}
                  />
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {boundCloudTasks.map((task) => {
                      const tabId = task.cloudBinding?.tabId;
                      const thumb = thumbnailsByTask[task.id];
                      const validThumb = thumb && thumb.waveId === detail.wave.id ? thumb : null;
                      const feedback = pollFeedbackByTask[task.id];
                      const validFeedback =
                        feedback && feedback.waveId === detail.wave.id ? feedback : null;
                      const approval = task.pendingApproval;
                      return (
                        <div
                          key={task.id}
                          className="rounded-md border border-border bg-card p-2.5 space-y-2 flex flex-col justify-between"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <div className="min-w-0">
                              <div className="text-xs font-medium truncate">{task.title}</div>
                              <div className="text-[11px] font-mono text-muted-foreground truncate">
                                {task.branchName}
                              </div>
                              {renderRemoteGitBadge(task) || renderSessionJumpBadge(task) ? (
                                <div className="flex flex-wrap items-center gap-1 pt-1">
                                  {renderRemoteGitBadge(task)}
                                  {renderSessionJumpBadge(task)}
                                </div>
                              ) : null}
                            </div>
                            <div className="flex items-center gap-1 shrink-0">
                              {task.cloudBinding ? (
                                <Badge
                                  variant="outline"
                                  className="tabular-nums whitespace-nowrap shrink-0 text-[10px]"
                                >
                                  {t('branchWaves.turnsBadge', {
                                    current: task.cloudBinding.turnCount,
                                    max: task.cloudBinding.maxTurns,
                                  })}
                                </Badge>
                              ) : null}
                              <Badge
                                variant={
                                  task.status === 'needs_approval' ||
                                  task.status === 'conflict_blocked'
                                    ? 'destructive'
                                    : 'secondary'
                                }
                                className="whitespace-nowrap shrink-0"
                              >
                                {taskStatusLabel(task.status)}
                              </Badge>
                            </div>
                          </div>

                          <div className="aspect-video w-full rounded border border-border bg-muted/30 overflow-hidden flex items-center justify-center">
                            {validThumb ? (
                              <img
                                src={validThumb.dataUrl}
                                alt={task.branchName}
                                className="h-full w-full object-cover"
                              />
                            ) : (
                              <span
                                className={
                                  validFeedback?.pollErrorKind &&
                                  validFeedback.pollErrorKind !== 'human_controlled'
                                    ? 'text-xs text-destructive px-3 text-center'
                                    : 'text-xs text-muted-foreground px-3 text-center'
                                }
                              >
                                {validFeedback?.message ?? t('branchWaves.noThumbnail')}
                              </span>
                            )}
                          </div>
                          {validThumb && validFeedback ? (
                            <p
                              className="text-[11px] text-muted-foreground truncate"
                              title={validFeedback.message}
                            >
                              {validFeedback.message}
                            </p>
                          ) : null}

                          {approval ? (
                            <div className="rounded border border-destructive/40 bg-destructive/5 p-2 text-xs space-y-1">
                              <div className="flex items-center justify-between gap-2">
                                <span className="font-medium text-destructive">
                                  {t('branchWaves.approvalHeading')}
                                </span>
                                <Badge variant="destructive" className="whitespace-nowrap shrink-0">
                                  {t(`branchWaves.approvalRisk.${approval.riskLevel}`)}
                                </Badge>
                              </div>
                              <p className="text-muted-foreground line-clamp-2">
                                {approval.summary}
                              </p>
                            </div>
                          ) : null}

                          <div className="flex flex-wrap items-center justify-between gap-1.5 pt-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              {(() => {
                                const navTarget = resolveCloudSessionNavigationTarget({
                                  tabId,
                                  sessionUrl: getEffectiveSessionUrl(task),
                                  openTabs: state?.tabs ?? [],
                                });
                                if (navTarget.kind === 'none') return null;
                                return (
                                  <Button
                                    type="button"
                                    size="xs"
                                    variant="outline"
                                    onClick={() => void handleOpenCloudSession(task)}
                                  >
                                    <ExternalLink className="h-3 w-3 mr-1" aria-hidden="true" />
                                    {navTarget.kind === 'select-tab'
                                      ? t('branchWaves.focusLiveTab')
                                      : t('branchWaves.openCloudSession')}
                                  </Button>
                                );
                              })()}
                              {tabId && approval && approval.riskLevel === 'low' ? (
                                <Button
                                  type="button"
                                  size="xs"
                                  variant="default"
                                  disabled={
                                    remoteApprovingTaskId === task.id || resolveApproval.isPending
                                  }
                                  onClick={() =>
                                    void handleRemoteApproveLowRisk(
                                      detail.wave.id,
                                      task.id,
                                      task.branchName,
                                      approval.id,
                                    )
                                  }
                                >
                                  <ShieldCheck className="h-3 w-3 mr-1" aria-hidden="true" />
                                  {remoteApprovingTaskId === task.id
                                    ? t('branchWaves.remoteApproving')
                                    : t('branchWaves.remoteApproveLowRisk')}
                                </Button>
                              ) : null}
                              {tabId ? (
                                <Button
                                  type="button"
                                  size="xs"
                                  variant={
                                    approval && approval.riskLevel !== 'low' ? 'default' : 'outline'
                                  }
                                  onClick={() => void handleTakeoverTab(tabId)}
                                >
                                  <Hand className="h-3 w-3 mr-1" aria-hidden="true" />
                                  {t('branchWaves.takeoverSingleTab')}
                                </Button>
                              ) : null}
                            </div>
                            {approval || task.status === 'needs_human_auth' ? (
                              <Button
                                type="button"
                                size="xs"
                                variant="ghost"
                                disabled={resolveApproval.isPending}
                                onClick={() =>
                                  void handleReleaseAndResume(detail.wave.id, task.id, tabId)
                                }
                              >
                                {t('branchWaves.releaseAndResume')}
                              </Button>
                            ) : null}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )
              ) : (
                <div className="space-y-2">
                  {(() => {
                    const visibleTasks = detail.tasks.filter(
                      (task) => !softHiddenTaskIds.has(task.id),
                    );
                    const branchGroups = groupTasksByBranch(visibleTasks);
                    const activeGroupKey =
                      selectedBranchGroup &&
                      branchGroups.some((bucket) => bucket.groupKey === selectedBranchGroup)
                        ? selectedBranchGroup
                        : null;
                    const filteredTasks = activeGroupKey
                      ? visibleTasks.filter(
                          (task) =>
                            parseBranchNameGroup(task.branchName).groupKey === activeGroupKey,
                        )
                      : visibleTasks;

                    return (
                      <>
                        {branchGroups.length > 1 ? (
                          <div className="flex flex-wrap items-center gap-1.5 pb-1">
                            <Button
                              type="button"
                              size="xs"
                              variant={activeGroupKey === null ? 'secondary' : 'outline'}
                              className="font-mono tabular-nums whitespace-nowrap shrink-0"
                              onClick={() => setSelectedBranchGroup(null)}
                            >
                              {t('branchWaves.branchGroupAll', { count: visibleTasks.length })}
                            </Button>
                            {branchGroups.map((bucket) => (
                              <Button
                                key={bucket.groupKey}
                                type="button"
                                size="xs"
                                variant={
                                  activeGroupKey === bucket.groupKey ? 'secondary' : 'outline'
                                }
                                className="font-mono tabular-nums whitespace-nowrap shrink-0"
                                onClick={() => setSelectedBranchGroup(bucket.groupKey)}
                              >
                                {bucket.groupKey} ({bucket.tasks.length})
                              </Button>
                            ))}
                          </div>
                        ) : null}
                        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                          {filteredTasks.map((task) => {
                            const isClosed = task.status === 'closed';
                            const branchGroup = parseBranchNameGroup(task.branchName);
                            return (
                              <div
                                key={task.id}
                                data-branch-wave-task-id={task.id}
                                className={`rounded-md border p-3 space-y-2 bg-background transition-shadow ${
                                  highlightedTaskId === task.id
                                    ? 'border-primary ring-2 ring-primary/30'
                                    : 'border-border'
                                }`}
                              >
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                                    <Badge
                                      variant="secondary"
                                      className="font-mono text-[11px] whitespace-nowrap shrink-0"
                                    >
                                      {branchGroup.groupKey}
                                    </Badge>
                                    {branchGroup.taskCode ? (
                                      <Badge
                                        variant="outline"
                                        className="font-mono text-[11px] whitespace-nowrap shrink-0"
                                      >
                                        {branchGroup.taskCode}
                                      </Badge>
                                    ) : null}
                                    <span className="text-sm font-medium">{task.title}</span>
                                    <span className="font-mono text-xs text-muted-foreground">
                                      {task.branchName}
                                    </span>
                                    <Button
                                      type="button"
                                      size="icon-xs"
                                      variant="ghost"
                                      aria-label={t('branchWaves.copyBranchName', {
                                        branch: task.branchName,
                                      })}
                                      title={
                                        copiedBranchTaskId === task.id
                                          ? t('branchWaves.branchNameCopied')
                                          : t('branchWaves.copyBranchName', {
                                              branch: task.branchName,
                                            })
                                      }
                                      onClick={() =>
                                        void handleCopyBranchName(task.id, task.branchName)
                                      }
                                    >
                                      {copiedBranchTaskId === task.id ? (
                                        <Check
                                          className="h-3 w-3 text-primary"
                                          aria-hidden="true"
                                        />
                                      ) : (
                                        <Copy className="h-3 w-3" aria-hidden="true" />
                                      )}
                                    </Button>
                                  </div>
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    {renderRemoteGitBadge(task)}
                                    {renderSessionJumpBadge(task)}
                                    <Badge variant="outline" className="whitespace-nowrap shrink-0">
                                      {task.executor === 'cloud-web'
                                        ? t('branchWaves.executor.cloud')
                                        : t('branchWaves.executor.local')}
                                    </Badge>
                                    {task.cloudBinding ? (
                                      <Badge
                                        variant="outline"
                                        className="tabular-nums whitespace-nowrap shrink-0"
                                      >
                                        {t('branchWaves.turnsBadge', {
                                          current: task.cloudBinding.turnCount,
                                          max: task.cloudBinding.maxTurns,
                                        })}
                                      </Badge>
                                    ) : null}
                                    <Badge
                                      variant={
                                        task.status === 'conflict_blocked' ||
                                        task.status === 'needs_approval'
                                          ? 'destructive'
                                          : 'secondary'
                                      }
                                      className="whitespace-nowrap shrink-0"
                                    >
                                      {taskStatusLabel(task.status)}
                                    </Badge>
                                  </div>
                                </div>

                                {task.exclusivePaths.length > 0 ? (
                                  <div className="flex flex-wrap gap-1.5">
                                    {task.exclusivePaths.map((path) => (
                                      <span
                                        key={path}
                                        className="rounded border border-border bg-muted/40 px-1.5 py-0.5 font-mono text-[11px] text-muted-foreground"
                                      >
                                        {path}
                                      </span>
                                    ))}
                                  </div>
                                ) : null}

                                {task.gitState?.outOfScopeFiles &&
                                task.gitState.outOfScopeFiles.length > 0 ? (
                                  <div className="flex flex-wrap items-center gap-1.5 text-xs text-destructive">
                                    <Badge
                                      variant="destructive"
                                      className="whitespace-nowrap shrink-0"
                                    >
                                      {t('branchWaves.outOfScopeBadge', {
                                        count: task.gitState.outOfScopeFiles.length,
                                      })}
                                    </Badge>
                                    <span className="font-mono truncate">
                                      {task.gitState.outOfScopeFiles.slice(0, 3).join(', ')}
                                    </span>
                                  </div>
                                ) : null}

                                {(() => {
                                  const verifyRes = verifyResultsByTask[task.id];
                                  if (!verifyRes || verifyRes.waveId !== detail.wave.id)
                                    return null;
                                  const failed = verifyRes.failedCommand;
                                  return (
                                    <>
                                      {verifyRes.lockfileChanged ? (
                                        <div className="flex flex-wrap items-center gap-1.5 text-xs">
                                          <Badge
                                            variant="outline"
                                            className="whitespace-nowrap shrink-0"
                                          >
                                            {t('branchWaves.lockfileChanged')}
                                          </Badge>
                                        </div>
                                      ) : null}
                                      {failed ? (
                                        <div className="rounded border border-destructive/40 bg-destructive/5 p-2 text-xs space-y-1">
                                          <div className="font-medium text-destructive">
                                            {t('branchWaves.verifyCommandFailed', {
                                              code: failed.exitCode,
                                              command: failed.command,
                                            })}
                                          </div>
                                          {failed.output ? (
                                            <pre className="max-h-24 overflow-y-auto whitespace-pre-wrap break-all font-mono text-[11px] text-muted-foreground">
                                              {failed.output.slice(-600)}
                                            </pre>
                                          ) : null}
                                        </div>
                                      ) : null}
                                      {(failed || verifyRes.outOfScopeFiles.length > 0) &&
                                      task.executor === 'cloud-web' &&
                                      task.cloudBinding?.tabId &&
                                      task.cloudBinding.turnCount < task.cloudBinding.maxTurns ? (
                                        <div className="pt-0.5">
                                          <Button
                                            type="button"
                                            size="xs"
                                            variant="outline"
                                            disabled={
                                              feedbackSendingTaskId === task.id ||
                                              isGitActionPending
                                            }
                                            onClick={() =>
                                              void handleFeedbackFailure(
                                                detail.wave.id,
                                                task.id,
                                                task.branchName,
                                              )
                                            }
                                          >
                                            <Send className="h-3 w-3 mr-1" aria-hidden="true" />
                                            {feedbackSendingTaskId === task.id
                                              ? t('branchWaves.sendingFeedback')
                                              : t('branchWaves.feedbackFailure')}
                                          </Button>
                                        </div>
                                      ) : null}
                                    </>
                                  );
                                })()}

                                {task.pendingApproval ? (
                                  <div className="rounded border border-destructive/40 bg-destructive/5 p-2.5 text-xs space-y-2">
                                    <div className="flex flex-wrap items-center justify-between gap-2">
                                      <span className="font-medium text-destructive">
                                        {t('branchWaves.approvalHeading')}
                                      </span>
                                      <Badge
                                        variant="destructive"
                                        className="whitespace-nowrap shrink-0"
                                      >
                                        {t(
                                          `branchWaves.approvalRisk.${task.pendingApproval.riskLevel}`,
                                        )}
                                      </Badge>
                                    </div>
                                    <p className="text-muted-foreground">
                                      {task.pendingApproval.summary}
                                    </p>
                                    <div className="flex flex-wrap items-center gap-1.5">
                                      {task.pendingApproval.actions.map((act, idx) => (
                                        <Badge
                                          key={`${act.role}-${act.name}-${idx}`}
                                          variant="outline"
                                          className="font-mono text-[11px] whitespace-nowrap shrink-0"
                                        >
                                          {act.name}
                                        </Badge>
                                      ))}
                                    </div>
                                    <div className="flex flex-wrap items-center gap-2 pt-0.5">
                                      {task.cloudBinding?.tabId &&
                                      task.pendingApproval.riskLevel === 'low' ? (
                                        <Button
                                          type="button"
                                          size="xs"
                                          variant="default"
                                          disabled={
                                            remoteApprovingTaskId === task.id ||
                                            resolveApproval.isPending
                                          }
                                          onClick={() => {
                                            const approvalId = task.pendingApproval?.id;
                                            if (approvalId) {
                                              void handleRemoteApproveLowRisk(
                                                detail.wave.id,
                                                task.id,
                                                task.branchName,
                                                approvalId,
                                              );
                                            }
                                          }}
                                        >
                                          <ShieldCheck
                                            className="h-3 w-3 mr-1"
                                            aria-hidden="true"
                                          />
                                          {remoteApprovingTaskId === task.id
                                            ? t('branchWaves.remoteApproving')
                                            : t('branchWaves.remoteApproveLowRisk')}
                                        </Button>
                                      ) : null}
                                      {task.cloudBinding?.tabId ? (
                                        <Button
                                          type="button"
                                          size="xs"
                                          variant={
                                            task.pendingApproval.riskLevel === 'low'
                                              ? 'outline'
                                              : 'default'
                                          }
                                          onClick={() => {
                                            const tabId = task.cloudBinding?.tabId;
                                            if (tabId) void handleTakeoverTab(tabId);
                                          }}
                                        >
                                          <Hand className="h-3 w-3 mr-1" aria-hidden="true" />
                                          {t('branchWaves.takeoverSingleTab')}
                                        </Button>
                                      ) : null}
                                      <Button
                                        type="button"
                                        size="xs"
                                        variant="outline"
                                        disabled={resolveApproval.isPending}
                                        onClick={() =>
                                          void handleReleaseAndResume(
                                            detail.wave.id,
                                            task.id,
                                            task.cloudBinding?.tabId,
                                          )
                                        }
                                      >
                                        {t('branchWaves.releaseAndResume')}
                                      </Button>
                                    </div>
                                  </div>
                                ) : null}

                                {!isClosed &&
                                task.status !== 'merged' &&
                                task.executor === 'cloud-web' &&
                                task.cloudBinding?.tabId &&
                                task.cloudBinding.turnCount < task.cloudBinding.maxTurns ? (
                                  <div className="flex items-center gap-2 pt-0.5">
                                    <Input
                                      value={followUpDrafts[task.id] ?? ''}
                                      onChange={(e) =>
                                        setFollowUpDrafts((prev) => ({
                                          ...prev,
                                          [task.id]: e.target.value,
                                        }))
                                      }
                                      placeholder={t('branchWaves.followUpPlaceholder')}
                                      className="h-7 text-xs"
                                      disabled={
                                        sendingFollowUpTaskId === task.id || isGitActionPending
                                      }
                                      onKeyDown={(e) => {
                                        if (e.key === 'Enter' && !e.shiftKey) {
                                          e.preventDefault();
                                          void handleSendFollowUp(
                                            detail.wave.id,
                                            task.id,
                                            task.branchName,
                                          );
                                        }
                                      }}
                                    />
                                    <Button
                                      type="button"
                                      size="xs"
                                      variant="outline"
                                      className="shrink-0"
                                      disabled={
                                        sendingFollowUpTaskId === task.id ||
                                        isGitActionPending ||
                                        !(followUpDrafts[task.id] ?? '').trim()
                                      }
                                      onClick={() =>
                                        void handleSendFollowUp(
                                          detail.wave.id,
                                          task.id,
                                          task.branchName,
                                        )
                                      }
                                    >
                                      <Send className="h-3 w-3 mr-1" aria-hidden="true" />
                                      {sendingFollowUpTaskId === task.id
                                        ? t('branchWaves.sendingFollowUp')
                                        : t('branchWaves.sendFollowUp')}
                                    </Button>
                                  </div>
                                ) : null}

                                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                                  <div className="flex flex-wrap items-center gap-2">
                                    {!isClosed &&
                                    task.status !== 'merged' &&
                                    task.executor === 'cloud-web' ? (
                                      <Button
                                        type="button"
                                        size="xs"
                                        variant={
                                          task.gitState?.remoteBranchExists === false
                                            ? 'default'
                                            : 'outline'
                                        }
                                        disabled={
                                          launchCloud.isPending ||
                                          isGitActionPending ||
                                          conflicts.length > 0
                                        }
                                        onClick={() => void handleLaunchWaveCloud([task.id])}
                                      >
                                        <RotateCcw className="h-3 w-3 mr-1" aria-hidden="true" />
                                        {task.cloudBinding?.tabId
                                          ? t('branchWaves.relaunchSingleCloud')
                                          : t('branchWaves.launchSingleCloud')}
                                      </Button>
                                    ) : null}
                                    {!isClosed && task.status !== 'merged' ? (
                                      <Button
                                        type="button"
                                        size="xs"
                                        variant="outline"
                                        disabled={isGitActionPending}
                                        onClick={() => {
                                          const targetWaveId = detail.wave.id;
                                          setLocalError(null);
                                          setActionNotice(null);
                                          setPendingConfirm(null);
                                          setVerifyingTask({
                                            waveId: targetWaveId,
                                            taskId: task.id,
                                          });
                                          void verifyTask
                                            .mutateAsync({ waveId: targetWaveId, taskId: task.id })
                                            .then((res) => {
                                              const failed = res.commandResults.find(
                                                (c) => c.exitCode !== 0 || c.timedOut,
                                              );
                                              setVerifyResultsByTask((prev) => ({
                                                ...prev,
                                                [task.id]: {
                                                  waveId: targetWaveId,
                                                  lockfileChanged: res.lockfileChanged,
                                                  commandResults: res.commandResults,
                                                  outOfScopeFiles: res.outOfScopeFiles,
                                                  failedCommand: failed
                                                    ? {
                                                        command: failed.command,
                                                        exitCode: failed.exitCode,
                                                        output: failed.output,
                                                      }
                                                    : undefined,
                                                },
                                              }));
                                            })
                                            .catch((err) => {
                                              setLocalError(
                                                err instanceof Error ? err.message : String(err),
                                                targetWaveId,
                                              );
                                            })
                                            .finally(() => {
                                              setVerifyingTask((cur) =>
                                                cur?.taskId === task.id &&
                                                cur.waveId === targetWaveId
                                                  ? null
                                                  : cur,
                                              );
                                            });
                                        }}
                                      >
                                        <ShieldCheck className="h-3 w-3 mr-1" aria-hidden="true" />
                                        {verifyingTask?.waveId === detail.wave.id &&
                                        verifyingTask.taskId === task.id
                                          ? t('branchWaves.verifyingTask')
                                          : t('branchWaves.verifyTask')}
                                      </Button>
                                    ) : null}
                                    {task.status === 'needs_human_review' ? (
                                      <Button
                                        type="button"
                                        size="xs"
                                        variant="secondary"
                                        disabled={updateTaskStatus.isPending || isGitActionPending}
                                        onClick={() => {
                                          const targetWaveId = detail.wave.id;
                                          setLocalError(null);
                                          setActionNotice(null);
                                          void updateTaskStatus
                                            .mutateAsync({
                                              waveId: targetWaveId,
                                              taskId: task.id,
                                              status: 'verified',
                                            })
                                            .catch((err) => {
                                              setLocalError(
                                                err instanceof Error ? err.message : String(err),
                                                targetWaveId,
                                              );
                                            });
                                        }}
                                      >
                                        <CheckCircle2 className="h-3 w-3 mr-1" aria-hidden="true" />
                                        {t('branchWaves.approveHumanReview')}
                                      </Button>
                                    ) : null}
                                    {(() => {
                                      const navTarget = resolveCloudSessionNavigationTarget({
                                        tabId: task.cloudBinding?.tabId,
                                        sessionUrl: getEffectiveSessionUrl(task),
                                        openTabs: state?.tabs ?? [],
                                      });
                                      if (navTarget.kind === 'none') return null;
                                      return (
                                        <Button
                                          type="button"
                                          size="xs"
                                          variant="outline"
                                          onClick={() => void handleOpenCloudSession(task)}
                                        >
                                          <ExternalLink
                                            className="h-3 w-3 mr-1"
                                            aria-hidden="true"
                                          />
                                          {navTarget.kind === 'select-tab'
                                            ? t('cloudSessions.switchTab')
                                            : t('branchWaves.openCloudSession')}
                                        </Button>
                                      );
                                    })()}
                                  </div>
                                  {isClosed ? (
                                    <Button
                                      type="button"
                                      size="xs"
                                      variant="ghost"
                                      disabled={reopenTask.isPending || isGitActionPending}
                                      onClick={() => void handleReopenTask(detail.wave.id, task.id)}
                                    >
                                      {t('branchWaves.reopenTask')}
                                    </Button>
                                  ) : confirmCloseTaskId === task.id ? (
                                    <div
                                      className="flex flex-wrap items-center gap-1.5"
                                      role="region"
                                      aria-label={t('branchWaves.confirmCloseTask')}
                                    >
                                      <span className="text-[11px] text-muted-foreground">
                                        {t('branchWaves.confirmCloseHint')}
                                      </span>
                                      <Button
                                        type="button"
                                        size="xs"
                                        variant="destructive"
                                        disabled={closeTask.isPending || isGitActionPending}
                                        onClick={() =>
                                          void handleCloseTask(detail.wave.id, task.id)
                                        }
                                      >
                                        {t('branchWaves.confirmCloseTask')}
                                      </Button>
                                      <Button
                                        type="button"
                                        size="xs"
                                        variant="ghost"
                                        onClick={() => setConfirmCloseTaskId(null)}
                                      >
                                        {t('branchWaves.cancelAction')}
                                      </Button>
                                    </div>
                                  ) : (
                                    <Button
                                      type="button"
                                      size="xs"
                                      variant="ghost"
                                      disabled={closeTask.isPending || isGitActionPending}
                                      onClick={() => setConfirmCloseTaskId(task.id)}
                                    >
                                      {t('branchWaves.closeTask')}
                                    </Button>
                                  )}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </>
                    );
                  })()}
                </div>
              )}

              {activeConfirm === 'merge' ? (
                <div
                  className="rounded-md border border-primary/40 bg-primary/5 p-2.5 text-xs flex flex-wrap items-center justify-between gap-2"
                  role="region"
                  aria-live="polite"
                >
                  <span className="text-foreground">
                    {t('branchWaves.confirmMergePrompt', {
                      count: verifiedTasks.length,
                      branch: detail.wave.parentBranch,
                    })}
                  </span>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <Button
                      type="button"
                      size="xs"
                      variant="ghost"
                      disabled={isGitActionPending}
                      onClick={() => setPendingConfirm(null)}
                    >
                      {t('branchWaves.cancelAction')}
                    </Button>
                    <Button
                      type="button"
                      size="xs"
                      variant="default"
                      disabled={isGitActionPending}
                      onClick={() => {
                        const targetWaveId = detail.wave.id;
                        setPendingConfirm(null);
                        setLocalError(null);
                        setActionNotice(null);
                        void mergeWave
                          .mutateAsync({ waveId: targetWaveId })
                          .then((res) => {
                            setActionNotice(
                              t('branchWaves.mergeSuccess', {
                                count: res.mergedTaskIds.length,
                                branch: res.parentBranch,
                                sha: res.checkpointCommit.slice(0, 8),
                              }),
                              targetWaveId,
                            );
                          })
                          .catch((err) => {
                            setLocalError(
                              err instanceof Error ? err.message : String(err),
                              targetWaveId,
                            );
                          });
                      }}
                    >
                      {t('branchWaves.confirmMergeAction')}
                    </Button>
                  </div>
                </div>
              ) : null}

              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-3">
                <SegmentedRadioGroup
                  ariaLabel={t('cloudSessions.modeLabel')}
                  size="xs"
                  value={launchMode}
                  disabled={launchCloud.isPending}
                  options={[
                    { value: 'prefill', label: t('cloudSessions.mode.prefill') },
                    { value: 'auto-send', label: t('cloudSessions.mode.autoSend') },
                  ]}
                  onChange={setLaunchMode}
                />
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant={activeConfirm === 'merge' ? 'secondary' : 'outline'}
                    disabled={
                      isGitActionPending || conflicts.length > 0 || verifiedTasks.length === 0
                    }
                    onClick={() => {
                      setLocalError(null);
                      setPendingConfirm((cur) =>
                        cur?.waveId === detail.wave.id && cur.kind === 'merge'
                          ? null
                          : { waveId: detail.wave.id, kind: 'merge' },
                      );
                    }}
                  >
                    <GitMerge className="h-3.5 w-3.5 mr-1" aria-hidden="true" />
                    {mergeWave.isPending
                      ? t('branchWaves.mergingToParent')
                      : t('branchWaves.mergeToParent')}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    disabled={
                      launchCloud.isPending ||
                      isGitActionPending ||
                      conflicts.length > 0 ||
                      eligibleCloudTasks.length === 0
                    }
                    onClick={() => void handleLaunchWaveCloud()}
                  >
                    {launchCloud.isPending
                      ? t('branchWaves.launchingCloud')
                      : t('branchWaves.launchCloud')}
                  </Button>
                </div>
              </div>
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
