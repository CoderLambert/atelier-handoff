/**
 * @file 提供工作台自动化定时任务的全局管理页面。
 * @implementation 采用 AI/脚本双 Tab 分类、左侧健康度双行紧凑卡片（含悬停快跑）、右侧四格核心状态摘要条与可折叠运行时间线。
 * @updated 2026-12-26T12:20:00-06:00
 */
import { useMemo, useState } from 'react';
import {
  ArrowUpRight,
  Bot,
  Clock,
  MoreHorizontal,
  Pause,
  Play,
  Plus,
  Terminal,
  Trash2,
  Zap,
} from 'lucide-react';
import type { Project, ScheduledTask, ScheduleExecutorKind, Session } from '@shared/types';
import { Badge } from '@components/ui/badge';
import { Button } from '@components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@components/ui/dropdown-menu';
import { EmptyState } from '@components/ui/empty-state';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@components/ui/select';
import { Tabs, TabsList, TabsTrigger } from '@components/ui/tabs';
import { assertNever } from '@shared/errors';
import { translateDynamic, useUiTranslation } from '@/i18n';
import { useCreateSchedule } from '@/use-query/schedules/use-create-schedule';
import { useDeleteSchedule } from '@/use-query/schedules/use-delete-schedule';
import { useRunScheduleNow } from '@/use-query/schedules/use-run-schedule-now';
import { useScheduleRuns } from '@/use-query/schedules/use-schedule-runs';
import { useSchedules } from '@/use-query/schedules/use-schedules';
import { useUpdateSchedule } from '@/use-query/schedules/use-update-schedule';
import { useBootstrap } from '@/use-query/workspace/use-bootstrap';
import { formatScheduleSummary } from './card';
import { ScheduleForm } from './form';
import { ScheduleHistory } from './history';
import { ScheduleTriggerSection } from './trigger-section';
import { ScriptScheduleForm } from './script-form';
import './schedules.css';

const ALL_PROJECTS = '__all__';

function statusBadgeVariant(status: ScheduledTask['status']) {
  if (status === 'active') return 'default' as const;
  if (status === 'paused') return 'secondary' as const;
  return 'outline' as const;
}

function formatCompactCadence(
  task: Pick<ScheduledTask, 'timing'>,
  t: (key: string) => string,
): string {
  const { timing } = task;
  switch (timing.kind) {
    case 'manual':
      return t('timing.manual');
    case 'daily':
      return `${t('timing.daily')} ${timing.time}`;
    case 'weekly': {
      const days = timing.weekdays.map((day) => t(`weekday.${day}`)).join(' / ');
      return `${t('timing.weekly')} ${days} ${timing.time}`;
    }
    case 'interval':
      return `${t('timing.interval')} ${Math.round(timing.everySeconds / 60)}m`;
    case 'once':
      return t('timing.once');
    case 'cron':
      return timing.expression;
    default:
      return assertNever(timing);
  }
}

function formatRelativeCountdown(iso: string, locale: string): string {
  const diffSec = Math.round((new Date(iso).getTime() - Date.now()) / 1000);
  const abs = Math.abs(diffSec);
  const rtf = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' });
  if (abs < 60) return rtf.format(diffSec, 'second');
  if (abs < 3600) return rtf.format(Math.round(diffSec / 60), 'minute');
  if (abs < 86400) return rtf.format(Math.round(diffSec / 3600), 'hour');
  return rtf.format(Math.round(diffSec / 86400), 'day');
}

