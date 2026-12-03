/**
 * @file 聚合静态面板派生项与动态定时任务投影，并提供统一动作分发与钉选状态。
 * @implementation 复用 useSchedules 与 useRunScheduleNow 实现自动化脚本的原地一键触发，避免各业务模块手写快捷入口逻辑。
 * @updated 2026-12-03T05:10:00-06:00
 */
import { useCallback, useMemo, useRef, useState } from 'react';
import { Bot, Play } from 'lucide-react';
import type { Project } from '@shared/types';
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
  kind: 'success' | 'error';
  text: string;
}

export function useQuickActions({
  context,
  projects,
  handlers,
  menuOpen,
}: {
  context: QuickActionContext;
  projects: readonly Project[];
  handlers: QuickActionHandlers;
  menuOpen: boolean;
}) {
  const { t, locale } = useUiTranslation('workbench');
  const [pinnedIds, setPinnedIds] = useState<string[]>(() => readPinnedQuickActionIds());
  const [runningTaskIds, setRunningTaskIds] = useState<ReadonlySet<string>>(() => new Set());
  const [feedback, setFeedback] = useState<QuickActionFeedback | null>(null);
  const feedbackTimer = useRef<number | null>(null);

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

  const showFeedback = useCallback((next: QuickActionFeedback) => {
    setFeedback(next);
    if (feedbackTimer.current !== null) window.clearTimeout(feedbackTimer.current);
    feedbackTimer.current = window.setTimeout(() => {
      setFeedback(null);
      feedbackTimer.current = null;
    }, 3200);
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
        handlers.openPanel(action.target.panelId, action.target.tab);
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
        try {
          await runScheduleNow.mutateAsync(taskId);
          showFeedback({
            kind: 'success',
            text: t('quickActions.scheduleTriggered', { title: action.title }),
          });
          return true;
        } catch (cause) {
          const message =
            cause instanceof Error && cause.message
              ? cause.message
              : t('quickActions.scheduleFailed');
          showFeedback({ kind: 'error', text: message });
          return false;
        } finally {
          setRunningTaskIds((prev) => {
            const next = new Set(prev);
            next.delete(taskId);
            return next;
          });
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
    canRun,
    togglePin,
    dispatch,
  };
}
