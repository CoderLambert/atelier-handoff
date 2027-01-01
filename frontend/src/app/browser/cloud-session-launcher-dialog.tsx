/**
 * @file 提供内置 Gemini 会话启动与轮次记录的对话框。
 * @implementation 预填与普通对话沿用批量启动，任务自动发送进入独立轮次契约并保留人工控制。
 * @updated 2027-01-02T00:00:00+08:00
 */
import { useRef, useState } from 'react';
import { Plus, Sparkles, Trash2 } from 'lucide-react';
import { Button } from '@components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@components/ui/dialog';
import { Field, FieldDescription, FieldError, FieldLabel } from '@components/ui/field';
import { Input } from '@components/ui/input';
import { Textarea } from '@components/ui/textarea';
import {
  desktopBrowserDefaultUrl,
  type CloudSessionNavigationTarget,
  type DesktopBrowserBridge,
  type DesktopBrowserState,
} from '@shared/desktop/browser';
import {
  cloudTurnStartRequestSchema,
  geminiTaskEntryUrlSchema,
  type CloudSessionLaunchResultItem,
  type CloudTurn,
} from '@shared/desktop/cloud-sessions';
import { useUiTranslation } from '@/i18n';
import { ApiError } from '@/api/client';
import { isCloudTurnActive, useCloudTurnStatus } from '@/use-query/browser/use-cloud-turn-status';
import { useStartCloudTurn } from '@/use-query/browser/use-start-cloud-turn';
import { useLaunchCloudSessions } from '@/use-query/browser/use-launch-cloud-sessions';
import { LegacyLaunchResults } from './cloud-turns/legacy-results';
import { CloudTurnSessionList } from './cloud-turns/session-list';
import { CLOUD_SESSION_STATUS_I18N_KEY } from './multi-slot-control-bar';
import { SegmentedRadioGroup } from './segmented-radio-group';
import { AppTooltip } from '@components/ui/tooltip';

interface DraftTask {
  readonly id: string;
  branchName: string;
  promptText: string;
}

