/**
 * @file 提供无 AI 介入的本地脚本定时任务新建与编辑表单组件。
 * @implementation 包含等宽 Bash 脚本编辑器、内嵌 AI 生成脚本草稿助手、6 种调度规则、工作目录/超时配置及 Telegram 与 AI 任务链式回调配置。
 * @updated 2026-12-02T08:28:00-06:00
 */
import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { ChevronDown, SlidersHorizontal, Sparkles, Terminal } from 'lucide-react';
import type {
  CreateScheduledTaskInput,
  Project,
  ScheduleCallbackCondition,
  ScheduledTask,
  ScheduleMisfirePolicy,
  ScheduleNotifyPolicy,
  ScheduleOverlapPolicy,
  ScheduleTiming,
  ScriptDraft,
  UpdateScheduledTaskInput,
} from '@shared/types';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { useUiTranslation } from '@/i18n';
import { useChannelBindings } from '@/use-query/channels/use-channel-bindings';
import { useGenerateScriptDraft } from '@/use-query/schedules/use-generate-script-draft';

const WEEKDAYS = [1, 2, 3, 4, 5, 6, 7] as const;
const NONE_OPTION = '__none__';

function defaultTimeZone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
}

function toLocalDateTimeInput(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function ScriptScheduleForm({
  mode,
  task,
  projects,
  aiTasks,
  defaultProjectId,
  pending,
  error,
  onCreate,
  onUpdate,
  onCancel,
}: {
  mode: 'create' | 'edit';
  task?: ScheduledTask;
  projects: readonly Project[];
  aiTasks: readonly ScheduledTask[];
  defaultProjectId?: string;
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
  const [script, setScript] = useState(task?.prompt ?? '');
  const [scriptCwd, setScriptCwd] = useState(task?.scriptCwd ?? '');
  const [timeoutSeconds, setTimeoutSeconds] = useState(
    task?.timeoutMs ? Math.round(task.timeoutMs / 1000) : 60,
  );
  const [timingKind, setTimingKind] = useState<ScheduleTiming['kind']>(
    task?.timing.kind ?? 'interval',
  );
  const [time, setTime] = useState(
    task?.timing.kind === 'daily' || task?.timing.kind === 'weekly' ? task.timing.time : '09:00',
  );
  const [everyDays, setEveryDays] = useState(
    task?.timing.kind === 'daily' ? task.timing.everyDays : 1,
  );
  const [weekdays, setWeekdays] = useState<number[]>(
    task?.timing.kind === 'weekly' ? [...task.timing.weekdays] : [1, 2, 3, 4, 5],
  );
  const [everyMinutes, setEveryMinutes] = useState(
    task?.timing.kind === 'interval' ? Math.max(1, Math.round(task.timing.everySeconds / 60)) : 15,
  );
  const [runAtLocal, setRunAtLocal] = useState(
    task?.timing.kind === 'once'
      ? toLocalDateTimeInput(task.timing.runAt)
      : toLocalDateTimeInput(new Date(Date.now() + 3_600_000).toISOString()),
  );
  const [cronExpression, setCronExpression] = useState(
    task?.timing.kind === 'cron' ? task.timing.expression : '*/15 * * * *',
  );
  const [timeZone, setTimeZone] = useState(task?.timeZone ?? defaultTimeZone());
  const [misfirePolicy, setMisfirePolicy] = useState<ScheduleMisfirePolicy>(
    task?.misfirePolicy ?? 'run_once',
  );
  const [overlapPolicy, setOverlapPolicy] = useState<ScheduleOverlapPolicy>(
    task?.overlapPolicy ?? 'skip',
  );
  const [notifyPolicy, setNotifyPolicy] = useState<ScheduleNotifyPolicy>(
    task?.notifyPolicy ?? 'on_change',
  );
  const [callbackCondition, setCallbackCondition] = useState<ScheduleCallbackCondition | ''>(
    task?.callbackCondition ?? '',
  );
  const [callbackTaskId, setCallbackTaskId] = useState(task?.callbackTaskId ?? '');
  const [notifyTelegram, setNotifyTelegram] = useState(task?.notifyTelegram ?? false);
  const [notifyTelegramChatId, setNotifyTelegramChatId] = useState(
    task?.notifyTelegramChatId ?? '',
  );
  const telegramBindings = useChannelBindings('telegram', notifyTelegram);
  const [advancedOpen, setAdvancedOpen] = useState(
    Boolean(task?.scriptCwd || task?.callbackTaskId || task?.notifyTelegram),
  );

  // AI script draft assistant state
  const [draftOpen, setDraftOpen] = useState(false);
  const [draftGoal, setDraftGoal] = useState('');
  const [generatedDraft, setGeneratedDraft] = useState<ScriptDraft | null>(null);
  const draftMutation = useGenerateScriptDraft();

  useEffect(() => {
    if (mode === 'create' && defaultProjectId) setProjectId(defaultProjectId);
  }, [mode, defaultProjectId]);

  useEffect(() => {
    if (!task) return;
    setProjectId(task.projectId);
    setTitle(task.title);
    setSlug(task.slug ?? '');
    setScript(task.prompt);
    setScriptCwd(task.scriptCwd ?? '');
    setTimeoutSeconds(task.timeoutMs ? Math.round(task.timeoutMs / 1000) : 60);
    setTimingKind(task.timing.kind);
    if (task.timing.kind === 'daily') {
      setTime(task.timing.time);
      setEveryDays(task.timing.everyDays);
    } else if (task.timing.kind === 'weekly') {
      setTime(task.timing.time);
      setWeekdays([...task.timing.weekdays]);
    } else if (task.timing.kind === 'interval') {
      setEveryMinutes(Math.max(1, Math.round(task.timing.everySeconds / 60)));
    } else if (task.timing.kind === 'once') {
      setRunAtLocal(toLocalDateTimeInput(task.timing.runAt));
    } else if (task.timing.kind === 'cron') {
      setCronExpression(task.timing.expression);
    }
    setTimeZone(task.timeZone);
    setMisfirePolicy(task.misfirePolicy);
    setOverlapPolicy(task.overlapPolicy);
    setNotifyPolicy(task.notifyPolicy);
    setCallbackCondition(task.callbackCondition ?? '');
    setCallbackTaskId(task.callbackTaskId ?? '');
    setNotifyTelegram(task.notifyTelegram);
    setNotifyTelegramChatId(task.notifyTelegramChatId ?? '');
    setAdvancedOpen(Boolean(task.scriptCwd || task.callbackTaskId || task.notifyTelegram));
  }, [task]);

  const projectAiTasks = useMemo(
    () =>
      aiTasks.filter(
        (item) => item.executorKind === 'agent' && item.projectId === projectId && item.id !== task?.id,
      ),
    [aiTasks, projectId, task?.id],
  );

  function buildTiming(): ScheduleTiming {
    switch (timingKind) {
      case 'manual':
        return { kind: 'manual' };
      case 'once':
        return { kind: 'once', runAt: new Date(runAtLocal).toISOString() };
      case 'interval':
        return { kind: 'interval', everySeconds: Math.max(1, everyMinutes) * 60 };
      case 'daily':
        return { kind: 'daily', time, everyDays: Math.max(1, everyDays) };
      case 'weekly':
        return {
          kind: 'weekly',
          time,
          weekdays: weekdays.length > 0 ? [...weekdays].sort((a, b) => a - b) : [1],
        };
      case 'cron':
        return { kind: 'cron', expression: cronExpression.trim() };
    }
  }

  function applyTiming(timing: ScheduleTiming) {
    setTimingKind(timing.kind);
    if (timing.kind === 'daily') {
      setTime(timing.time);
      setEveryDays(timing.everyDays);
    } else if (timing.kind === 'weekly') {
      setTime(timing.time);
      setWeekdays([...timing.weekdays]);
    } else if (timing.kind === 'interval') {
      setEveryMinutes(Math.max(1, Math.round(timing.everySeconds / 60)));
    } else if (timing.kind === 'once') {
      setRunAtLocal(toLocalDateTimeInput(timing.runAt));
    } else if (timing.kind === 'cron') {
      setCronExpression(timing.expression);
    }
  }

  function handleGenerateDraft() {
    if (!projectId || draftGoal.trim().length < 2) return;
    draftMutation.mutate(
      {
        projectId,
        goal: draftGoal.trim(),
        ...(script.trim() ? { existingScript: script } : {}),
      },
      {
        onSuccess: (draft) => {
          setGeneratedDraft(draft);
          if (!script.trim()) {
            setScript(draft.script);
            if (!title.trim()) setTitle(draft.title);
            if (draft.suggestedTiming) applyTiming(draft.suggestedTiming);
          }
        },
      },
    );
  }

  function handleApplyDraft() {
    if (!generatedDraft) return;
    if (!title.trim()) setTitle(generatedDraft.title);
    setScript(generatedDraft.script);
    if (generatedDraft.suggestedTiming) {
      applyTiming(generatedDraft.suggestedTiming);
    }
    setDraftOpen(false);
  }

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    const timing = buildTiming();
    const normalizedSlug = slug.trim() || null;
    const normalizedCwd = scriptCwd.trim() || null;
    const clampedTimeoutMs = Math.max(5, Math.min(1800, Math.round(timeoutSeconds || 60))) * 1000;
    const normalizedCallbackTaskId = callbackTaskId.trim() || null;
    const normalizedCallbackCondition: ScheduleCallbackCondition | null = callbackCondition
      ? callbackCondition
      : normalizedCallbackTaskId || notifyTelegram
        ? 'on_error'
        : null;

    if (mode === 'create' && onCreate) {
      onCreate({
        projectId,
        executorKind: 'script',
        ...(normalizedSlug ? { slug: normalizedSlug } : {}),
        title: title.trim(),
        prompt: script.trim(),
        scriptCwd: normalizedCwd,
        scriptEnvPolicy: 'host_inherit',
        callbackCondition: normalizedCallbackCondition,
        callbackTaskId: normalizedCallbackTaskId,
        notifyTelegram,
        notifyTelegramChatId: notifyTelegram ? (notifyTelegramChatId.trim() || null) : null,
        timeoutMs: clampedTimeoutMs,
        timing,
        timeZone: timeZone.trim() || defaultTimeZone(),
        targetMode: 'new',
        targetSessionId: null,
        mode: 'edit',
        executionPreference: 'project-v1',
        approvalMode: null,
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
        prompt: script.trim(),
        scriptCwd: normalizedCwd,
        scriptEnvPolicy: 'host_inherit',
        callbackCondition: normalizedCallbackCondition,
        callbackTaskId: normalizedCallbackTaskId,
        notifyTelegram,
        notifyTelegramChatId: notifyTelegram ? (notifyTelegramChatId.trim() || null) : null,
        timeoutMs: clampedTimeoutMs,
        timing,
        timeZone: timeZone.trim() || defaultTimeZone(),
        misfirePolicy,
        overlapPolicy,
        notifyPolicy,
      });
    }
  }

  function toggleWeekday(day: number) {
    setWeekdays((prev) =>
      prev.includes(day)
        ? prev.length > 1
          ? prev.filter((item) => item !== day)
          : prev
        : [...prev, day].sort((a, b) => a - b),
    );
  }

  const notifyLabel =
    notifyPolicy === 'always'
      ? t('notify.always')
      : notifyPolicy === 'on_change'
        ? t('notify.onChange')
        : notifyPolicy === 'on_attention'
          ? t('notify.onAttention')
          : notifyPolicy === 'never'
            ? t('notify.never')
            : t('notify.onError');

  const advancedSummary = [
    `${Math.max(5, Math.min(1800, Math.round(timeoutSeconds || 60)))}s`,
    notifyLabel,
    notifyTelegram ? 'Telegram' : null,
  ]
    .filter(Boolean)
    .join(' · ');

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
              placeholder={t('fields.scriptTitlePlaceholder')}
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

        <div className="schedules-field">
          <div className="schedules-script-label-row">
            <span className="schedules-label">
              <Terminal className="size-3.5 inline-block mr-1 align-[-2px]" aria-hidden="true" />
              {t('fields.script')}
            </span>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setDraftOpen((open) => !open)}
              disabled={!projectId}
            >
              <Sparkles className="size-3.5" aria-hidden="true" />
              <span>{t('actions.aiGenerateScript')}</span>
            </Button>
          </div>

          {draftOpen ? (
            <div className="schedules-ai-draft-box">
              <p className="schedules-ai-draft-title">{t('aiDraft.title')}</p>
              <Textarea
                rows={2}
                value={draftGoal}
                onChange={(e) => setDraftGoal(e.target.value)}
                placeholder={t('aiDraft.goalPlaceholder')}
              />
              {draftMutation.error ? (
                <p className="schedules-history-error" role="alert">
                  {draftMutation.error.message}
                </p>
              ) : null}
              <div className="schedules-ai-draft-actions">
                <span className="schedules-muted">{t('aiDraft.reviewHint')}</span>
                <Button
                  type="button"
                  size="sm"
                  disabled={draftMutation.isPending || draftGoal.trim().length < 2}
                  onClick={handleGenerateDraft}
                >
                  <Sparkles className="size-3.5" aria-hidden="true" />
                  <span>
                    {draftMutation.isPending ? t('actions.aiGenerating') : t('aiDraft.submit')}
                  </span>
                </Button>
              </div>
              {generatedDraft ? (
                <div className="schedules-ai-draft-preview">
                  <div className="schedules-ai-draft-preview-head">
                    <strong>{generatedDraft.title}</strong>
                    <Button type="button" variant="secondary" size="sm" onClick={handleApplyDraft}>
                      {t('actions.applyDraft')}
                    </Button>
                  </div>
                  {generatedDraft.explanation ? (
                    <p className="schedules-muted">{generatedDraft.explanation}</p>
                  ) : null}
                  {generatedDraft.requiredTools?.length ? (
                    <p className="schedules-muted">
                      {t('aiDraft.requiredTools', {
                        tools: generatedDraft.requiredTools.join(', '),
                      })}
                    </p>
                  ) : null}
                  <pre className="schedules-code-preview">{generatedDraft.script}</pre>
                </div>
              ) : null}
            </div>
          ) : null}

          <Textarea
            rows={6}
            className="schedules-script-editor"
            value={script}
            onChange={(e) => setScript(e.target.value)}
            placeholder={t('fields.scriptPlaceholder')}
            required
            maxLength={32_000}
          />
        </div>
      </div>

      <div className="schedules-section">
        <div className="schedules-section-heading">{t('sections.schedule')}</div>
        <div className="schedules-grid-2">
          <div className="schedules-field">
            <span className="schedules-label">{t('fields.timingKind')}</span>
            <Select
              value={timingKind}
              onValueChange={(value) => setTimingKind(value as ScheduleTiming['kind'])}
            >
              <SelectTrigger className="w-full" aria-label={t('fields.timingKind')}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent position="popper" align="start">
                <SelectItem value="manual">{t('timing.manual')}</SelectItem>
                <SelectItem value="interval">{t('timing.interval')}</SelectItem>
                <SelectItem value="daily">{t('timing.daily')}</SelectItem>
                <SelectItem value="weekly">{t('timing.weekly')}</SelectItem>
                <SelectItem value="once">{t('timing.once')}</SelectItem>
                <SelectItem value="cron">{t('timing.cron')}</SelectItem>
              </SelectContent>
            </Select>
          </div>

          {timingKind === 'interval' ? (
            <label className="schedules-field">
              <span className="schedules-label">{t('fields.everyMinutes')}</span>
              <Input
                type="number"
                min={1}
                max={525600}
                value={everyMinutes}
                onChange={(e) => setEveryMinutes(Number(e.target.value))}
              />
            </label>
          ) : null}

          {timingKind === 'daily' || timingKind === 'weekly' ? (
            <label className="schedules-field">
              <span className="schedules-label">{t('fields.time')}</span>
              <Input type="time" value={time} onChange={(e) => setTime(e.target.value)} required />
            </label>
          ) : null}

          {timingKind === 'daily' ? (
            <label className="schedules-field">
              <span className="schedules-label">{t('fields.everyDays')}</span>
              <Input
                type="number"
                min={1}
                max={365}
                value={everyDays}
                onChange={(e) => setEveryDays(Number(e.target.value))}
              />
            </label>
          ) : null}

          {timingKind === 'once' ? (
            <label className="schedules-field">
              <span className="schedules-label">{t('fields.runAt')}</span>
              <Input
                type="datetime-local"
                value={runAtLocal}
                onChange={(e) => setRunAtLocal(e.target.value)}
                required
              />
            </label>
          ) : null}

          {timingKind === 'cron' ? (
            <label className="schedules-field">
              <span className="schedules-label">{t('fields.cron')}</span>
              <Input
                type="text"
                value={cronExpression}
                onChange={(e) => setCronExpression(e.target.value)}
                placeholder="*/15 * * * *"
                required
              />
            </label>
          ) : null}
        </div>

        {timingKind === 'weekly' ? (
          <div className="schedules-field">
            <span className="schedules-label">{t('fields.weekdays')}</span>
            <div className="schedules-weekdays">
              {WEEKDAYS.map((day) => {
                const active = weekdays.includes(day);
                return (
                  <button
                    key={day}
                    type="button"
                    aria-pressed={active}
                    className={
                      active
                        ? 'schedules-weekday-chip schedules-weekday-chip-active'
                        : 'schedules-weekday-chip'
                    }
                    onClick={() => toggleWeekday(day)}
                  >
                    {t(`weekday.${day}` as never)}
                  </button>
                );
              })}
            </div>
          </div>
        ) : null}

        {timingKind !== 'manual' ? (
          <label className="schedules-field">
            <span className="schedules-label">{t('fields.timeZone')}</span>
            <Input
              type="text"
              value={timeZone}
              onChange={(e) => setTimeZone(e.target.value)}
              required
            />
          </label>
        ) : null}
      </div>

      <div className="schedules-advanced">
        <button
          type="button"
          className="schedules-advanced-toggle"
          aria-expanded={advancedOpen}
          onClick={() => setAdvancedOpen((open) => !open)}
        >
          <span className="schedules-advanced-title">
            <SlidersHorizontal className="size-3.5" aria-hidden="true" />
            <span>{t('sections.scriptAdvanced')}</span>
          </span>
          <span className="schedules-advanced-summary">
            <span>{advancedSummary}</span>
            <ChevronDown
              className={
                advancedOpen
                  ? 'size-4 schedules-advanced-chevron schedules-advanced-chevron-open'
                  : 'size-4 schedules-advanced-chevron'
              }
              aria-hidden="true"
            />
          </span>
        </button>

        {advancedOpen ? (
          <div className="schedules-advanced-body">
            <div className="schedules-grid-2">
              <label className="schedules-field">
                <span className="schedules-label">{t('fields.slug')}</span>
                <Input
                  type="text"
                  value={slug}
                  onChange={(e) => setSlug(e.target.value)}
                  placeholder={t('fields.slugPlaceholder')}
                  maxLength={64}
                />
              </label>

              <label className="schedules-field">
                <span className="schedules-label">{t('fields.scriptCwd')}</span>
                <Input
                  type="text"
                  value={scriptCwd}
                  onChange={(e) => setScriptCwd(e.target.value)}
                  placeholder={t('fields.scriptCwdPlaceholder')}
                  maxLength={500}
                />
              </label>
            </div>

            <div className="schedules-grid-2">
              <label className="schedules-field">
                <span className="schedules-label">{t('fields.scriptTimeout')}</span>
                <Input
                  type="number"
                  min={5}
                  max={1800}
                  value={timeoutSeconds}
                  onChange={(e) => setTimeoutSeconds(Number(e.target.value))}
                />
              </label>

              <div className="schedules-field">
                <span className="schedules-label">{t('fields.scriptEnvPolicy')}</span>
                <Select value="host_inherit" disabled>
                  <SelectTrigger className="w-full" aria-label={t('fields.scriptEnvPolicy')}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent position="popper" align="start">
                    <SelectItem value="host_inherit">{t('envPolicy.hostInherit')}</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="schedules-grid-3">
              <div className="schedules-field">
                <span className="schedules-label">{t('fields.misfire')}</span>
                <Select
                  value={misfirePolicy}
                  onValueChange={(value) => setMisfirePolicy(value as ScheduleMisfirePolicy)}
                >
                  <SelectTrigger className="w-full" aria-label={t('fields.misfire')}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent position="popper" align="start">
                    <SelectItem value="run_once">{t('misfire.runOnce')}</SelectItem>
                    <SelectItem value="skip">{t('misfire.skip')}</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="schedules-field">
                <span className="schedules-label">{t('fields.overlap')}</span>
                <Select
                  value={overlapPolicy}
                  onValueChange={(value) => setOverlapPolicy(value as ScheduleOverlapPolicy)}
                >
                  <SelectTrigger className="w-full" aria-label={t('fields.overlap')}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent position="popper" align="start">
                    <SelectItem value="skip">{t('overlap.skip')}</SelectItem>
                    <SelectItem value="queue">{t('overlap.queue')}</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="schedules-field">
                <span className="schedules-label">{t('fields.notify')}</span>
                <Select
                  value={notifyPolicy}
                  onValueChange={(value) => setNotifyPolicy(value as ScheduleNotifyPolicy)}
                >
                  <SelectTrigger className="w-full" aria-label={t('fields.notify')}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent position="popper" align="start">
                    <SelectItem value="on_change">{t('notify.onChange')}</SelectItem>
                    <SelectItem value="on_error">{t('notify.onError')}</SelectItem>
                    <SelectItem value="on_attention">{t('notify.onAttention')}</SelectItem>
                    <SelectItem value="always">{t('notify.always')}</SelectItem>
                    <SelectItem value="never">{t('notify.never')}</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="schedules-grid-2">
              <div className="schedules-field">
                <span className="schedules-label">{t('fields.callbackCondition')}</span>
                <Select
                  value={callbackCondition || NONE_OPTION}
                  onValueChange={(value) =>
                    setCallbackCondition(
                      value === NONE_OPTION ? '' : (value as ScheduleCallbackCondition),
                    )
                  }
                >
                  <SelectTrigger className="w-full" aria-label={t('fields.callbackCondition')}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent position="popper" align="start">
                    <SelectItem value={NONE_OPTION}>{t('callback.none')}</SelectItem>
                    <SelectItem value="on_error">{t('callback.onError')}</SelectItem>
                    <SelectItem value="on_change">{t('callback.onChange')}</SelectItem>
                    <SelectItem value="on_attention">{t('callback.onAttention')}</SelectItem>
                    <SelectItem value="always">{t('callback.always')}</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="schedules-field">
                <span className="schedules-label">{t('fields.callbackTask')}</span>
                <Select
                  value={callbackTaskId || NONE_OPTION}
                  onValueChange={(value) => setCallbackTaskId(value === NONE_OPTION ? '' : value)}
                >
                  <SelectTrigger className="w-full" aria-label={t('fields.callbackTask')}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent position="popper" align="start">
                    <SelectItem value={NONE_OPTION}>{t('fields.callbackTaskNone')}</SelectItem>
                    {projectAiTasks.map((item) => (
                      <SelectItem key={item.id} value={item.id}>
                        {item.title}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            <label className="schedules-checkbox-row">
              <input
                type="checkbox"
                checked={notifyTelegram}
                onChange={(e) => setNotifyTelegram(e.target.checked)}
              />
              <span>
                <strong>{t('fields.notifyTelegram')}</strong>
                <span className="schedules-checkbox-hint">{t('fields.notifyTelegramHint')}</span>
              </span>
            </label>
            {notifyTelegram ? (
              <div className="schedules-field">
                <span className="schedules-label">{t('fields.notifyTelegramChat')}</span>
                <Select
                  value={notifyTelegramChatId || NONE_OPTION}
                  onValueChange={(value) =>
                    setNotifyTelegramChatId(value === NONE_OPTION ? '' : value)
                  }
                >
                  <SelectTrigger className="w-full" aria-label={t('fields.notifyTelegramChat')}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent position="popper" align="start">
                    <SelectItem value={NONE_OPTION}>
                      {(telegramBindings.data?.length ?? 0) > 0
                        ? t('fields.notifyTelegramChatAuto')
                        : t('fields.notifyTelegramChatEmpty')}
                    </SelectItem>
                    {(telegramBindings.data ?? []).map((binding) => (
                      <SelectItem key={binding.chatId} value={binding.chatId}>
                        {binding.label}
                        {binding.username ? ` (@${binding.username})` : ''} · {binding.chatId}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            ) : null}
          </div>
        ) : null}
      </div>

      <div className="schedules-form-actions">
        {onCancel ? (
          <Button type="button" variant="outline" onClick={onCancel} disabled={pending}>
            {t('actions.cancel')}
          </Button>
        ) : null}
        <Button type="submit" disabled={pending || !title.trim() || !script.trim() || !projectId}>
          {mode === 'create' ? t('actions.create') : t('actions.save')}
        </Button>
      </div>
    </form>
  );
}
