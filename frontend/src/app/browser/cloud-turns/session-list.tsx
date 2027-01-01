/**
 * @file 展示项目 Gemini 任务轮次并提供原会话操作。
 * @implementation 显示本轮结果、只读核对与本地停止，追问绑定完成轮次和单次请求 ID。
 * @updated 2027-01-02T00:08:15+08:00
 */
import { useId, useRef, useState } from 'react';
import { ExternalLink } from 'lucide-react';
import { Badge, type BadgeProps } from '@components/ui/badge';
import { Button } from '@components/ui/button';
import { Field, FieldError, FieldLabel } from '@components/ui/field';
import { Textarea } from '@components/ui/textarea';
import {
  resolveCloudSessionNavigationTarget,
  type CloudSessionNavigationTarget,
  type DesktopBrowserState,
} from '@shared/desktop/browser';
import type { CloudTurn } from '@shared/desktop/cloud-sessions';
import { useUiTranslation } from '@/i18n';
import { isCloudTurnActive } from '@/use-query/browser/use-cloud-turn-status';
import { useFollowUpCloudTurn } from '@/use-query/browser/use-follow-up-cloud-turn';
import { useStopCloudTurn } from '@/use-query/browser/use-stop-cloud-turn';
import { useRecheckCloudTurn } from '@/use-query/browser/use-recheck-cloud-turn';

const statusVariant: Record<CloudTurn['status'], BadgeProps['variant']> = {
  preparing: 'info',
  submitting: 'info',
  waiting: 'info',
  completed: 'success',
  uncertain: 'warning',
  paused: 'warning',
  failed: 'destructive',
  stopped: 'secondary',
};

const reasonEntries = [
  ['page_changed', 'cloudTurns.reason.pageChanged'],
  ['auth', 'cloudTurns.reason.auth'],
  ['verification_required', 'cloudTurns.reason.verificationRequired'],
  ['approval', 'cloudTurns.reason.approval'],
  ['error', 'cloudTurns.reason.error'],
  ['human_controlled', 'cloudTurns.reason.humanControlled'],
  ['tab_detached', 'cloudTurns.reason.tabDetached'],
  ['browser_unavailable', 'cloudTurns.reason.browserUnavailable'],
  ['mode_unknown', 'cloudTurns.reason.modeUnknown'],
  ['task_control_unavailable', 'cloudTurns.reason.taskControlUnavailable'],
  ['input_control_unavailable', 'cloudTurns.reason.inputControlUnavailable'],
  ['page_busy', 'cloudTurns.reason.pageBusy'],
  ['input_unavailable', 'cloudTurns.reason.inputUnavailable'],
  ['draft_present', 'cloudTurns.reason.draftPresent'],
  ['history_changed', 'cloudTurns.reason.historyChanged'],
  ['history_unavailable', 'cloudTurns.reason.historyUnavailable'],
  ['send_unavailable', 'cloudTurns.reason.sendUnavailable'],
  ['submission_unconfirmed', 'cloudTurns.reason.submissionUnconfirmed'],
  ['observation_timeout', 'cloudTurns.reason.observationTimeout'],
] as const;
const reasons = new Map<string, (typeof reasonEntries)[number][1]>(reasonEntries);

interface SessionProps {
  projectId: string;
  state?: DesktopBrowserState;
  onOpenSession: (target: Exclude<CloudSessionNavigationTarget, { kind: 'none' }>) => Promise<void>;
  copyDraft?: { text: string; onCopy: (text: string) => Promise<void>; copied: boolean };
  initialPrompt?: string;
  onSubmitPrompt: (requestId: string, prompt: string) => void;
}

