/**
 * @file 聚合静态面板派生项与动态定时任务投影，并提供统一动作分发、执行追踪与钉选状态。
 * @implementation 复用 useSchedules 与 useRunScheduleNow 原地触发自动化任务，并监听 SSE 完成事件实时更新运行反馈。
 * @updated 2026-12-03T05:26:00-06:00
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Bot, Play } from 'lucide-react';
import type { Project, RunStatus } from '@shared/types';
import { uiI18n, useUiTranslation } from '@/i18n';
import { useRunScheduleNow } from '@/use-query/schedules/use-run-schedule-now';
import { useSchedules } from '@/use-query/schedules/use-schedules';
import type { View } from '../store';
import {
  deriveStaticQuickActions,
  evaluateQuickActionWhen,
  readPinnedQuickActionIds,
  writePinnedQuickActionIds,
  type QuickActionContext,
  type QuickActionItem,
} from './registry';

export interface QuickActionHandlers {
  openPanel: (panelId: string, tab?: 'files' | 'history' | 'worktrees') => void;
  openView: (view: View) => void;
}

export interface QuickActionFeedback {
  kind: 'running' | 'success' | 'error';
  text: string;
}

interface ScheduleRunEventDetail {
  taskId?: string;
  taskTitle?: string;
  status?: RunStatus;
  exitCode?: number | null;
  durationMs?: number | null;
  error?: string | null;
}

const SAFETY_TIMEOUT_MS = 120_000;

function formatRunMeta(detail: ScheduleRunEventDetail): string {
  const parts: string[] = [];
  if (typeof detail.exitCode === 'number') parts.push(`退出码 ${detail.exitCode}`);
  if (typeof detail.durationMs === 'number') {
    parts.push(
      detail.durationMs < 1000
        ? `${detail.durationMs}ms`
        : `${(detail.durationMs / 1000).toFixed(1)}s`,
    );
  }
  if (detail.error) parts.push(detail.error.slice(0, 80));
  return parts.length ? ` · ${parts.join(' · ')}` : '';
}

export function useQuickActions({
  context,
  projects,
  handlers,
}: {
  context: QuickActionContext;
  projects: readonly Project[];
  handlers: QuickActionHandlers;
  menuOpen?: boolean;
}) {
  const { t, locale } = useUiTranslation('workbench');
  const [pinnedIds, setPinnedIds] = useState<string[]>(() => readPinnedQuickActionIds());
  const [runningTaskIds, setRunningTaskIds] = useState<ReadonlySet<string>>(() => new Set());
  const [feedback, setFeedback] = useState<QuickActionFeedback | null>(null);
  const feedbackTimer = useRef<number | null>(null);
  const trackedTasksRef = useRef<Map<string, { title: string; timeoutId: number }>>(new Map());

  const schedulesQuery = useSchedules();
  const runScheduleNow = useRunScheduleNow();

  const projectNames = useMemo(
    () => new Map(projects.map((item) => [item.id, item.name])),
    [projects],
  );

  const staticActions = useMemo(
    () => deriveStaticQuickActions((key) => String(uiI18n.t(key as never))),
    [locale],
  );

  const dynamicScheduleActions = useMemo<QuickActionItem[]>(() => {
    const tasks = schedulesQuery.data ?? [];
    return tasks.map((task) => {
      const projectName = task.projectId ? projectNames.get(task.projectId) : undefined;
      const kindLabel =
        task.executorKind === 'script'
          ? t('quickActions.scriptBadge')
          : t('quickActions.aiTaskBadge');
      return {
        id: `schedule:${task.id}`,
        group: 'automation',
        title: task.title,
        subtitle: projectName ? `${kindLabel} · ${projectName}` : kindLabel,
        icon: task.executorKind === 'script' ? Play : Bot,
        when: [],
        target: { kind: 'schedule-run', taskId: task.id },
        source: 'schedule',
      };
    });
  }, [projectNames, schedulesQuery.data, t]);

  const actions = useMemo(
    () => [...dynamicScheduleActions, ...staticActions],
    [dynamicScheduleActions, staticActions],
  );

  const pinnedActions = useMemo(
    () => actions.filter((action) => pinnedIds.includes(action.id)),
    [actions, pinnedIds],
  );

  const dismissFeedback = useCallback(() => {
    if (feedbackTimer.current !== null) {
      window.clearTimeout(feedbackTimer.current);
      feedbackTimer.current = null;
    }
    setFeedback(null);
  }, []);

  const showFeedback = useCallback((next: QuickActionFeedback, autoDismissMs?: number) => {
    setFeedback(next);
    if (feedbackTimer.current !== null) {
      window.clearTimeout(feedbackTimer.current);
      feedbackTimer.current = null;
    }
    if (autoDismissMs && autoDismissMs > 0) {
      feedbackTimer.current = window.setTimeout(() => {
        setFeedback(null);
        feedbackTimer.current = null;
      }, autoDismissMs);
    }
  }, []);

  useEffect(() => {
    const onScheduleRunUpdated = (event: Event) => {
      const detail = (event as CustomEvent<ScheduleRunEventDetail | undefined>).detail;
      const taskId = detail?.taskId;
      if (!taskId) return;
      const tracked = trackedTasksRef.current.get(taskId);
      if (!tracked) return;
      if (detail.status !== 'completed' && detail.status !== 'failed') return;

      window.clearTimeout(tracked.timeoutId);
      trackedTasksRef.current.delete(taskId);
      setRunningTaskIds((prev) => {
        if (!prev.has(taskId)) return prev;
        const next = new Set(prev);
        next.delete(taskId);
        return next;
      });

      const title = detail.taskTitle || tracked.title;
      const meta = formatRunMeta(detail);
      if (detail.status === 'completed') {
        showFeedback(
          { kind: 'success', text: t('quickActions.scheduleCompleted', { title, meta }) },
          5000,
        );
      } else {
        showFeedback(
          { kind: 'error', text: t('quickActions.scheduleFailedDetail', { title, meta }) },
          6000,
        );
      }
    };

    window.addEventListener('atelier:schedule-run-updated', onScheduleRunUpdated);
    return () => {
      window.removeEventListener('atelier:schedule-run-updated', onScheduleRunUpdated);
    };
  }, [showFeedback, t]);

  useEffect(() => {
    const tracked = trackedTasksRef.current;
    return () => {
      if (feedbackTimer.current !== null) window.clearTimeout(feedbackTimer.current);
      for (const entry of tracked.values()) window.clearTimeout(entry.timeoutId);
      tracked.clear();
    };
  }, []);

  const togglePin = useCallback((id: string) => {
    setPinnedIds((previous) => {
      const next = previous.includes(id)
        ? previous.filter((item) => item !== id)
        : [...previous, id];
      writePinnedQuickActionIds(next);
      return next;
    });
  }, []);

  const canRun = useCallback(
    (action: QuickActionItem) => evaluateQuickActionWhen(action.when, context),
    [context],
  );

  const dispatch = useCallback(
    async (action: QuickActionItem) => {
      const check = evaluateQuickActionWhen(action.when, context);
      if (!check.ok) return false;

      if (action.target.kind === 'panel') {
        const { panelId, tab, panelAction } = action.target;
        if (panelAction && typeof window !== 'undefined') {
          (
            window as Window & {
              __atelierPendingPanelAction?: { panelId: string; action: string; expiresAt: number };
            }
          ).__atelierPendingPanelAction = {
            panelId,
            action: panelAction,
            expiresAt: Date.now() + 5000,
          };
        }
        handlers.openPanel(panelId, tab);
        if (panelAction && typeof window !== 'undefined') {
          window.dispatchEvent(
            new CustomEvent('atelier:panel-action', { detail: { panelId, action: panelAction } }),
          );
        }
        return true;
      }

      if (action.target.kind === 'view') {
        handlers.openView(action.target.view);
        return true;
      }

      if (action.target.kind === 'schedule-run') {
        const { taskId } = action.target;
        if (runningTaskIds.has(taskId)) return false;

        setRunningTaskIds((prev) => new Set(prev).add(taskId));
        showFeedback({
          kind: 'running',
          text: t('quickActions.scheduleRunning', { title: action.title }),
        });

        const existing = trackedTasksRef.current.get(taskId);
        if (existing) window.clearTimeout(existing.timeoutId);
        const timeoutId = window.setTimeout(() => {
          trackedTasksRef.current.delete(taskId);
          setRunningTaskIds((prev) => {
            const next = new Set(prev);
            next.delete(taskId);
            return next;
          });
        }, SAFETY_TIMEOUT_MS);
        trackedTasksRef.current.set(taskId, { title: action.title, timeoutId });

        try {
          await runScheduleNow.mutateAsync(taskId);
          return true;
        } catch (cause) {
          const entry = trackedTasksRef.current.get(taskId);
          if (entry) {
            window.clearTimeout(entry.timeoutId);
            trackedTasksRef.current.delete(taskId);
          }
          setRunningTaskIds((prev) => {
            const next = new Set(prev);
            next.delete(taskId);
            return next;
          });
          const message =
            cause instanceof Error && cause.message
              ? cause.message
              : t('quickActions.scheduleFailed');
          showFeedback({ kind: 'error', text: message }, 5000);
          return false;
        }
      }

      return false;
    },
    [context, handlers, runScheduleNow, runningTaskIds, showFeedback, t],
  );

  return {
    actions,
    pinnedIds,
    pinnedActions,
    runningTaskIds,
    schedulesLoading: schedulesQuery.isLoading,
    feedback,
    dismissFeedback,
    canRun,
    togglePin,
    dispatch,
  };
}
