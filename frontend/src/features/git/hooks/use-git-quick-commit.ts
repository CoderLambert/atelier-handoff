/**
 * @file 编排快速提交弹窗、前置状态校验与非阻塞后台 AI 生成提交流程。
 * @implementation 通过 Redux panelIntent 单一信号通道在工作树状态就绪后触发快速提交，对无改动、冲突或待恢复多提交计划提供明确双语提示。
 * @updated 2026-12-03T21:20:00+08:00
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  actions,
  useOptionalWorkspace,
  useOptionalWorkspaceStore,
  type PendingPanelIntent,
} from '@/app/store';
import { translateError, useUiTranslation } from '@/i18n';
import { useDraftGitCommit } from '@/use-query/git/use-draft-git-commit';
import { useGitCommitSummary } from '@/use-query/git/use-git-commit-summary';
import { useSubmitGitCommit } from '@/use-query/git/use-submit-git-commit';
import { gitCommitMessage } from '@shared/git/git-workbench';

export type QuickCommitPhase = 'idle' | 'generating' | 'committing';

export type QuickCommitIntentOutcome =
  | { kind: 'ignore' }
  | { kind: 'wait' }
  | { kind: 'open' }
  | {
      kind: 'reject';
      reasonKey:
        | 'commit.quickWorktreeUnavailable'
        | 'commit.quickHasConflicts'
        | 'commit.quickHasPendingPlan'
        | 'commit.quickNoChanges';
    }
  | { kind: 'drop' };

export function evaluateQuickCommitIntent(
  intent: PendingPanelIntent | undefined,
  state: {
    projectId: string;
    worktreeReady: boolean;
    statusReady: boolean;
    statusFailed: boolean;
    conflictCount: number;
    hasPendingMultiCommit: boolean;
    totalCount: number;
  },
): QuickCommitIntentOutcome {
  if (!intent || intent.panelId !== 'atelier.git' || intent.action !== 'ai-commit') {
    return { kind: 'ignore' };
  }
  if (intent.projectId && intent.projectId !== state.projectId) {
    return { kind: 'ignore' };
  }
  if (!state.worktreeReady) {
    return { kind: 'reject', reasonKey: 'commit.quickWorktreeUnavailable' };
  }
  if (state.statusFailed) {
    return { kind: 'drop' };
  }
  if (!state.statusReady) {
    return { kind: 'wait' };
  }
  if (state.conflictCount > 0) {
    return { kind: 'reject', reasonKey: 'commit.quickHasConflicts' };
  }
  if (state.hasPendingMultiCommit) {
    return { kind: 'reject', reasonKey: 'commit.quickHasPendingPlan' };
  }
  if (state.totalCount === 0) {
    return { kind: 'reject', reasonKey: 'commit.quickNoChanges' };
  }
  return { kind: 'open' };
}

export interface UseGitQuickCommitOptions {
  projectId: string;
  treeId: string;
  worktreeReady?: boolean;
  statusReady?: boolean;
  statusFailed?: boolean;
  conflictCount?: number;
  hasPendingMultiCommit?: boolean;
  stagedCount: number;
  totalCount: number;
  onBusy: (busy: boolean) => void;
  onCommitted?: () => void;
  showToast?: (message: string, type?: 'success' | 'error', stderr?: string) => void;
}

export function useGitQuickCommit({
  projectId,
  treeId,
  worktreeReady = true,
  statusReady = true,
  statusFailed = false,
  conflictCount = 0,
  hasPendingMultiCommit = false,
  stagedCount,
  totalCount,
  onBusy,
  onCommitted,
  showToast,
}: UseGitQuickCommitOptions) {
  const { t, locale } = useUiTranslation('git');
  const workspaceStore = useOptionalWorkspaceStore();
  const panelIntent = useOptionalWorkspace((state) => state.workspace.panelIntent);
  const [open, setOpen] = useState(false);
  const [includeUnstaged, setIncludeUnstaged] = useState(true);
  const [message, setMessage] = useState('');
  const [phase, setPhase] = useState<QuickCommitPhase>('idle');
  const [validationError, setValidationError] = useState<string | null>(null);

  const scope = `${projectId}:${treeId}`;
  const scopeRef = useRef(scope);
  scopeRef.current = scope;

  const pendingRef = useRef<AbortController | null>(null);
  const runningRef = useRef(false);

  const summary = useGitCommitSummary(projectId, treeId, open);
  const draftMutation = useDraftGitCommit(projectId, treeId);
  const submitMutation = useSubmitGitCommit(projectId, treeId);

  useEffect(() => {
    return () => {
      pendingRef.current?.abort();
      pendingRef.current = null;
      runningRef.current = false;
    };
  }, [scope]);

  const start = useCallback(() => {
    if (runningRef.current) return;
    setIncludeUnstaged(stagedCount === 0);
    setValidationError(null);
    setOpen(true);
  }, [stagedCount]);

  useEffect(() => {
    const decision = evaluateQuickCommitIntent(panelIntent, {
      projectId,
      worktreeReady,
      statusReady,
      statusFailed,
      conflictCount,
      hasPendingMultiCommit,
      totalCount,
    });
    if (decision.kind === 'ignore' || decision.kind === 'wait' || !panelIntent) return;
    workspaceStore.dispatch(actions.acknowledgePanelIntent(panelIntent.requestId));
    if (decision.kind === 'reject') {
      showToast?.(t(decision.reasonKey), 'error');
      return;
    }
    if (decision.kind === 'open') {
      start();
    }
  }, [
    conflictCount,
    hasPendingMultiCommit,
    panelIntent,
    projectId,
    showToast,
    start,
    statusFailed,
    statusReady,
    t,
    totalCount,
    worktreeReady,
    workspaceStore,
  ]);

  const close = useCallback(() => {
    setValidationError(null);
    setOpen(false);
  }, []);

  const cancelGeneration = useCallback(() => {
    if (phase !== 'generating') return;
    pendingRef.current?.abort();
    pendingRef.current = null;
    runningRef.current = false;
    setPhase('idle');
  }, [phase]);

  const activeStats = summary.data
    ? includeUnstaged
      ? summary.data.all
      : summary.data.staged
    : {
        fileCount: includeUnstaged ? totalCount : stagedCount,
        added: 0,
        removed: 0,
      };

  const hasChangesInScope = activeStats.fileCount > 0;
  const canSubmit = phase === 'idle' && hasChangesInScope && !summary.isError;

  const submit = useCallback(async () => {
    if (runningRef.current || !hasChangesInScope || summary.isError) return;

    const trimmed = message.trim();
    const autoGenerate = trimmed.length === 0;
    let parsedManual: { title: string; body: string } | null = null;
    if (!autoGenerate) {
      const [firstLine, ...rest] = trimmed.split(/\r?\n/u);
      const parsed = gitCommitMessage.safeParse({
        title: (firstLine ?? '').trim(),
        body: rest.join('\n').trim(),
      });
      if (!parsed.success) {
        setValidationError(t('commit.quickInvalidMessage'));
        return;
      }
      parsedManual = parsed.data;
    }

    const startedScope = scopeRef.current;
    const include = includeUnstaged;
    const controller = new AbortController();
    pendingRef.current = controller;
    runningRef.current = true;
    setValidationError(null);
    setOpen(false);
    setPhase(autoGenerate ? 'generating' : 'committing');

    let busySet = false;
    try {
      const draft = await draftMutation.mutateAsync({
        locale,
        generate: autoGenerate,
        includeUnstaged: include,
        signal: controller.signal,
      });
      if (controller.signal.aborted || scopeRef.current !== startedScope) return;

      const resolvedMessage = autoGenerate ? draft.suggestion : parsedManual;
      if (!resolvedMessage) {
        showToast?.(t('commit.quickGenerateFailed'), 'error');
        return;
      }

      setPhase('committing');
      onBusy(true);
      busySet = true;

      const receipt = await submitMutation.mutateAsync({
        title: resolvedMessage.title,
        body: resolvedMessage.body,
        version: draft.version,
        includeUnstaged: include,
      });
      if (scopeRef.current !== startedScope) return;

      setMessage('');
      showToast?.(
        t('commit.quickAiCreated', {
          oid: receipt.oid.slice(0, 7),
          title: resolvedMessage.title,
        }),
        'success',
      );
      onCommitted?.();
    } catch (cause) {
      if (controller.signal.aborted || scopeRef.current !== startedScope) return;
      showToast?.(translateError(cause, t('commit.quickFailed')), 'error');
    } finally {
      if (pendingRef.current === controller) pendingRef.current = null;
      runningRef.current = false;
      if (busySet) onBusy(false);
      if (scopeRef.current === startedScope) setPhase('idle');
    }
  }, [
    hasChangesInScope,
    summary.isError,
    message,
    includeUnstaged,
    draftMutation,
    submitMutation,
    locale,
    t,
    onBusy,
    onCommitted,
    showToast,
  ]);

  return {
    open,
    includeUnstaged,
    message,
    phase,
    validationError,
    summary: summary.data,
    summaryError: summary.error,
    summaryReady: Boolean(summary.data),
    activeStats,
    hasChangesInScope,
    canSubmit,
    setIncludeUnstaged: (value: boolean) => {
      setValidationError(null);
      setIncludeUnstaged(value);
    },
    setMessage: (value: string) => {
      setValidationError(null);
      setMessage(value);
    },
    start,
    close,
    submit,
    cancelGeneration,
  };
}