function TrackedSession({
  projectId,
  state,
  turn,
  onOpenSession,
  copyDraft,
  initialPrompt,
  onSubmitPrompt,
}: SessionProps & { turn: CloudTurn }) {
  const { t, locale } = useUiTranslation('browser');
  const promptId = useId();
  const followUp = useFollowUpCloudTurn();
  const stop = useStopCloudTurn();
  const recheck = useRecheckCloudTurn();
  const [prompt, setPrompt] = useState(turn.status === 'completed' ? '' : (initialPrompt ?? ''));
  const [showFollowUp, setShowFollowUp] = useState(false);
  const [failedAction, setFailedAction] = useState<'action' | 'open'>();
  const [unconfirmed, setUnconfirmed] = useState(false);
  const inFlight = useRef(false);
  const followUpRequestId = useRef<string>(undefined);
  const target = resolveCloudSessionNavigationTarget({
    tabId: turn.tabId,
    sessionUrl: turn.sessionUrl,
    openTabs: state?.tabs ?? [],
  });
  const controlled = Boolean(
    state?.transferring ||
    state?.control ||
    state?.tabs.some((tab) => tab.id === turn.tabId && tab.control),
  );
  const pending = followUp.isPending || stop.isPending || recheck.isPending;
  const active = isCloudTurnActive(turn.status);
  const needsCheck = turn.status === 'uncertain' || turn.status === 'paused';
  const canRecheck = (needsCheck || turn.status === 'stopped') && target.kind !== 'none';
  const canFollowUp = turn.canFollowUp ?? (turn.status === 'completed' && Boolean(turn.sessionUrl));
  // Server diagnostics are stable codes. The state remains readable if a newer runtime adds one.
  const reason = turn.message ? reasons.get(turn.message) : undefined;

  async function run(action: 'follow-up' | 'stop' | 'recheck' | 'open') {
    if (inFlight.current) return;
    if ((action === 'follow-up' || action === 'recheck') && (!state || controlled)) return;

    inFlight.current = true;
    setFailedAction(undefined);
    try {
      const input = { projectId, turnId: turn.turnId };
      switch (action) {
        case 'follow-up': {
          const promptText = prompt.trim();
          if (!canFollowUp || !promptText) return;
          followUpRequestId.current ??= crypto.randomUUID();
          onSubmitPrompt(followUpRequestId.current, promptText);
          await followUp.mutateAsync({
            ...input,
            requestId: followUpRequestId.current,
            promptText,
          });
          setShowFollowUp(false);
          setPrompt('');
          setUnconfirmed(false);
          break;
        }
        case 'stop':
          await stop.mutateAsync(input);
          break;
        case 'recheck':
          await recheck.mutateAsync(input);
          break;
        case 'open':
          if (target.kind !== 'none') await onOpenSession(target);
          break;
      }
    } catch {
      if (action === 'follow-up') setUnconfirmed(true);
      else setFailedAction(action === 'open' ? 'open' : 'action');
    } finally {
      inFlight.current = false;
    }
  }

  return (
    <li className="flex min-w-0 flex-col gap-2 rounded-md border border-border p-3">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className="min-w-0 flex-1 font-mono text-sm font-medium [overflow-wrap:anywhere]">
          {turn.branchName}
        </span>
        <span className="text-xs tabular-nums text-muted-foreground">
          {t('cloudTurns.turnCount', {
            turn: new Intl.NumberFormat(locale).format(turn.turnCount),
          })}
        </span>
        <Badge variant={statusVariant[turn.status]}>{t(`cloudTurns.status.${turn.status}`)}</Badge>
      </div>
      {reason ? <p className="text-xs text-muted-foreground">{t(reason)}</p> : null}
      {turn.status === 'uncertain' ? (
        <p className="text-xs text-muted-foreground">{t('cloudTurns.uncertainHelp')}</p>
      ) : null}
      {turn.status === 'stopped' ? (
        <p className="text-xs text-muted-foreground">{t('cloudTurns.stoppedHelp')}</p>
      ) : null}
      {turn.replyText ? (
        <p className="max-h-52 overflow-auto whitespace-pre-wrap text-sm [overflow-wrap:anywhere]">
          {turn.replyText}
        </p>
      ) : null}
      {turn.replyTruncated ? (
        <p className="text-xs text-muted-foreground">{t('cloudTurns.replyTruncated')}</p>
      ) : null}

      <div className="flex flex-wrap gap-2">
        {target.kind !== 'none' ? (
          <Button
            type="button"
            size="xs"
            variant="outline"
            disabled={pending}
            onClick={() => void run('open')}
          >
            <ExternalLink data-icon="inline-start" aria-hidden="true" />
            {t('cloudTurns.openSession')}
          </Button>
        ) : null}
        {canFollowUp ? (
          <Button
            type="button"
            size="xs"
            variant="outline"
            onClick={() => setShowFollowUp((open) => !open)}
            aria-expanded={showFollowUp}
            disabled={pending}
          >
            {t(showFollowUp ? 'cloudTurns.cancelFollowUp' : 'cloudTurns.followUp')}
          </Button>
        ) : null}
        {canRecheck ? (
          <Button
            type="button"
            size="xs"
            variant="outline"
            disabled={pending || !state || controlled}
            onClick={() => void run('recheck')}
          >
            {t('cloudTurns.recheck')}
          </Button>
        ) : null}
        {active || needsCheck ? (
          <Button
            type="button"
            size="xs"
            variant="outline"
            disabled={pending}
            onClick={() => void run('stop')}
          >
            {t('cloudTurns.stop')}
          </Button>
        ) : null}
        {copyDraft ? (
          <Button
            type="button"
            size="xs"
            variant="outline"
            onClick={() => void copyDraft.onCopy(copyDraft.text)}
          >
            {t(copyDraft.copied ? 'cloudSessions.copiedPrompt' : 'cloudSessions.copyPrompt')}
          </Button>
        ) : null}
      </div>

      {showFollowUp && canFollowUp ? (
        <Field>
          <FieldLabel htmlFor={promptId}>{t('cloudTurns.followUpPrompt')}</FieldLabel>
          <Textarea
            id={promptId}
            rows={3}
            maxLength={32_000}
            value={prompt}
            readOnly={unconfirmed}
            onChange={(event) => setPrompt(event.target.value)}
            disabled={pending}
          />
          <Button
            type="button"
            size="sm"
            className="self-end"
            onClick={() => void run('follow-up')}
            disabled={pending || controlled || !state || !prompt.trim()}
          >
            {t(unconfirmed ? 'cloudTurns.retryFollowUp' : 'cloudTurns.sendFollowUp')}
          </Button>
        </Field>
      ) : null}
      {unconfirmed ? <FieldError>{t('cloudTurns.requestUnconfirmed')}</FieldError> : null}
      {failedAction ? (
        <FieldError>
          {t(failedAction === 'open' ? 'cloudTurns.openFailed' : 'cloudTurns.actionFailed')}
        </FieldError>
      ) : null}
      {controlled && (showFollowUp || canRecheck) ? (
        <p className="text-xs text-muted-foreground">{t('cloudTurns.controlBlocked')}</p>
      ) : null}
    </li>
  );
}

export function CloudTurnSessionList({
  turns,
  draftFor,
  promptFor,
  ...session
}: Omit<SessionProps, 'copyDraft' | 'initialPrompt'> & {
  turns: CloudTurn[];
  draftFor: (turn: CloudTurn) => SessionProps['copyDraft'];
  promptFor: (turn: CloudTurn) => string | undefined;
}) {
  return (
    <ul className="flex flex-col gap-2">
      {turns.map((turn) => (
        <TrackedSession
          key={turn.turnId}
          {...session}
          turn={turn}
          copyDraft={draftFor(turn)}
          initialPrompt={promptFor(turn)}
        />
      ))}
    </ul>
  );
}
