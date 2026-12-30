/**
 * @file 提供工作台右侧受控的定时任务详情面板。
 * @implementation 复用 PanelLayoutButtons、Radix Select 任务切换器，按 AI/脚本执行器类型渲染对应表单与运行日志视图。
 * @updated 2026-12-29T22:40:00-08:00
 */
import { useEffect, useMemo, useState } from 'react';
import {
  ArrowUpRight,
  Bot,
  Clock,
  Pause,
  Play,
  Plus,
  RefreshCw,
  Terminal,
  Trash2,
  Zap,
} from 'lucide-react';
import type { Project, Session } from '@shared/types';
import { PanelLayoutButtons } from '@components/panel-layout-buttons';
import { Badge } from '@components/ui/badge';
import { Button } from '@components/ui/button';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@components/ui/select';
import {
  isScheduleActionReady,
  usePanelActionHandlers,
} from '@/app/quick-actions/panel-action-runtime';
import { useUiTranslation } from '@/i18n';
import type { PanelViewProps } from '@/panel-sdk';
import { useCreateSchedule } from '@/use-query/schedules/use-create-schedule';
import { useDeleteSchedule } from '@/use-query/schedules/use-delete-schedule';
import { useRunScheduleNow } from '@/use-query/schedules/use-run-schedule-now';
import { useScheduleRuns } from '@/use-query/schedules/use-schedule-runs';
import { useSchedules } from '@/use-query/schedules/use-schedules';
import { useUpdateSchedule } from '@/use-query/schedules/use-update-schedule';
import { useBootstrap } from '@/use-query/workspace/use-bootstrap';
import { ScheduleForm } from './form';
import { ScheduleHistory } from './history';
import { consumeScheduleHistoryFocus, useScheduleHistoryFocus } from './live-output-store';
import { ScheduleTriggerSection } from './trigger-section';
import { ScriptScheduleForm } from './script-form';
import './schedules.css';
import { AppTooltip } from '@components/ui/tooltip';