export default function SchedulesPage({
  projects,
  sessions,
  projectId,
  onOpenSession,
}: {
  projects: readonly Project[];
  sessions: readonly Session[];
  projectId?: string;
  onOpenSession: (sessionId: string) => void;
}) {
  const { t, locale } = useUiTranslation('schedules');
  const [filterProjectId, setFilterProjectId] = useState<string>('');
  const [activeKind, setActiveKind] = useState<ScheduleExecutorKind>('agent');
  const bootstrap = useBootstrap();
  const nativeExecution = bootstrap.data?.capabilities.nativeExecution === true;
  const [selectedId, setSelectedId] = useState<string | undefined>(undefined);
  const [creating, setCreating] = useState(false);
  const [tab, setTab] = useState<'rules' | 'history'>('rules');

  const schedulesQuery = useSchedules(filterProjectId || undefined);
  const allTasks = useMemo(() => schedulesQuery.data ?? [], [schedulesQuery.data]);

  const agentTasks = useMemo(
    () => allTasks.filter((item) => item.executorKind !== 'script'),
    [allTasks],
  );
  const scriptTasks = useMemo(
    () => allTasks.filter((item) => item.executorKind === 'script'),
    [allTasks],
  );
  const tasks = activeKind === 'script' ? scriptTasks : agentTasks;

  const activeTask = useMemo(
    () => (creating ? undefined : (tasks.find((item) => item.id === selectedId) ?? tasks[0])),
    [creating, selectedId, tasks],
  );
  const runsQuery = useScheduleRuns(activeTask?.id);
  const latestRun = runsQuery.data?.[0];

  const createMutation = useCreateSchedule();
  const updateMutation = useUpdateSchedule();
  const deleteMutation = useDeleteSchedule();
  const runNowMutation = useRunScheduleNow();

  const projectNames = useMemo(
    () => new Map(projects.map((item) => [item.id, item.name])),
    [projects],
  );

  const formatDateTime = (iso: string) =>
    new Intl.DateTimeFormat(locale, {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(iso));

  const formatNotifySummary = (task: ScheduledTask) => {
    const policyMap: Record<ScheduledTask['notifyPolicy'], string> = {
      always: t('notify.always'),
      on_error: t('notify.onError'),
      on_attention: t('notify.onAttention'),
      on_change: t('notify.onChange'),
      never: t('notify.never'),
    };
    const base = policyMap[task.notifyPolicy];
    const extras = [
      task.notifyTelegram ? 'Telegram' : null,
      task.callbackTaskId ? 'AI 回调' : null,
    ].filter(Boolean);
    return extras.length > 0 ? `${base} → ${extras.join(' + ')}` : base;
  };

  const mutationError =
    createMutation.error?.message ??
    updateMutation.error?.message ??
    deleteMutation.error?.message ??
    runNowMutation.error?.message;

  const startCreating = () => {
    setCreating(true);
    setTab('rules');
  };

  const handleKindChange = (value: string) => {
    const nextKind = value as ScheduleExecutorKind;
    setActiveKind(nextKind);
    setCreating(false);
    setSelectedId(undefined);
    setTab('rules');
  };

  const newButtonLabel = activeKind === 'script' ? t('newScriptTask') : t('newAgentTask');

  return (
    <div className="schedules-page">
      <div className="schedules-page-inner">
        <header className="schedules-header">
          <div className="schedules-heading">
            <div className="schedules-heading-mark" aria-hidden="true">
              <Clock className="size-5" />
            </div>
            <div className="schedules-heading-copy">
              <h1 className="schedules-title">{t('title')}</h1>
              <p className="schedules-subtitle">{t('subtitle')}</p>
            </div>
          </div>

          <div className="schedules-header-actions">
            <Select
              value={filterProjectId || ALL_PROJECTS}
              onValueChange={(value) => setFilterProjectId(value === ALL_PROJECTS ? '' : value)}
            >
              <SelectTrigger className="w-44" aria-label={t('fields.project')}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent position="popper" align="end">
                <SelectItem value={ALL_PROJECTS}>{t('meta.allProjects')}</SelectItem>
                {projects.map((item) => (
                  <SelectItem key={item.id} value={item.id}>
                    {item.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>

            <Button
              type="button"
              className="shrink-0"
              onClick={startCreating}
              disabled={projects.length === 0}
            >
              <Plus className="size-4" aria-hidden="true" />
              <span>{newButtonLabel}</span>
            </Button>
          </div>
        </header>

        <div className="schedules-kind-bar">
          <Tabs value={activeKind} onValueChange={handleKindChange} variant="pill">
            <TabsList>
              <TabsTrigger value="agent">
                <Bot className="size-3.5" aria-hidden="true" />
                <span>{t('kind.agent')}</span>
                <span className="schedules-kind-count">{agentTasks.length}</span>
              </TabsTrigger>
              <TabsTrigger value="script">
                <Terminal className="size-3.5" aria-hidden="true" />
                <span>{t('kind.script')}</span>
                <span className="schedules-kind-count">{scriptTasks.length}</span>
              </TabsTrigger>
            </TabsList>
          </Tabs>
        </div>

        <div className="schedules-layout">
          <aside className="schedules-list-pane" aria-label={t('title')}>
            <div className="schedules-list-header">
              <span className="schedules-list-count">
                {t('meta.taskCount', { count: tasks.length })}
              </span>
            </div>

            {tasks.length === 0 && !schedulesQuery.isLoading ? (
              <EmptyState
                icon={activeKind === 'script' ? <Terminal /> : <Bot />}
                title={activeKind === 'script' ? t('emptyScriptTitle') : t('emptyTitle')}
                description={
                  activeKind === 'script' ? t('emptyScriptDescription') : t('emptyDescription')
                }
                className="border-0 bg-transparent px-4 py-10"
                action={
                  !creating && projects.length > 0 ? (
                    <Button type="button" variant="outline" size="sm" onClick={startCreating}>
                      <Plus className="size-3.5" aria-hidden="true" />
                      <span>{newButtonLabel}</span>
                    </Button>
                  ) : null
                }
              />
            ) : (
              <ul className="schedules-task-list">
                {tasks.map((task) => {
                  const selected = !creating && activeTask?.id === task.id;
                  const failing = task.status === 'active' && task.consecutiveFailures > 0;
                  const dotClass =
                    task.status !== 'active'
                      ? 'schedules-health-dot schedules-health-dot-paused'
                      : failing
                        ? 'schedules-health-dot schedules-health-dot-fail'
                        : 'schedules-health-dot schedules-health-dot-ok';
                  const fullSummary = formatScheduleSummary(task, (key) =>
                    translateDynamic('schedules', key),
                  );
                  const compactCadence = formatCompactCadence(task, (key) =>
                    translateDynamic('schedules', key),
                  );
                  const nextRunLabel = task.nextRunAt
                    ? formatRelativeCountdown(task.nextRunAt, locale)
                    : t('meta.noNextRun');

                  return (
                    <li key={task.id} className="schedules-task-item">
                      <button
                        type="button"
                        className={
                          selected
                            ? 'schedules-task-row schedules-task-row-active'
                            : 'schedules-task-row'
                        }
                        onClick={() => {
                          setCreating(false);
                          setSelectedId(task.id);
                        }}
                      >
                        <div className="schedules-task-row-top">
                          <span className="schedules-task-name-wrap">
                            <span className={dotClass} aria-hidden="true" />
                            <span className="schedules-task-name">{task.title}</span>
                          </span>
                          <Badge
                            variant={failing ? 'destructive' : statusBadgeVariant(task.status)}
                            className="shrink-0"
                          >
                            {failing ? t('meta.lastFailed') : t(`status.${task.status}`)}
                          </Badge>
                        </div>
                        <div className="schedules-task-row-meta schedules-task-row-meta-compact">
                          <span className="schedules-task-project" title={fullSummary}>
                            {compactCadence} · {projectNames.get(task.projectId) ?? task.projectId}
                          </span>
                          <span
                            className="schedules-task-next"
                            title={task.nextRunAt ? formatDateTime(task.nextRunAt) : undefined}
                          >
                            {nextRunLabel}
                          </span>
                        </div>
                      </button>
                      <button
                        type="button"
                        className="schedules-quick-run"
                        title={t('actions.runNow')}
                        aria-label={`${t('actions.runNow')}: ${task.title}`}
                        disabled={runNowMutation.isPending}
                        onClick={(event) => {
                          event.stopPropagation();
                          setCreating(false);
                          setSelectedId(task.id);
                          setTab('history');
                          runNowMutation.mutate(task.id);
                        }}
                      >
                        <Play className="size-3" aria-hidden="true" />
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </aside>

          <section className="schedules-detail-pane">
            {creating ? (
              <div className="schedules-detail-body">
                <div className="schedules-detail-head">
                  <div>
                    <h2 className="schedules-detail-title">{newButtonLabel}</h2>
                    <p className="schedules-muted">
                      {activeKind === 'script' ? t('emptyScriptDescription') : t('subtitle')}
                    </p>
                  </div>
                </div>
                {activeKind === 'script' ? (
                  <ScriptScheduleForm
                    mode="create"
                    projects={projects}
                    aiTasks={agentTasks}
                    defaultProjectId={filterProjectId || projectId || projects[0]?.id}
                    pending={createMutation.isPending}
                    error={createMutation.error?.message}
                    onCancel={() => setCreating(false)}
                    onCreate={(input) => {
                      createMutation.mutate(input, {
                        onSuccess: (created) => {
                          setCreating(false);
                          setSelectedId(created.id);
                          setTab('rules');
                        },
                      });
                    }}
                  />
                ) : (
                  <ScheduleForm
                    mode="create"
                    projects={projects}
                    sessions={sessions}
                    defaultProjectId={filterProjectId || projectId || projects[0]?.id}
                    nativeExecution={nativeExecution}
                    pending={createMutation.isPending}
                    error={createMutation.error?.message}
                    onCancel={() => setCreating(false)}
                    onCreate={(input) => {
                      createMutation.mutate(input, {
                        onSuccess: (created) => {
                          setCreating(false);
                          setSelectedId(created.id);
                          setTab('rules');
                        },
                      });
                    }}
                  />
                )}
              </div>
            ) : activeTask ? (
              <div className="schedules-detail-body">
                <div className="schedules-detail-head">
                  <div className="schedules-detail-heading">
                    <div className="schedules-detail-title-row">
                      <h2 className="schedules-detail-title">{activeTask.title}</h2>
                      <Badge variant="outline" className="shrink-0">
                        {activeTask.executorKind === 'script'
                          ? t('kind.badgeScript')
                          : t('kind.badgeAgent')}
                      </Badge>
                      <Badge variant={statusBadgeVariant(activeTask.status)} className="shrink-0">
                        {t(`status.${activeTask.status}`)}
                      </Badge>
                    </div>
                    <p className="schedules-muted">
                      {projectNames.get(activeTask.projectId) ?? activeTask.projectId}
                    </p>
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
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          className="shrink-0 px-2"
                          aria-label={t('meta.moreActions')}
                        >
                          <MoreHorizontal className="size-4" aria-hidden="true" />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        <DropdownMenuItem
                          className="text-destructive focus:text-destructive"
                          disabled={deleteMutation.isPending}
                          onSelect={() => {
                            deleteMutation.mutate(activeTask.id, {
                              onSuccess: () => setSelectedId(undefined),
                            });
                          }}
                        >
                          <Trash2 className="size-3.5 mr-2" aria-hidden="true" />
                          <span>{t('actions.delete')}</span>
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </div>
                </div>

                {/* 4-cell compact meta strip */}
                <div className="schedules-meta-strip">
                  <div className="schedules-meta-cell">
                    <span className="schedules-meta-cell-label">{t('meta.cadenceLabel')}</span>
                    <span
                      className="schedules-meta-cell-value"
                      title={formatScheduleSummary(activeTask, (key) =>
                        translateDynamic('schedules', key),
                      )}
                    >
                      {formatCompactCadence(activeTask, (key) =>
                        translateDynamic('schedules', key),
                      )}{' '}
                      · {activeTask.timeZone}
                    </span>
                  </div>
                  <div className="schedules-meta-cell">
                    <span className="schedules-meta-cell-label">{t('meta.nextRunLabel')}</span>
                    <span
                      className="schedules-meta-cell-value"
                      title={
                        activeTask.nextRunAt ? formatDateTime(activeTask.nextRunAt) : undefined
                      }
                    >
                      {activeTask.nextRunAt
                        ? `${formatRelativeCountdown(activeTask.nextRunAt, locale)} (${formatDateTime(activeTask.nextRunAt)})`
                        : t('meta.noNextRun')}
                    </span>
                  </div>
                  <div className="schedules-meta-cell">
                    <span className="schedules-meta-cell-label">{t('meta.lastResultLabel')}</span>
                    <span
                      className={
                        latestRun?.status === 'failed'
                          ? 'schedules-meta-cell-value schedules-meta-cell-err'
                          : latestRun?.status === 'completed'
                            ? 'schedules-meta-cell-value schedules-meta-cell-ok'
                            : 'schedules-meta-cell-value'
                      }
                    >
                      {!latestRun
                        ? t('meta.neverRan')
                        : `${latestRun.status === 'failed' ? '✗' : '✓'} ${
                            latestRun.exitCode !== null
                              ? `${t('history.exitCode', { code: latestRun.exitCode })} · `
                              : ''
                          }${
                            latestRun.durationMs !== null
                              ? latestRun.durationMs < 1000
                                ? `${latestRun.durationMs}ms`
                                : `${(latestRun.durationMs / 1000).toFixed(1)}s`
                              : t(`runStatus.${latestRun.status}`)
                          }`}
                    </span>
                  </div>
                  <div className="schedules-meta-cell">
                    <span className="schedules-meta-cell-label">{t('meta.notifyLabel')}</span>
                    <span className="schedules-meta-cell-value">
                      {formatNotifySummary(activeTask)}
                    </span>
                  </div>
                </div>

                <Tabs
                  value={tab}
                  onValueChange={(value) => setTab(value as 'rules' | 'history')}
                  variant="underline"
                >
                  <TabsList className="w-full">
                    <TabsTrigger value="rules">{t('tabs.rules')}</TabsTrigger>
                    <TabsTrigger value="history">{t('tabs.history')}</TabsTrigger>
                  </TabsList>
                </Tabs>

                {tab === 'rules' ? (
                  <>
                    {activeTask.executorKind === 'script' ? (
                      <ScriptScheduleForm
                        mode="edit"
                        task={activeTask}
                        projects={projects}
                        aiTasks={agentTasks}
                        pending={updateMutation.isPending}
                        error={mutationError}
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
                        error={mutationError}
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
              </div>
            ) : (
              <div className="schedules-empty schedules-detail-empty">
                <div className="schedules-empty-icon" aria-hidden="true">
                  {activeKind === 'script' ? (
                    <Terminal className="size-5" />
                  ) : (
                    <Clock className="size-5" />
                  )}
                </div>
                <p className="schedules-empty-copy">{t('meta.selectPrompt')}</p>
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}

export {
  ScheduledRunBanner,
  ScheduledTaskCard,
  parseScheduledTaskFromTool,
  formatScheduleSummary,
} from './card';
export { ScheduleInspectorPanel } from './panel';
