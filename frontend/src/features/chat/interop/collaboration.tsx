/**
 * @file 选择跨引擎目标并展示委派状态与回信。
 * @implementation 委派采用来源草稿的 Codex 模式、权限与强度。审批和取消独立请求。
 * @updated 2027-01-01T20:10:22+08:00
 */
import { useId, useState } from 'react';
import type { Draft } from '@shared/types';
import type { InteropEngine } from '@shared/sessions/interop/http';
import type { CollaborationView } from '@shared/sessions/interop/collaboration';
import { useUiTranslation } from '@/i18n';
import { Button } from '@components/ui/button';
import { Field, FieldLabel, FieldDescription, FieldError } from '@components/ui/field';
import {
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectGroup,
  SelectItem,
} from '@components/ui/select';
import { Textarea } from '@components/ui/textarea';
import { useSendSessionMessage } from '@/use-query/sessions/use-send-session-message';
import { useCollaboration } from '@/use-query/interop/use-collaboration';
import { useCancelTask } from '@/use-query/interop/use-cancel-task';
import { NewSession } from '../composer/engine-picker/new-session';
import { engineNames } from '../composer/engine-picker/controls';

interface Source {
  projectId: string;
  sessionId: string;
  engine: InteropEngine['engine'];
  draft: Draft;
  busy: boolean;
}

export function Collaboration({ projectId, sessionId, engine, draft, busy }: Source) {
  const { t } = useUiTranslation('interop');
  const id = useId();
  const view = useCollaboration(projectId, sessionId);
  const send = useSendSessionMessage();
  const [targetId, setTargetId] = useState('');
  const [summary, setSummary] = useState('');
  const [create, setCreate] = useState(false);
  const peer = engine === 'claude' ? 'codex' : 'claude';
  const data = view.data;
  const targets =
    data?.targets.filter((item) => item.engine === peer && item.sessionId !== sessionId) ?? [];
  const current = targets.find((item) => item.sessionId === targetId);
  const approved =
    draft.mode === 'edit' &&
    !draft.approvalMode &&
    draft.executionPreference !== 'native-v1' &&
    (engine !== 'codex' || draft.codexAccess === 'auto' || draft.codexAccess === 'full-access');
  const blocked =
    !current ||
    current.busy ||
    busy ||
    !approved ||
    send.isPending ||
    !summary.trim() ||
    !data?.available ||
    view.isError;
  function request() {
    if (blocked) return;
    const payload = JSON.stringify({
      targetSessionId: targetId,
      summary: summary.trim(),
      messageId: crypto.randomUUID(),
      deadline: new Date(Date.now() + 540000).toISOString(),
    });
    send.mutate(
      {
        sessionId,
        body: {
          text: t('instructions', { payload }),
          model: draft.model,
          ...(engine === 'codex'
            ? {
                codexMode: draft.codexMode,
                codexAccess: draft.codexAccess,
                codexEffort: draft.codexEffort,
              }
            : {}),
          mode: 'edit',
          executionPreference: 'project-v1',
          attachmentIds: [],
          contextPaths: [],
          idempotencyKey: crypto.randomUUID(),
          memoryDisabled: true,
        },
      },
      {
        onSuccess: () => {
          setSummary('');
          void view.refetch();
        },
      },
    );
  }
  if (view.isPending) return <p role="status">{t('busy')}</p>;
  if (view.isError)
    return (
      <div className="flex items-center justify-between">
        <FieldError>{t('collaborationError')}</FieldError>
        <Button variant="outline" onClick={() => void view.refetch()}>
          {t('refresh')}
        </Button>
      </div>
    );
  return (
    <div className="flex flex-col gap-4">
      {!data?.available || engine === 'acp' ? (
        <FieldDescription>
          {t(
            data?.reason === 'disabled'
              ? 'collaborationDisabled'
              : data?.reason === 'unavailable'
                ? 'collaborationError'
                : 'unsupported',
          )}
        </FieldDescription>
      ) : (
        <>
          <Field>
            <div className="flex items-center justify-between gap-2">
              <FieldLabel htmlFor={id}>{t('targets')}</FieldLabel>
              <Button
                size="xs"
                variant="outline"
                aria-expanded={create}
                disabled={send.isPending}
                onClick={() => setCreate(!create)}
              >
                {t('createTarget', { engine: engineNames[peer] })}
              </Button>
            </div>
            {create ? (
              <NewSession
                projectId={projectId}
                initial={peer}
                collaboration
                onCreated={(next) => {
                  setCreate(false);
                  setTargetId(next);
                  void view.refetch();
                }}
              />
            ) : (
              <Select
                value={current?.sessionId ?? ''}
                disabled={send.isPending || !targets.length}
                onValueChange={setTargetId}
              >
                <SelectTrigger id={id} className="w-full">
                  <SelectValue placeholder={t('targetPlaceholder')} />
                </SelectTrigger>
                <SelectContent>
                  <SelectGroup>
                    {targets.map((item) => (
                      <SelectItem value={item.sessionId} key={item.sessionId} disabled={item.busy}>
                        {engineNames[item.engine]} ·{' '}
                        {item.busy ? t('targetBusy', { id: item.sessionId }) : item.sessionId}
                      </SelectItem>
                    ))}
                  </SelectGroup>
                </SelectContent>
              </Select>
            )}
          </Field>
          <Field>
            <FieldLabel htmlFor={id + '-task'}>{t('task')}</FieldLabel>
            <Textarea
              id={id + '-task'}
              maxLength={4096}
              disabled={send.isPending}
              value={summary}
              onChange={(e) => {
                setSummary(e.target.value);
                send.reset();
              }}
            />
            <FieldDescription>{t('reviewTask')}</FieldDescription>
            {busy || !approved ? (
              <FieldDescription>
                {t(
                  busy
                    ? 'waiting'
                    : engine === 'codex'
                      ? 'codexApprovalRequired'
                      : 'approvalRequired',
                )}
              </FieldDescription>
            ) : null}
          </Field>
          {send.isError && <FieldError>{t('sendError')}</FieldError>}
          {send.isSuccess && <p role="status">{t('sent')}</p>}
          <Button className="self-end" disabled={blocked || create} onClick={request}>
            {t('request')}
          </Button>
        </>
      )}
      <Tasks projectId={projectId} sessionId={sessionId} tasks={data?.tasks ?? []} />
    </div>
  );
}

