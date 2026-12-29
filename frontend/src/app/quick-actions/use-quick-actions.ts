/**
 * @file 聚合静态面板派生项与动态定时任务投影，提供统一动作分发、Redux 意图派发、执行追踪与本地偏好管理。
 * @implementation 复用 useSchedules 与 useRunScheduleNow 原地触发任务，过滤已结束任务并置顶当前项目任务，通过 Redux panelIntent 派发跨面板子动作。
 * @updated 2026-12-29T04:05:00-08:00
 */
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { Bot, Play, Puzzle } from 'lucide-react';
import {
  reconcileQuickActionPreferences,
  type GitPanelTab,
  type WorkbenchPanelId,
} from '@shared/actions';
import { isHighRiskScheduleScript } from '@shared/schedules';
import { requestScheduleHistoryFocus } from '@/use-query/schedules/live-output-store';
import type { ExternalPluginUpdateAllLocalResponse } from '@shared/plugins';
import type { Project, RunStatus } from '@shared/types';
import { translateError, translateUiMessage, useUiTranslation } from '@/i18n';
import { useGitRepoStatus } from '@/use-query/git/use-git-repo-status';
import { useUpdateAllLocalPlugins } from '@/use-query/plugins/use-update-all-local-plugins';
import { useRunScheduleNow } from '@/use-query/schedules/use-run-schedule-now';
import { useSchedules } from '@/use-query/schedules/use-schedules';
import { useQuickActionPreferences } from '@/use-query/settings/use-quick-action-preferences';
import { useUpdateQuickActionPreferences } from '@/use-query/settings/use-update-quick-action-preferences';
import { getPanelPluginId, panelRequiresOpenedProject } from '../panels/registry';
import { trustedPluginRegistry } from '../plugins';
import { actions as workspaceActions, useAppDispatch, type View } from '../store';
import { buildPanelIntentPayload } from './panel-action-runtime';
import { resolvePluginCommandCopy } from './plugin-command-i18n';
import {
  compareQuickActions,
  deriveStaticQuickActions,
  evaluateQuickActionWhen,
  readPinnedQuickActionIds,
  readQuickActionConfirmOverrides,
  writePinnedQuickActionIds,
  writeQuickActionConfirmOverrides,
  type QuickActionContext,
  type QuickActionItem,
} from './registry';

export interface QuickActionHandlers {
  openPanel: (
    panelId: WorkbenchPanelId,
    options?: { tab?: GitPanelTab; preferCurrentProject?: boolean; skipAutoLaunch?: boolean },
  ) => { projectId?: string } | undefined;
  openView: (view: View) => void;
}

