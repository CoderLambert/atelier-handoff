/**
 * @file 提供无 AI 介入的本地脚本定时任务新建与编辑表单组件。
 * @implementation 编排脚本编辑与提交荷载，AI 草稿助手、调度时间配置与高级回调/通知配置分别委托至 script-draft-box.tsx、timing-section.tsx 与 script-advanced.tsx。
 * @updated 2026-12-04T08:00:00Z
 */
import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Sparkles, Terminal } from 'lucide-react';
import type {
  CreateScheduledTaskInput,
  Project,
  ScheduleCallbackCondition,
  ScheduledTask,
  ScheduleMisfirePolicy,
  ScheduleNotifyPolicy,
  ScheduleOverlapPolicy,
  ScriptDraft,
  UpdateScheduledTaskInput,
} from '@shared/types';
import { Button } from '@components/ui/button';
import { Input } from '@components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@components/ui/select';
import { Textarea } from '@components/ui/textarea';
import { useUiTranslation } from '@/i18n';
import { useChannelBindings } from '@/use-query/channels/use-channel-bindings';
import { useGenerateScriptDraft } from '@/use-query/schedules/use-generate-script-draft';
import { ScriptFormAdvanced } from './script-advanced';
import { ScriptDraftBox } from './script-draft-box';
import {
  applyScheduleTimingToState,
  buildScheduleTiming,
  createInitialTimingState,
  defaultTimeZone,
} from './timing-helpers';
import { ScheduleTimingSection } from './timing-section';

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
  const [timingState, setTimingState] = useState(() =>
    createInitialTimingState(task, {
      kind: 'interval',
      everyMinutes: 15,
      cronExpression: '*/15 * * * *',
    }),
  );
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
    setTimingState((prev) => applyScheduleTimingToState(prev, task.timing, task.timeZone));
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
        (item) =>
          item.executorKind === 'agent' && item.projectId === projectId && item.id !== task?.id,
      ),
    [aiTasks, projectId, task?.id],
  );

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
            const suggestedTiming = draft.suggestedTiming;
            if (suggestedTiming) {
              setTimingState((prev) => applyScheduleTimingToState(prev, suggestedTiming));
            }
          }
        },
      },
    );
  }

  function handleApplyDraft() {
    if (!generatedDraft) return;
    if (!title.trim()) setTitle(generatedDraft.title);
    setScript(generatedDraft.script);
    const suggestedTiming = generatedDraft.suggestedTiming;
    if (suggestedTiming) {
      setTimingState((prev) => applyScheduleTimingToState(prev, suggestedTiming));
    }
    setDraftOpen(false);
  }

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    const timing = buildScheduleTiming(timingState);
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
        notifyTelegramChatId: notifyTelegram ? notifyTelegramChatId.trim() || null : null,
        timeoutMs: clampedTimeoutMs,
        timing,
        timeZone: timingState.timeZone.trim() || defaultTimeZone(),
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
        notifyTelegramChatId: notifyTelegram ? notifyTelegramChatId.trim() || null : null,
        timeoutMs: clampedTimeoutMs,
        timing,
        timeZone: timingState.timeZone.trim() || defaultTimeZone(),
        misfirePolicy,
        overlapPolicy,
        notifyPolicy,
      });
    }
  }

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
            <ScriptDraftBox
              goal={draftGoal}
              onGoalChange={setDraftGoal}
              pending={draftMutation.isPending}
              errorMessage={draftMutation.error?.message}
              draft={generatedDraft}
              onGenerate={handleGenerateDraft}
              onApply={handleApplyDraft}
            />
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

      <ScheduleTimingSection variant="script" value={timingState} onChange={setTimingState} />

      <ScriptFormAdvanced
        open={advancedOpen}
        onToggleOpen={() => setAdvancedOpen((open) => !open)}
        slug={slug}
        onSlugChange={setSlug}
        scriptCwd={scriptCwd}
        onScriptCwdChange={setScriptCwd}
        timeoutSeconds={timeoutSeconds}
        onTimeoutSecondsChange={setTimeoutSeconds}
        misfirePolicy={misfirePolicy}
        onMisfirePolicyChange={setMisfirePolicy}
        overlapPolicy={overlapPolicy}
        onOverlapPolicyChange={setOverlapPolicy}
        notifyPolicy={notifyPolicy}
        onNotifyPolicyChange={setNotifyPolicy}
        callbackCondition={callbackCondition}
        onCallbackConditionChange={setCallbackCondition}
        callbackTaskId={callbackTaskId}
        onCallbackTaskIdChange={setCallbackTaskId}
        projectAiTasks={projectAiTasks}
        notifyTelegram={notifyTelegram}
        onNotifyTelegramChange={setNotifyTelegram}
        notifyTelegramChatId={notifyTelegramChatId}
        onNotifyTelegramChatIdChange={setNotifyTelegramChatId}
        telegramBindings={telegramBindings.data ?? []}
      />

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