export function CloudSessionLauncherDialog({
  projectId,
  state,
  bridge,
  defaultEntryUrl,
  onStatusChange,
}: {
  projectId: string;
  state?: DesktopBrowserState;
  bridge: DesktopBrowserBridge;
  defaultEntryUrl?: string;
  onStatusChange?: (message: string | null) => void;
}) {
  const { t } = useUiTranslation('browser');
  const [open, setOpen] = useState(false);
  const [entryUrl, setEntryUrl] = useState(defaultEntryUrl || desktopBrowserDefaultUrl);
  const [sessionKind, setSessionKind] = useState<'task' | 'chat'>('task');
  const [mode, setMode] = useState<'prefill' | 'auto-send'>('prefill');
  const newDraft = (): DraftTask => ({
    id: crypto.randomUUID(),
    branchName: 'feat/cloud-session-smoke',
    promptText: t('cloudSessions.defaultPrompt'),
  });
  const [tasks, setTasks] = useState<DraftTask[]>(() => [newDraft()]);
  const [attemptedPrompts, setAttemptedPrompts] = useState<ReadonlyMap<string, string>>(
    () => new Map(),
  );
  const [view, setView] = useState<'compose' | 'tracked'>('compose');
  const [starting, setStarting] = useState(false);
  const locked = useRef(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);
  const launch = useLaunchCloudSessions();
  const start = useStartCloudTurn();
  const tracked = useCloudTurnStatus(projectId);
  const turns = tracked.data?.turns ?? [];
  const activeCount = turns.filter((turn) => isCloudTurnActive(turn.status)).length;
  const track = sessionKind === 'task' && mode === 'auto-send';
  const pending = starting || launch.isPending;
  const controlled = Boolean(state?.control || state?.transferring);
  const canLaunch =
    state &&
    !controlled &&
    !pending &&
    (!track || tasks.some((task) => !attemptedPrompts.has(task.id)));

  function resetDrafts() {
    setTasks([newDraft()]);
    setLocalError(null);
  }

  function statusLabel(status: CloudSessionLaunchResultItem['status']): string {
    return t(CLOUD_SESSION_STATUS_I18N_KEY[status]);
  }

  function updateTask(id: string, patch: Partial<Pick<DraftTask, 'branchName' | 'promptText'>>) {
    setTasks((prev) => prev.map((item) => (item.id === id ? { ...item, ...patch } : item)));
  }

  function addTask() {
    if (tasks.length >= 4) return;
    const nextNum = tasks.length + 1;
    setTasks((prev) => [
      ...prev,
      {
        id: crypto.randomUUID(),
        branchName: `feat/parallel-task-${nextNum}`,
        promptText: t('cloudSessions.defaultAddedPrompt', { index: nextNum }),
      },
    ]);
  }

  function removeTask(id: string) {
    setTasks((prev) => (prev.length > 1 ? prev.filter((item) => item.id !== id) : prev));
  }

  async function handleLaunch() {
    if (locked.current || !canLaunch) return;

    setLocalError(null);
    const launchEntry = entryUrl.trim() || desktopBrowserDefaultUrl;
    if (track && !geminiTaskEntryUrlSchema.safeParse(launchEntry).success) {
      setLocalError(t('cloudTurns.invalidEntry'));
      return;
    }
    const validTasks = tasks
      .filter((item) => !track || !attemptedPrompts.has(item.id))
      .map((item) => ({
        requestId: item.id,
        branchName: item.branchName.trim(),
        promptText: item.promptText.trim(),
        entryUrl: launchEntry,
      }))
      .filter((item) => item.branchName && item.promptText);

    if (validTasks.length === 0) {
      setLocalError(t(track ? 'cloudTurns.emptyDraft' : 'cloudSessions.emptyError'));
      return;
    }

    locked.current = true;
    try {
      if (track) {
        const parsed = validTasks.map((task) =>
          cloudTurnStartRequestSchema.safeParse({ ...task, projectId }),
        );
        if (parsed.some((entry) => !entry.success)) {
          setLocalError(t('cloudTurns.invalidDraft'));
          return;
        }

        setStarting(true);
        setAttemptedPrompts((current) => {
          const next = new Map(current);
          for (const task of validTasks) next.set(task.requestId, task.promptText);
          return next;
        });
        setView('tracked');
        const results = await Promise.allSettled(
          parsed.flatMap((entry) => (entry.success ? [start.mutateAsync(entry.data)] : [])),
        );
        const invalidEntry = results.every(
          (result) =>
            result.status === 'rejected' &&
            result.reason instanceof ApiError &&
            result.reason.code === 'CLOUD_GEMINI_ENTRY_INVALID',
        );
        if (invalidEntry) {
          setAttemptedPrompts((current) => {
            const next = new Map(current);
            for (const task of validTasks) next.delete(task.requestId);
            return next;
          });
          setView('compose');
          setLocalError(t('cloudTurns.invalidEntry'));
        } else if (results.some((result) => result.status === 'rejected')) {
          setLocalError(t('cloudTurns.requestUnconfirmed'));
        }
        return;
      }

      const response = await launch.mutateAsync({
        projectId,
        providerId: 'gemini-web',
        sessionKind,
        mode,
        staggerMs: 2_000,
        tasks: validTasks.map(({ branchName, promptText, entryUrl }) => ({
          branchName,
          promptText,
          entryUrl,
        })),
      });
      const summary = response.results
        .map((item) => `${item.branchName}: ${statusLabel(item.status)} (${item.message})`)
        .join(' | ');
      onStatusChange?.(summary || null);
    } catch {
      setLocalError(t('cloudTurns.actionFailed'));
    } finally {
      locked.current = false;
      setStarting(false);
    }
  }

  async function handleOpenSession(
    target: Exclude<CloudSessionNavigationTarget, { kind: 'none' }>,
  ) {
    if (target.kind === 'select-tab') {
      await bridge.command(projectId, 'select-tab', target.tabId);
    } else {
      await bridge.command(projectId, 'open-tab', target.url);
    }
    setOpen(false);
  }

  function rememberPrompt(requestId: string, prompt: string) {
    setAttemptedPrompts((current) => new Map(current).set(requestId, prompt));
  }

  function draftFor(turn: CloudTurn) {
    const text = attemptedPrompts.get(turn.requestId);
    if (!text || (turn.status !== 'failed' && !(turn.status === 'paused' && !turn.sessionUrl))) {
      return;
    }
    return {
      text,
      onCopy: (draft: string) => handleCopyPrompt(turn.requestId, draft),
      copied: copiedId === turn.requestId,
    };
  }

  async function handleSelectTab(tabId: string) {
    try {
      await bridge.command(projectId, 'select-tab', tabId);
      setOpen(false);
    } catch (error) {
      setLocalError(error instanceof Error ? error.message : String(error));
    }
  }

  async function handleCopyPrompt(key: string, text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(key);
      setTimeout(() => setCopiedId((curr) => (curr === key ? null : curr)), 1500);
    } catch {
      setLocalError(t('cloudSessions.clipboardFailed'));
    }
  }

  const results = launch.data?.results ?? [];

  const trigger = activeCount
    ? t('cloudTurns.activeCount', { count: activeCount })
    : turns.length
      ? t('cloudTurns.available', { count: turns.length })
      : t('cloudSessions.trigger');

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (next) setView(starting || turns.length ? 'tracked' : 'compose');
        setOpen(next);
      }}
    >
      <DialogTrigger asChild>
        <AppTooltip content={trigger}>
          <Button
            type="button"
            size="icon-xs"
            variant={activeCount ? 'secondary' : 'ghost'}
            className="desktop-browser-icon"
            aria-label={trigger}
          >
            <Sparkles data-icon="inline-start" aria-hidden="true" />
          </Button>
        </AppTooltip>
      </DialogTrigger>
      <DialogContent className="flex max-h-[85vh] max-w-xl flex-col gap-3 overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{t('cloudSessions.title')}</DialogTitle>
          <DialogDescription>{t('cloudSessions.description')}</DialogDescription>
        </DialogHeader>

        <SegmentedRadioGroup
          ariaLabel={t('cloudTurns.section')}
          value={view}
          options={[
            { value: 'compose', label: t('cloudTurns.newSession') },
            {
              value: 'tracked',
              label: turns.length
                ? t('cloudTurns.available', { count: turns.length })
                : t('cloudTurns.trackedSessions'),
            },
          ]}
          onChange={setView}
        />
        {localError ? <FieldError>{localError}</FieldError> : null}
        {view === 'tracked' ? (
          <div className="flex flex-col gap-2">
            <Button
              type="button"
              size="xs"
              variant="outline"
              className="self-end"
              disabled={tracked.isFetching}
              onClick={() => void tracked.refetch()}
            >
              {t('cloudTurns.refresh')}
            </Button>
            {tracked.isError ? (
              <FieldError>{t('cloudTurns.loadFailed')}</FieldError>
            ) : tracked.isPending || (starting && !turns.length) ? (
              <p className="text-sm text-muted-foreground" role="status">
                {t('cloudTurns.loading')}
              </p>
            ) : !turns.length ? (
              <p className="text-sm text-muted-foreground">{t('cloudTurns.empty')}</p>
            ) : null}
            {turns.length ? (
              <CloudTurnSessionList
                projectId={projectId}
                state={state}
                turns={turns.toReversed()}
                draftFor={draftFor}
                promptFor={(turn) => attemptedPrompts.get(turn.requestId)}
                onSubmitPrompt={rememberPrompt}
                onOpenSession={handleOpenSession}
              />
            ) : null}
          </div>
        ) : (
          <div className="flex flex-col gap-4">
            <Field>
              <FieldLabel htmlFor="cloud-entry-url">
                {t(track ? 'cloudTurns.entryUrlLabel' : 'cloudSessions.entryUrlLabel')}
              </FieldLabel>
              <Input
                id="cloud-entry-url"
                value={entryUrl}
                onChange={(e) => setEntryUrl(e.target.value)}
                placeholder={t('cloudSessions.entryUrlPlaceholder')}
                spellCheck={false}
                disabled={pending}
              />
            </Field>

            <div className="flex flex-col gap-1.5">
              <span className="text-xs font-medium text-muted-foreground">
                {t('cloudSessions.sessionKindLabel')}
              </span>
              <SegmentedRadioGroup
                ariaLabel={t('cloudSessions.sessionKindLabel')}
                value={sessionKind}
                disabled={pending}
                options={[
                  { value: 'task', label: t('cloudSessions.sessionKind.task') },
                  { value: 'chat', label: t('cloudSessions.sessionKind.chat') },
                ]}
                onChange={setSessionKind}
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <span className="text-xs font-medium text-muted-foreground">
                {t('cloudSessions.modeLabel')}
              </span>
              <SegmentedRadioGroup
                ariaLabel={t('cloudSessions.modeLabel')}
                value={mode}
                disabled={pending}
                options={[
                  { value: 'prefill', label: t('cloudSessions.mode.prefill') },
                  { value: 'auto-send', label: t('cloudSessions.mode.autoSend') },
                ]}
                onChange={setMode}
              />
            </div>

            <div className="flex flex-col gap-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-muted-foreground tabular-nums">
                  {t(track ? 'cloudTurns.draftsHeading' : 'cloudSessions.tasksHeading', {
                    count: tasks.length,
                  })}
                </span>
                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  disabled={pending || tasks.length >= 4}
                  onClick={addTask}
                >
                  <Plus data-icon="inline-start" aria-hidden="true" />
                  {t('cloudSessions.addTask')}
                </Button>
              </div>

              {tasks.map((task, idx) => (
                <div
                  key={task.id}
                  className="flex flex-col gap-2 rounded-md border border-border bg-muted/20 p-3"
                >
                  <Field>
                    <FieldLabel htmlFor={task.id}>
                      {t(track ? 'cloudTurns.taskName' : 'cloudSessions.branchPlaceholder', {
                        index: idx + 1,
                      })}
                    </FieldLabel>
                    <div className="flex items-center gap-2">
                      <Input
                        id={task.id}
                        value={task.branchName}
                        onChange={(e) => updateTask(task.id, { branchName: e.target.value })}
                        spellCheck={false}
                        maxLength={200}
                        disabled={pending}
                        readOnly={track && attemptedPrompts.has(task.id)}
                      />
                      {tasks.length > 1 ? (
                        <Button
                          type="button"
                          size="icon-xs"
                          variant="ghost"
                          aria-label={t('cloudSessions.removeTask')}
                          disabled={pending}
                          onClick={() => removeTask(task.id)}
                        >
                          <Trash2 data-icon="inline-start" aria-hidden="true" />
                        </Button>
                      ) : null}
                    </div>
                  </Field>
                  <Textarea
                    rows={3}
                    value={task.promptText}
                    onChange={(e) => updateTask(task.id, { promptText: e.target.value })}
                    aria-label={t(
                      track ? 'cloudTurns.taskMessage' : 'cloudSessions.promptPlaceholder',
                    )}
                    placeholder={t(
                      track ? 'cloudTurns.taskMessage' : 'cloudSessions.promptPlaceholder',
                    )}
                    maxLength={32_000}
                    disabled={pending}
                    readOnly={track && attemptedPrompts.has(task.id)}
                  />
                </div>
              ))}
            </div>

            {track ? <FieldDescription>{t('cloudTurns.scope')}</FieldDescription> : null}
            {controlled || !state ? (
              <FieldDescription>
                {t(controlled ? 'cloudTurns.controlBlocked' : 'cloudTurns.browserUnavailable')}
              </FieldDescription>
            ) : null}

            <div className="flex justify-end gap-2">
              <Button type="button" size="sm" variant="outline" onClick={() => setOpen(false)}>
                {t('cloudSessions.close')}
              </Button>
              {track && tasks.every((task) => attemptedPrompts.has(task.id)) && !pending ? (
                <Button type="button" size="sm" onClick={resetDrafts}>
                  {t('cloudTurns.resetDrafts')}
                </Button>
              ) : (
                <Button
                  type="button"
                  size="sm"
                  disabled={!canLaunch}
                  onClick={() => void handleLaunch()}
                >
                  {t(
                    pending
                      ? 'cloudSessions.launching'
                      : track
                        ? 'cloudTurns.start'
                        : 'cloudSessions.launch',
                  )}
                </Button>
              )}
            </div>

            <LegacyLaunchResults
              results={results}
              copiedId={copiedId}
              onCopyPrompt={handleCopyPrompt}
              onSelectTab={handleSelectTab}
            />
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
