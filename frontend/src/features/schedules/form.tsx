/**
 * @file 提供定时任务规则的新建与编辑表单组件。
 * @implementation 编排基础任务字段、目标会话选择与提交荷载，调度时间与高级权限策略分别委托至 timing-section.tsx 与 form-advanced.tsx。
 * @updated 2026-12-04T08:00:00Z
 */
import { useEffect, useState, type FormEvent } from 'react';
import type {
  CreateScheduledTaskInput,
  Project,
  ReasoningEffort,
  ScheduledTask,
  ScheduleExecutionPreference,
  ScheduleMisfirePolicy,
  ScheduleNotifyPolicy,
  ScheduleOverlapPolicy,
  ScheduleTargetMode,
  Session,
  UpdateScheduledTaskInput,
} from '@shared/types';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { useChannelProjectSessions } from '@/use-query/channels/use-channel-project-sessions';
import { useAppConfig } from '@/use-query/settings/use-app-config';
import { useGatewayModels } from '@/use-query/settings/use-gateway-models';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useUiTranslation } from '@/i18n';
import { ScheduleFormAdvanced } from './form-advanced';
import {
  applyScheduleTimingToState,
  buildScheduleTiming,
  createInitialTimingState,
  defaultTimeZone,
} from './timing-helpers';
import { ScheduleTimingSection } from './timing-section';

