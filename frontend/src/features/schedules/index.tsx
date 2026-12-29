/**
 * @file 提供工作台自动化定时任务的全局管理页面。
 * @implementation 采用 AI/脚本双 Tab 分类、左侧健康度双行紧凑卡片（含悬停快跑）、右侧四格核心状态摘要条与可折叠运行时间线。
 * @updated 2026-12-29T04:05:00-08:00
 */
import { useEffect, useMemo, useState } from 'react';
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@components/ui/select';
import { Tabs, TabsList, TabsTrigger } from '@components/ui/tabs';
import { useUiTranslation } from '@/i18n';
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
import { statusBadgeVariant } from './schedule-helpers';
import { ScheduleListPane } from './schedule-list-pane';
import { ScheduleMetaStrip } from './schedule-meta-strip';
import './schedules.css';

const ALL_PROJECTS = '__all__';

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

  const historyFocus = useScheduleHistoryFocus();
  useEffect(() => {
    if (!historyFocus) return;
    const matched = allTasks.find((item) => item.id === historyFocus.taskId);
    if (!matched) return;
    setActiveKind(matched.executorKind === 'script' ? 'script' : 'agent');
    setCreating(false);
    setSelectedId(matched.id);
    setTab('history');
    consumeScheduleHistoryFocus(historyFocus.nonce);
  }, [allTasks, historyFocus]);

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
          <ScheduleListPane
            tasks={tasks}
            loading={schedulesQuery.isLoading}
            creating={creating}
            activeKind={activeKind}
            activeTaskId={activeTask?.id}
            hasProjects={projects.length > 0}
            newButtonLabel={newButtonLabel}
            projectNames={projectNames}
            runNowPending={runNowMutation.isPending}
            formatDateTime={formatDateTime}
            onStartCreating={startCreating}
            onSelectTask={(taskId) => {
              setCreating(false);
              setSelectedId(taskId);
            }}
            onQuickRun={(taskId) => {
              setCreating(false);
              setSelectedId(taskId);
              setTab('history');
              runNowMutation.mutate(taskId);
            }}
          />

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

                <ScheduleMetaStrip
                  task={activeTask}
                  latestRun={latestRun}
                  formatDateTime={formatDateTime}
                  formatNotifySummary={formatNotifySummary}
                />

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
export {
  clearLiveScriptOutput,
  publishLiveScriptOutputEvent,
  requestScheduleHistoryFocus,
} from './live-output-store';