export function ScheduleInspectorPanel({
  projectId,
  initialTaskId,
  projects,
  sessions,
  layout,
  onOpenSession,
  onDeleted,
}: {
  projectId: string;
  initialTaskId?: string;
  projects: readonly Project[];
  sessions: readonly Session[];
  layout: Pick<PanelViewProps, 'expanded' | 'expandable' | 'onRequestHide' | 'onRequestExpand'>;
  onOpenSession: (sessionId: string) => void;
  onDeleted?: () => void;
}) {
  const { t, locale } = useUiTranslation('schedules');
  const [selectedId, setSelectedId] = useState<string | undefined>(initialTaskId);
  const [tab, setTab] = useState<'rules' | 'history'>('rules');
  const [creating, setCreating] = useState(false);

  useEffect(() => {
    if (initialTaskId) {
      setSelectedId(initialTaskId);
      setCreating(false);
    }
  }, [initialTaskId]);

  useEffect(() => {
    setCreating(false);
  }, [projectId]);

  const bootstrap = useBootstrap();
  const nativeExecution = bootstrap.data?.capabilities.nativeExecution === true;
  const schedulesQuery = useSchedules(projectId);
  const tasks = useMemo(() => schedulesQuery.data ?? [], [schedulesQuery.data]);
  const aiTasks = useMemo(() => tasks.filter((item) => item.executorKind !== 'script'), [tasks]);
  const activeTask = useMemo(
    () => tasks.find((item) => item.id === selectedId) ?? tasks[0],
    [selectedId, tasks],
  );
  const historyFocus = useScheduleHistoryFocus();
  useEffect(() => {
    if (!historyFocus) return;
    if (!tasks.some((item) => item.id === historyFocus.taskId)) return;
    setCreating(false);
    setSelectedId(historyFocus.taskId);
    setTab('history');
    consumeScheduleHistoryFocus(historyFocus.nonce);
  }, [historyFocus, tasks]);

  const runsQuery = useScheduleRuns(activeTask?.id);

  const createMutation = useCreateSchedule();
  const updateMutation = useUpdateSchedule();
  const deleteMutation = useDeleteSchedule();
  const runNowMutation = useRunScheduleNow();

  const { run: runScheduleAction } = usePanelActionHandlers('atelier.schedule', {
    projectId,
    ready: isScheduleActionReady({ loading: schedulesQuery.isPending }),
    handlers: {
      new: () => {
        setCreating(true);
      },
      refresh: () => {
        void schedulesQuery.refetch();
        if (activeTask?.id) void runsQuery.refetch();
      },
    },
  });

  const formatDateTime = (iso: string) =>
    new Intl.DateTimeFormat(locale, {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(iso));

  return (
    <div className="schedule-right-panel">
      <header className="schedule-right-panel-header">
        <div className="schedule-right-panel-heading">
          {activeTask?.executorKind === 'script' ? (
            <Terminal className="size-4 shrink-0" aria-hidden="true" />
          ) : (
            <Bot className="size-4 shrink-0" aria-hidden="true" />
          )}
          <span className="schedule-right-panel-title">{activeTask?.title ?? t('title')}</span>
        </div>
        <div className="schedule-right-panel-controls">
          {tasks.length > 1 && activeTask ? (
            <Select value={activeTask.id} onValueChange={setSelectedId}>
              <SelectTrigger size="sm" className="w-36" aria-label={t('title')}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent position="popper" align="end">
                {tasks.map((item) => (
                  <SelectItem key={item.id} value={item.id}>
                    {item.executorKind === 'script' ? `[${t('kind.badgeScript')}] ` : ''}
                    {item.title}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          ) : null}
          <AppTooltip content={t('newTask')}>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label={t('newTask')}
              onClick={() => runScheduleAction('new')}
            >
              <Plus className="size-4" aria-hidden="true" />
            </Button>
          </AppTooltip>
          <AppTooltip content={t('actions.refresh')}>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label={t('actions.refresh')}
              disabled={schedulesQuery.isFetching}
              onClick={() => runScheduleAction('refresh')}
            >
              <RefreshCw className="size-4" aria-hidden="true" />
            </Button>
          </AppTooltip>
          <PanelLayoutButtons
            layout={layout}
            expandLabel={t('panel.expand')}
            dockLabel={t('panel.dock')}
            collapseLabel={t('panel.collapse')}
          />
        </div>
      </header>

      <div className="schedule-right-panel-body">
        {creating ? (
          <ScheduleForm
            mode="create"
            defaultProjectId={projectId}
            projects={projects}
            sessions={sessions}
            nativeExecution={nativeExecution}
            pending={createMutation.isPending}
            error={createMutation.error?.message}
            onCreate={(input) => {
              createMutation.mutate(input, {
                onSuccess: (created) => {
                  setCreating(false);
                  setSelectedId(created.id);
                },
              });
            }}
            onCancel={() => setCreating(false)}
          />
        ) : activeTask ? (
          <>
            <div className="schedules-detail-head">
              <div className="schedules-detail-heading">
                <div className="schedules-detail-title-row">
                  <Badge variant="outline">
                    {activeTask.executorKind === 'script'
                      ? t('kind.badgeScript')
                      : t('kind.badgeAgent')}
                  </Badge>
                  <Badge
                    variant={
                      activeTask.status === 'active'
                        ? 'default'
                        : activeTask.status === 'paused'
                          ? 'secondary'
                          : 'outline'
                    }
                  >
                    {t(`status.${activeTask.status}`)}
                  </Badge>
                  <p className="schedules-muted">
                    {activeTask.nextRunAt
                      ? t('meta.nextRun', { time: formatDateTime(activeTask.nextRunAt) })
                      : t('meta.noNextRun')}
                  </p>
                </div>
              </div>
              <div className="schedules-detail-actions">
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  className="shrink-0"
                  disabled={runNowMutation.isPending}
                  onClick={() => {
                    setTab('history');
                    runNowMutation.mutate(activeTask.id);
                  }}
                >
                  <Zap className="size-3.5" aria-hidden="true" />
                  <span>{t('actions.runNow')}</span>
                </Button>
                {activeTask.status === 'active' ? (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="shrink-0"
                    disabled={updateMutation.isPending}
                    onClick={() =>
                      updateMutation.mutate({
                        id: activeTask.id,
                        patch: { expectedUpdatedAt: activeTask.updatedAt, status: 'paused' },
                      })
                    }
                  >
                    <Pause className="size-3.5" aria-hidden="true" />
                    <span>{t('actions.pause')}</span>
                  </Button>
                ) : (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="shrink-0"
                    disabled={updateMutation.isPending}
                    onClick={() =>
                      updateMutation.mutate({
                        id: activeTask.id,
                        patch: { expectedUpdatedAt: activeTask.updatedAt, status: 'active' },
                      })
                    }
                  >
                    <Play className="size-3.5" aria-hidden="true" />
                    <span>{t('actions.resume')}</span>
                  </Button>
                )}
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="shrink-0"
                  disabled={deleteMutation.isPending}
                  onClick={() => {
                    deleteMutation.mutate(activeTask.id, {
                      onSuccess: () => {
                        setSelectedId(undefined);
                        onDeleted?.();
                      },
                    });
                  }}
                >
                  <Trash2 className="size-3.5" aria-hidden="true" />
                  <span>{t('actions.delete')}</span>
                </Button>
              </div>
            </div>

            <div className="schedules-tabs" role="tablist">
              <button
                type="button"
                role="tab"
                aria-selected={tab === 'rules'}
                className={tab === 'rules' ? 'schedules-tab schedules-tab-active' : 'schedules-tab'}
                onClick={() => setTab('rules')}
              >
                {t('tabs.rules')}
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={tab === 'history'}
                className={
                  tab === 'history' ? 'schedules-tab schedules-tab-active' : 'schedules-tab'
                }
                onClick={() => setTab('history')}
              >
                {t('tabs.history')}
              </button>
            </div>

            {tab === 'rules' ? (
              <>
                {activeTask.executorKind === 'script' ? (
                  <ScriptScheduleForm
                    mode="edit"
                    task={activeTask}
                    projects={projects}
                    aiTasks={aiTasks}
                    pending={updateMutation.isPending}
                    error={
                      updateMutation.error?.message ??
                      runNowMutation.error?.message ??
                      deleteMutation.error?.message
                    }
                    onUpdate={(id, patch) => updateMutation.mutate({ id, patch })}
                  />
                ) : (
                  <ScheduleForm
                    mode="edit"
                    task={activeTask}
                    projects={projects}
                    sessions={sessions}
                    nativeExecution={nativeExecution}
                    pending={updateMutation.isPending}
                    error={
                      updateMutation.error?.message ??
                      runNowMutation.error?.message ??
                      deleteMutation.error?.message
                    }
                    onUpdate={(id, patch) => updateMutation.mutate({ id, patch })}
                  />
                )}
                <ScheduleTriggerSection task={activeTask} />
              </>
            ) : (
              <ScheduleHistory
                runs={runsQuery.data ?? []}
                loading={runsQuery.isLoading}
                executorKind={activeTask.executorKind}
                onOpenSession={onOpenSession}
              />
            )}

            {activeTask.executorKind !== 'script' && activeTask.targetSessionId ? (
              <div className="schedules-footer-link">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    if (activeTask.targetSessionId) onOpenSession(activeTask.targetSessionId);
                  }}
                >
                  <span>{t('actions.openSession')}</span>
                  <ArrowUpRight className="size-3.5" aria-hidden="true" />
                </Button>
              </div>
            ) : null}
          </>
        ) : (
          <div className="schedules-empty">
            <div className="schedules-empty-icon" aria-hidden="true">
              <Clock className="size-5" />
            </div>
            <h2 className="schedules-empty-title">{t('emptyTitle')}</h2>
            <p className="schedules-empty-copy">{t('emptyDescription')}</p>
          </div>
        )}
      </div>
    </div>
  );
}