export function ScheduleForm({
  mode,
  task,
  projects,
  sessions,
  defaultProjectId,
  nativeExecution = false,
  pending,
  error,
  onCreate,
  onUpdate,
  onCancel,
}: {
  mode: 'create' | 'edit';
  task?: ScheduledTask;
  projects: readonly Project[];
  sessions: readonly Session[];
  defaultProjectId?: string;
  nativeExecution?: boolean;
  pending: boolean;
  error?: string;
  onCreate?: (input: CreateScheduledTaskInput) => void;
  onUpdate?: (id: string, patch: UpdateScheduledTaskInput) => void;
  onCancel?: () => void;
}) {
  const { t } = useUiTranslation('schedules');
  const [projectId, setProjectId] = useState(
    task?.projectId ?? defaultProjectId ?? projects[0]?.id ?? '',
  );
  const [title, setTitle] = useState(task?.title ?? '');
  const [slug, setSlug] = useState(task?.slug ?? '');
  const [prompt, setPrompt] = useState(task?.prompt ?? '');
  const [targetMode, setTargetMode] = useState<ScheduleTargetMode>(task?.targetMode ?? 'new_once');
  const [targetSessionId, setTargetSessionId] = useState(task?.targetSessionId ?? '');
  const [timingState, setTimingState] = useState(() =>
    createInitialTimingState(task, {
      kind: 'daily',
      everyMinutes: 30,
      cronExpression: '0 9 * * 1-5',
    }),
  );
  const [model, setModel] = useState<string>(task?.model ?? '');
  const [effort, setEffort] = useState<ReasoningEffort | ''>(task?.effort ?? '');
  const [permissionMode, setPermissionMode] = useState<'readonly' | 'edit'>(
    task?.mode ?? 'readonly',
  );
  const [executionPreference, setExecutionPreference] = useState<ScheduleExecutionPreference>(
    task?.executionPreference ?? 'project-v1',
  );
  const [automaticApproval, setAutomaticApproval] = useState(task?.approvalMode === 'automatic');
  const [misfirePolicy, setMisfirePolicy] = useState<ScheduleMisfirePolicy>(
    task?.misfirePolicy ?? 'run_once',
  );
  const [overlapPolicy, setOverlapPolicy] = useState<ScheduleOverlapPolicy>(
    task?.overlapPolicy ?? 'skip',
  );
  const [notifyPolicy, setNotifyPolicy] = useState<ScheduleNotifyPolicy>(
    task?.notifyPolicy ?? 'on_error',
  );
  const [advancedOpen, setAdvancedOpen] = useState(
    task?.mode === 'edit' ||
      task?.executionPreference === 'native-v1' ||
      Boolean(task?.model || task?.effort),
  );
  const config = useAppConfig();
  const modelCatalog = useGatewayModels(advancedOpen);

  useEffect(() => {
    if (mode === 'create' && defaultProjectId) setProjectId(defaultProjectId);
  }, [mode, defaultProjectId]);

  useEffect(() => {
    if (!task) return;
    setProjectId(task.projectId);
    setTitle(task.title);
    setSlug(task.slug ?? '');
    setPrompt(task.prompt);
    setTargetMode(task.targetMode);
    setTargetSessionId(task.targetSessionId ?? '');
    setTimingState((prev) => applyScheduleTimingToState(prev, task.timing, task.timeZone));
    setModel(task.model ?? '');
    setEffort(task.effort ?? '');
    setPermissionMode(task.mode);
    setExecutionPreference(task.executionPreference);
    setAutomaticApproval(task.approvalMode === 'automatic');
    setMisfirePolicy(task.misfirePolicy);
    setOverlapPolicy(task.overlapPolicy);
    setNotifyPolicy(task.notifyPolicy);
    setAdvancedOpen(
      task.mode === 'edit' ||
        task.executionPreference === 'native-v1' ||
        Boolean(task.model || task.effort),
    );
  }, [task]);

  const targetChoices = useChannelProjectSessions(
    targetMode === 'session' ? projectId || null : null,
  );
  const projectSessions = targetChoices.data ?? [];
  const selectedTarget = projectSessions.find(({ id }) => id === targetSessionId);

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (targetMode === 'session' && !selectedTarget) return;
    const timing = buildScheduleTiming(timingState);
    const effectiveExecution: ScheduleExecutionPreference =
      permissionMode === 'edit' ? executionPreference : 'project-v1';
    const approvalMode =
      permissionMode === 'edit' && effectiveExecution === 'project-v1' && automaticApproval
        ? 'automatic'
        : null;
    const normalizedSlug = slug.trim() || null;
    const normalizedModel = model.trim() || null;
    const normalizedEffort = effort || null;
    if (mode === 'create' && onCreate) {
      onCreate({
        projectId,
        ...(normalizedSlug ? { slug: normalizedSlug } : {}),
        title: title.trim(),
        prompt: prompt.trim(),
        timing,
        timeZone: timingState.timeZone.trim() || defaultTimeZone(),
        targetMode,
        targetSessionId: targetMode === 'session' ? targetSessionId || null : null,
        model: normalizedModel,
        effort: normalizedEffort,
        mode: permissionMode,
        executionPreference: effectiveExecution,
        approvalMode,
        maxSearchChargeFen: 0,
        misfirePolicy,
        overlapPolicy,
        notifyPolicy,
      });
    } else if (mode === 'edit' && task && onUpdate) {
      onUpdate(task.id, {
        expectedUpdatedAt: task.updatedAt,
        slug: normalizedSlug,
        title: title.trim(),
        prompt: prompt.trim(),
        timing,
        timeZone: timingState.timeZone.trim() || defaultTimeZone(),
        targetMode,
        targetSessionId:
          targetMode === 'session'
            ? targetSessionId || null
            : targetMode === 'new'
              ? null
              : task.targetSessionId,
        model: normalizedModel,
        effort: normalizedEffort,
        mode: permissionMode,
        executionPreference: effectiveExecution,
        approvalMode,
        misfirePolicy,
        overlapPolicy,
        notifyPolicy,
      });
    }
  }

  const catalogModels = modelCatalog.data?.models ?? [];
  const inheritedSessionId =
    targetMode === 'session'
      ? targetSessionId
      : targetMode === 'new_once'
        ? task?.targetSessionId
        : null;
  const sessionModel = sessions.find((item) => item.id === inheritedSessionId)?.draft.model;
  const workspaceDefaultModel = config.data?.config.model ?? modelCatalog.data?.defaultModel ?? '';
  const inheritedModel = sessionModel || workspaceDefaultModel;
  const defaultModelLabel = sessionModel
    ? t('fields.modelSessionDefault', { model: sessionModel })
    : workspaceDefaultModel
      ? t('fields.modelDefault', { model: workspaceDefaultModel })
      : t('fields.modelDefaultPlain');

  return (
    <form className="schedules-form" onSubmit={handleSubmit}>
      {error ? (
        <div className="schedules-error-banner" role="alert">
          {error}
        </div>
      ) : null}

      <div className="schedules-section">
        <div className={mode === 'create' ? 'schedules-row-title-project' : undefined}>
          <label className="schedules-field">
            <span className="schedules-label">{t('fields.title')}</span>
            <Input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={t('fields.titlePlaceholder')}
              required
              maxLength={160}
            />
          </label>

          {mode === 'create' ? (
            <div className="schedules-field">
              <span className="schedules-label">{t('fields.project')}</span>
              <Select value={projectId} onValueChange={setProjectId}>
                <SelectTrigger className="w-full" aria-label={t('fields.project')}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent position="popper" align="start">
                  {projects.map((proj) => (
                    <SelectItem key={proj.id} value={proj.id}>
                      {proj.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          ) : null}
        </div>

        <label className="schedules-field">
          <span className="schedules-label">{t('fields.prompt')}</span>
          <Textarea
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            placeholder={t('fields.promptPlaceholder')}
            rows={4}
            required
          />
        </label>

        <div className={targetMode === 'session' ? 'schedules-grid-2' : undefined}>
          <div className="schedules-field">
            <span className="schedules-label">{t('fields.targetMode')}</span>
            <Select
              value={targetMode}
              onValueChange={(value) => setTargetMode(value as ScheduleTargetMode)}
            >
              <SelectTrigger className="w-full" aria-label={t('fields.targetMode')}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent position="popper" align="start">
                <SelectItem value="new_once">{t('target.newOnce')}</SelectItem>
                <SelectItem value="session">{t('target.session')}</SelectItem>
                <SelectItem value="new">{t('target.new')}</SelectItem>
              </SelectContent>
            </Select>
          </div>

          {targetMode === 'session' ? (
            <div className="schedules-field">
              <span className="schedules-label">{t('target.session')}</span>
              <Select
                value={selectedTarget?.id ?? ''}
                onValueChange={setTargetSessionId}
                disabled={targetChoices.isPending || !projectSessions.length}
              >
                <SelectTrigger
                  className="w-full"
                  aria-label={t('target.session')}
                  aria-busy={targetChoices.isPending}
                >
                  <SelectValue placeholder="—" />
                </SelectTrigger>
                <SelectContent position="popper" align="start">
                  {projectSessions.map((session) => (
                    <SelectItem key={session.id} value={session.id}>
                      {session.title}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {targetChoices.isPending ? (
                <p className="schedules-muted" role="status">
                  {t('target.loading')}
                </p>
              ) : targetChoices.isError ? (
                <div>
                  <p className="schedules-muted" role="alert">
                    {t('target.loadError')}
                  </p>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => void targetChoices.refetch()}
                  >
                    {t('target.retry')}
                  </Button>
                </div>
              ) : !projectSessions.length ? (
                <p className="schedules-muted">{t('target.empty')}</p>
              ) : !selectedTarget && (task?.pauseReason === 'target_deleted' || targetSessionId) ? (
                <p className="schedules-muted">{t('target.reselect')}</p>
              ) : null}
            </div>
          ) : null}
        </div>
      </div>

      <ScheduleTimingSection
        variant="agent"
        value={timingState}
        minIntervalMinutes={targetMode === 'new' ? 5 : 1}
        onChange={setTimingState}
      />

      <ScheduleFormAdvanced
        open={advancedOpen}
        onToggleOpen={() => setAdvancedOpen((prev) => !prev)}
        slug={slug}
        onSlugChange={setSlug}
        model={model}
        onModelChange={setModel}
        effort={effort}
        onEffortChange={setEffort}
        catalogModels={catalogModels}
        inheritedModel={inheritedModel}
        defaultModelLabel={defaultModelLabel}
        permissionMode={permissionMode}
        executionPreference={executionPreference}
        nativeExecution={nativeExecution}
        automaticApproval={automaticApproval}
        onPermissionChange={(nextMode, nextExec, nextAuto) => {
          setPermissionMode(nextMode);
          setExecutionPreference(nextExec);
          setAutomaticApproval(nextAuto);
        }}
        onAutomaticApprovalChange={setAutomaticApproval}
        misfirePolicy={misfirePolicy}
        onMisfirePolicyChange={setMisfirePolicy}
        overlapPolicy={overlapPolicy}
        onOverlapPolicyChange={setOverlapPolicy}
        notifyPolicy={notifyPolicy}
        onNotifyPolicyChange={setNotifyPolicy}
      />

      <div className="schedules-form-actions">
        {onCancel ? (
          <Button type="button" variant="ghost" onClick={onCancel} disabled={pending}>
            {t('actions.cancel')}
          </Button>
        ) : null}
        <Button
          type="submit"
          disabled={
            pending ||
            !title.trim() ||
            !prompt.trim() ||
            !projectId ||
            (targetMode === 'session' && !selectedTarget)
          }
        >
          {mode === 'create' ? t('actions.create') : t('actions.save')}
        </Button>
      </div>
    </form>
  );
}