function Tasks({
  projectId,
  sessionId,
  tasks,
}: {
  projectId: string;
  sessionId: string;
  tasks: CollaborationView['tasks'];
}) {
  const { t } = useUiTranslation('interop');
  const cancel = useCancelTask(projectId, sessionId);
  return (
    <section className="flex flex-col gap-2 border-t border-border pt-3">
      <h3 className="font-medium">{t('history')}</h3>
      {cancel.isError && <FieldError>{t('cancelError')}</FieldError>}
      {!tasks.length && <FieldDescription>{t('empty')}</FieldDescription>}
      {tasks.map((task) => (
        <article key={task.taskId} className="flex flex-col gap-2 text-sm">
          <div className="flex items-center justify-between gap-2">
            <span>
              {engineNames[task.engine]} · {task.targetSessionId}
            </span>
            <span className="shrink-0" role="status">
              {t(task.status)}
            </span>
          </div>
          <p className="whitespace-pre-wrap text-muted-foreground">{task.summary}</p>
          {task.replies.map((reply) => (
            <p className="whitespace-pre-wrap" key={reply.messageId}>
              {reply.summary}
            </p>
          ))}
          {['queued', 'accepted', 'running'].includes(task.status) && (
            <Button
              variant="outline"
              className="self-end"
              size="sm"
              disabled={cancel.isPending}
              onClick={() => cancel.mutate(task.taskId)}
            >
              {t('cancel')}
            </Button>
          )}
        </article>
      ))}
    </section>
  );
}