export interface QuickActionFeedback {
  kind: 'running' | 'success' | 'error';
  text: string;
  action?: {
    label: string;
    onClick: () => void;
  };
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

export function formatScheduleRunMeta(
  detail: ScheduleRunEventDetail,
  formatExitCode: (code: number) => string,
): string {
  const parts: string[] = [];
  if (typeof detail.exitCode === 'number') parts.push(formatExitCode(detail.exitCode));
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

export function formatUpdateAllLocalFeedback(
  result: ExternalPluginUpdateAllLocalResponse,
  tPlugins: (key: string, params?: Record<string, string | number>) => string,
): QuickActionFeedback {
  const parts: string[] = [];
  if (
    result.updatedCount === 0 &&
    result.needsConfirmationCount === 0 &&
    result.failedCount === 0
  ) {
    parts.push(tPlugins('external.updateAllLocalAllUpToDate', { count: result.total }));
  } else {
    parts.push(
      tPlugins('external.updateAllLocalSummary', {
        updated: result.updatedCount,
        upToDate: result.upToDateCount,
      }),
    );
  }
  if (result.needsConfirmationCount > 0) {
    parts.push(
      tPlugins('external.updateAllLocalNeedsConfirm', {
        count: result.needsConfirmationCount,
      }),
    );
  }
  if (result.failedCount > 0) {
    parts.push(tPlugins('external.updateAllLocalFailed', { count: result.failedCount }));
  }
  return {
    kind: result.failedCount > 0 ? 'error' : 'success',
    text: parts.join(' '),
  };
}

export function useQuickActions({
  context,
  sessionId,
  currentProjectId,
  projects,
  handlers,
  isPluginEnabled,
}: {
  context: QuickActionContext;
  sessionId?: string;
  currentProjectId?: string;
  projects: readonly Project[];
  handlers: QuickActionHandlers;
  isPluginEnabled?: (pluginId: string, projectId?: string | null) => boolean;
}) {
  const { t, locale } = useUiTranslation('workbench');
  const { t: tPlugins } = useUiTranslation('plugins');
  const reduxDispatch = useAppDispatch();
  const [pinnedIds, setPinnedIds] = useState<string[]>(() => readPinnedQuickActionIds());
  const [confirmOverrides, setConfirmOverrides] = useState<Record<string, boolean>>(() =>
    readQuickActionConfirmOverrides(),
  );
  const pinnedIdsRef = useRef<string[]>(pinnedIds);
  const confirmOverridesRef = useRef<Record<string, boolean>>(confirmOverrides);
  const hydratedPreferencesRef = useRef(false);
  const hasLocalPreferenceMutationRef = useRef(false);
  const [runningTaskIds, setRunningTaskIds] = useState<ReadonlySet<string>>(() => new Set());
  const [feedback, setFeedback] = useState<QuickActionFeedback | null>(null);
  const feedbackTimer = useRef<number | null>(null);
  const trackedTasksRef = useRef<Map<string, { title: string; timeoutId: number }>>(new Map());
  const updatingLocalPluginsRef = useRef(false);

  const schedulesQuery = useSchedules();
  const pluginCommands = useSyncExternalStore(
    trustedPluginRegistry.subscribeCommands,
    trustedPluginRegistry.getCommands,
    trustedPluginRegistry.getCommands,
  );
  const runScheduleNow = useRunScheduleNow();
  const updateAllLocalPlugins = useUpdateAllLocalPlugins();
  const quickActionPreferencesQuery = useQuickActionPreferences();
  const { mutate: saveQuickActionPreferences } = useUpdateQuickActionPreferences();

  useEffect(() => {
    if (
      !quickActionPreferencesQuery.data ||
      hydratedPreferencesRef.current ||
      hasLocalPreferenceMutationRef.current
    ) {
      return;
    }
    hydratedPreferencesRef.current = true;
    const { effective, shouldMigrateToServer } = reconcileQuickActionPreferences(
      quickActionPreferencesQuery.data,
      {
        version: 1,
        pinnedIds: pinnedIdsRef.current,
        confirmOverrides: confirmOverridesRef.current,
      },
    );
    pinnedIdsRef.current = effective.pinnedIds;
    confirmOverridesRef.current = effective.confirmOverrides;
    setPinnedIds(effective.pinnedIds);
    setConfirmOverrides(effective.confirmOverrides);
    writePinnedQuickActionIds(effective.pinnedIds);
    writeQuickActionConfirmOverrides(effective.confirmOverrides);
    if (shouldMigrateToServer) {
      saveQuickActionPreferences(effective);
    }
  }, [quickActionPreferencesQuery.data, saveQuickActionPreferences]);

  const projectMap = useMemo(() => new Map(projects.map((item) => [item.id, item])), [projects]);
  const activeProject = currentProjectId ? projectMap.get(currentProjectId) : undefined;
  const gitEnabledForProject = !isPluginEnabled || isPluginEnabled('atelier.git', currentProjectId);
  const repoStatus = useGitRepoStatus(
    currentProjectId ?? '',
    gitEnabledForProject && activeProject?.available ? activeProject.path : undefined,
  );
  const gitBehind = repoStatus?.behind ?? 0;
  const gitAhead = repoStatus?.ahead ?? 0;

  const staticActions = useMemo(
    () =>
      deriveStaticQuickActions((key) => translateUiMessage(key), { isPluginEnabled }).map(
        (item) => {
          const override = confirmOverrides[item.id];
          const badge =
            item.id === 'git.pull' && gitBehind > 0
              ? `↓${gitBehind}`
              : item.id === 'git.push' && gitAhead > 0
                ? `↑${gitAhead}`
                : item.badge;
          const requiresConfirm = override === undefined ? item.requiresConfirm : override;
          return badge !== item.badge || requiresConfirm !== item.requiresConfirm
            ? { ...item, badge, requiresConfirm }
            : item;
        },
      ),
    // oxlint-disable-next-line react/exhaustive-deps -- translateUiMessage reads module-level locale; keep locale to recompute labels on language switch
    [confirmOverrides, gitAhead, gitBehind, isPluginEnabled, locale],
  );

  const dynamicScheduleActions = useMemo<QuickActionItem[]>(() => {
    const tasks = schedulesQuery.data ?? [];
    return tasks
      .filter(
        (task) =>
          task.status !== 'ended' &&
          (isPluginEnabled ? isPluginEnabled('atelier.schedules', task.projectId) : true),
      )
      .map((task) => {
        const actionId = `schedule:${task.id}`;
        const boundProject = task.projectId ? projectMap.get(task.projectId) : undefined;
        const projectAvailable = task.projectId ? Boolean(boundProject?.available) : true;
        const kindLabel =
          task.executorKind === 'script'
            ? t('quickActions.scriptBadge')
            : t('quickActions.aiTaskBadge');
        const disabledReasonKey = !projectAvailable
          ? 'quickActions.reason.noProject'
          : task.status === 'paused'
            ? 'quickActions.reason.taskPaused'
            : undefined;
        const defaultConfirm =
          task.executorKind === 'script' && isHighRiskScheduleScript(task.prompt);
        const requiresConfirm = confirmOverrides[actionId] ?? defaultConfirm;
        return {
          id: actionId,
          group: 'automation' as const,
          title: task.title,
          subtitle: boundProject?.name,
          badge: kindLabel,
          isPaused: task.status === 'paused',
          icon: task.executorKind === 'script' ? Play : Bot,
          order: task.projectId && task.projectId === currentProjectId ? 10 : 20,
          when: [],
          disabledReasonKey,
          requiresConfirm,
          target: { kind: 'schedule-run' as const, taskId: task.id },
          source: 'schedule' as const,
        };
      })
      .sort(compareQuickActions);
  }, [confirmOverrides, currentProjectId, projectMap, isPluginEnabled, schedulesQuery.data, t]);

  const pluginCommandActions = useMemo<QuickActionItem[]>(() => {
    return pluginCommands
      .filter((cmd) => !isPluginEnabled || isPluginEnabled(cmd.pluginId, currentProjectId))
      .map((cmd, idx) => {
        const copy = resolvePluginCommandCopy(cmd, locale);
        return {
          id: `plugin-cmd:${cmd.pluginId}:${cmd.id}`,
          group: 'tools' as const,
          title: copy.title,
          subtitle: copy.subtitle,
          icon: Puzzle,
          order: 90 + idx,
          when: [],
          target: {
            kind: 'plugin-command' as const,
            pluginId: cmd.pluginId,
            commandId: cmd.id,
          },
          source: 'plugin' as const,
        };
      });
  }, [currentProjectId, isPluginEnabled, locale, pluginCommands]);

  const actions = useMemo(
    () => [...dynamicScheduleActions, ...staticActions, ...pluginCommandActions],
    [dynamicScheduleActions, pluginCommandActions, staticActions],
  );

  const pinnedActions = useMemo(
    () =>
      pinnedIds
        .map((id) => actions.find((action) => action.id === id))
        .filter((action): action is QuickActionItem => action !== undefined),
    [actions, pinnedIds],
  );

  const dismissFeedback = useCallback(() => {
    if (feedbackTimer.current !== null) {
      window.clearTimeout(feedbackTimer.current);
      feedbackTimer.current = null;
    }
    setFeedback(null);
  }, []);

  const openScheduleLogs = useCallback(
    (taskId: string) => {
      requestScheduleHistoryFocus(taskId);
      const opened = handlers.openPanel('atelier.schedule', { preferCurrentProject: true });
      if (!opened?.projectId) {
        handlers.openView('schedules');
      }
      dismissFeedback();
    },
    [dismissFeedback, handlers],
  );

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
      const meta = formatScheduleRunMeta(detail, (code) => t('quickActions.exitCode', { code }));
      const viewLogsAction = {
        label: t('quickActions.viewScheduleLogs'),
        onClick: () => openScheduleLogs(taskId),
      };
      if (detail.status === 'completed') {
        showFeedback(
          {
            kind: 'success',
            text: t('quickActions.scheduleCompleted', { title, meta }),
            action: viewLogsAction,
          },
          5000,
        );
      } else {
        showFeedback(
          {
            kind: 'error',
            text: t('quickActions.scheduleFailedDetail', { title, meta }),
            action: viewLogsAction,
          },
          6000,
        );
      }
    };

    window.addEventListener('atelier:schedule-run-updated', onScheduleRunUpdated);
    return () => {
      window.removeEventListener('atelier:schedule-run-updated', onScheduleRunUpdated);
    };
  }, [openScheduleLogs, showFeedback, t]);

  useEffect(() => {
    const tracked = trackedTasksRef.current;
    return () => {
      if (feedbackTimer.current !== null) window.clearTimeout(feedbackTimer.current);
      for (const entry of tracked.values()) window.clearTimeout(entry.timeoutId);
      tracked.clear();
    };
  }, []);

  const togglePin = useCallback(
    (id: string) => {
      hasLocalPreferenceMutationRef.current = true;
      const previous = pinnedIdsRef.current;
      const next = previous.includes(id)
        ? previous.filter((item) => item !== id)
        : [...previous, id];
      pinnedIdsRef.current = next;
      setPinnedIds(next);
      writePinnedQuickActionIds(next);
      saveQuickActionPreferences({
        version: 1,
        pinnedIds: next,
        confirmOverrides: confirmOverridesRef.current,
      });
    },
    [saveQuickActionPreferences],
  );

  const toggleConfirmOverride = useCallback(
    (id: string, currentValue: boolean) => {
      hasLocalPreferenceMutationRef.current = true;
      const next = { ...confirmOverridesRef.current, [id]: !currentValue };
      confirmOverridesRef.current = next;
      setConfirmOverrides(next);
      writeQuickActionConfirmOverrides(next);
      saveQuickActionPreferences({
        version: 1,
        pinnedIds: pinnedIdsRef.current,
        confirmOverrides: next,
      });
    },
    [saveQuickActionPreferences],
  );

  const canRun = useCallback(
    (action: QuickActionItem) =>
      evaluateQuickActionWhen(action.when, context, action.disabledReasonKey),
    [context],
  );

  const execute = useCallback(
    async (action: QuickActionItem) => {
      const check = evaluateQuickActionWhen(action.when, context, action.disabledReasonKey);
      if (!check.ok) return false;

      if (action.target.kind === 'panel') {
        const { panelId, tab, panelAction } = action.target;
        const panelPluginId = getPanelPluginId(panelId);
        if (isPluginEnabled && !isPluginEnabled(panelPluginId, currentProjectId)) return false;
        const opened = handlers.openPanel(panelId, {
          tab,
          preferCurrentProject: Boolean(panelAction),
          skipAutoLaunch: Boolean(panelAction),
        });
        const requiresOpenedProject = panelRequiresOpenedProject(panelId);
        if (requiresOpenedProject && !opened?.projectId) return false;
        const intentPayload = buildPanelIntentPayload(panelId, panelAction, {
          projectId: opened?.projectId ?? currentProjectId,
          sessionId,
        });
        if (intentPayload) {
          reduxDispatch(workspaceActions.requestPanelIntent(intentPayload));
        }
        return true;
      }

      if (action.target.kind === 'plugin-command') {
        const { pluginId, commandId } = action.target;
        if (isPluginEnabled && !isPluginEnabled(pluginId, currentProjectId)) return false;
        const cmd = trustedPluginRegistry
          .getCommands()
          .find((item) => item.pluginId === pluginId && item.id === commandId);
        if (!cmd) return false;
        try {
          await cmd.run();
          return true;
        } catch (cause) {
          const message = cause instanceof Error && cause.message ? cause.message : String(cause);
          showFeedback({ kind: 'error', text: message }, 5000);
          return false;
        }
      }

      if (action.target.kind === 'view') {
        if (
          action.target.view === 'schedules' &&
          isPluginEnabled &&
          !isPluginEnabled('atelier.schedules', currentProjectId)
        ) {
          return false;
        }
        handlers.openView(action.target.view);
        return true;
      }

      if (action.target.kind === 'plugins-update-local') {
        if (updatingLocalPluginsRef.current) return false;
        updatingLocalPluginsRef.current = true;
        showFeedback({ kind: 'running', text: tPlugins('external.updatingAllLocal') });
        try {
          const result = await updateAllLocalPlugins.mutateAsync();
          showFeedback(formatUpdateAllLocalFeedback(result, tPlugins), 6000);
          return true;
        } catch (cause) {
          showFeedback(
            {
              kind: 'error',
              text: translateError(cause, tPlugins('error.toggleFailed')),
            },
            6000,
          );
          return false;
        } finally {
          updatingLocalPluginsRef.current = false;
        }
      }

      if (action.target.kind === 'schedule-run') {
        const { taskId } = action.target;
        const task = (schedulesQuery.data ?? []).find((item) => item.id === taskId);
        if (
          isPluginEnabled &&
          !isPluginEnabled('atelier.schedules', task?.projectId ?? currentProjectId)
        ) {
          return false;
        }
        if (runningTaskIds.has(taskId)) return false;

        setRunningTaskIds((prev) => new Set(prev).add(taskId));
        showFeedback({
          kind: 'running',
          text: t('quickActions.scheduleRunning', { title: action.title }),
          action: {
            label: t('quickActions.viewScheduleLogs'),
            onClick: () => openScheduleLogs(taskId),
          },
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
    [
      context,
      currentProjectId,
      handlers,
      isPluginEnabled,
      reduxDispatch,
      runScheduleNow,
      runningTaskIds,
      schedulesQuery.data,
      sessionId,
      openScheduleLogs,
      showFeedback,
      t,
      tPlugins,
      updateAllLocalPlugins,
    ],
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
    toggleConfirmOverride,
    dispatch: execute,
  };
}
