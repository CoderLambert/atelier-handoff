/**
 * @file 预览当前编辑器诊断、片段和投递目标。
 * @implementation 使用已固定的诊断与会话，不跟随焦点。用户确认后核对新建会话及模型版本，只在收到运行或队列回执后展示成功。
 * @updated 2027-01-01T03:23:00+08:00
 */
import { useRef, useState, useSyncExternalStore } from 'react';
import { activeStatuses } from '@shared/types';
import type { DiagnosticHandoff } from '@shared/sessions/interop/diagnostic-handoff';
import { Button } from '@components/ui/button';
import { Checkbox } from '@components/ui/checkbox';
import { Field, FieldLabel, FieldError } from '@components/ui/field';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@components/ui/dialog';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@components/ui/select';
import { useUiTranslation } from '@/i18n';
import { useSessionSnapshot } from '@/use-query/sessions/use-session-snapshot';
import { useDiagnosticFile } from '@/use-query/diagnostic-handoff/use-diagnostic-file';
import { useDiagnosticTargets } from '@/use-query/diagnostic-handoff/use-diagnostic-targets';
import { useCreateDiagnosticSession } from '@/use-query/diagnostic-handoff/use-create-diagnostic-session';
import { useSubmitDiagnostic } from '@/use-query/diagnostic-handoff/use-submit-diagnostic';
import type { DiagnosticPreview } from './store';
import { Receipt } from './receipt';

export default function Preview({
  preview,
  close,
  open,
}: {
  preview: DiagnosticPreview;
  close: () => void;
  open: (id: string, message?: string) => void;
}) {
  const { eventId, projectId, sessionId, filePath, documentVersion, markers } = preview;
  const { t, locale } = useUiTranslation('diagnosticHandoff');
  const [index, select] = useState(0);
  const [include, approve] = useState(false);
  const [destination, choose] = useState(sessionId ? 'current' : '');
  const [model, setModel] = useState('');
  const [error, setError] = useState<'stale' | 'unknown'>();
  const lock = useRef(false);
  const attempt = useRef<DiagnosticHandoff | null>(null);
  const [originalRun, setRun] = useState<string>();
  const choice = markers[index];
  const current = useSyncExternalStore(
    preview.subscribe,
    () => !!choice && preview.current(choice),
  );
  const file = useDiagnosticFile(eventId, projectId, filePath, preview.hash);
  const here = destination === 'current';
  const targets = useDiagnosticTargets(eventId, projectId, here ? sessionId : undefined);
  const session = useSessionSnapshot(here ? sessionId : undefined);
  const create = useCreateDiagnosticSession();
  const submit = useSubmitDiagnostic();
  const target = targets.data?.target;
  const engines = targets.data?.engines ?? [];
  const engine = engines.find((e) => e.engine === (here ? target?.engine : destination));
  const selectedModel = here
    ? (session.data?.session.draft.model ?? engine?.models[0])
    : model || engine?.models[0];
  const active = here
    ? session.data?.runs.find((run) => activeStatuses.includes(run.status))
    : undefined;
  const busy = Boolean(active || (here && session.data?.messageQueue?.items.length));
  const working = create.isPending || submit.isPending;
  const locked = working || !!error || submit.isSuccess;
  const loading = file.isPending || targets.isPending || (here && session.isPending);
  const failure = file.isError || targets.isError || (here && session.isError);
  const invalid = here && (target?.scope.worktreeId || session.data?.workspace);
  const valid =
    !!engine?.available &&
    !!selectedModel &&
    (!here ||
      (target &&
        session.data?.session.id === target.sessionId &&
        session.data.session.status === 'active' &&
        !invalid));
  const ready = current && !loading && !failure && valid;
  const { data: baseline } = file;
  if (!choice) return null;
  const { diagnostic: d, snippet, origin } = choice;
  const receipt = submit.data;
  const accepted = submit.variables?.target;
  const submitPreview = async () => {
    if (!choice || !baseline || !engine || !ready || lock.current || receipt) return;
    lock.current = true;
    setError(undefined);
    try {
      if (!preview.current(choice)) throw new Error('DIAGNOSTIC_CHANGED');
      if (!attempt.current) {
        const confirmed = here
          ? target
          : await create.mutateAsync({
              projectId,
              engine: engine.engine,
              model: selectedModel,
              draftId: eventId,
            });
        if (!confirmed || !preview.current(choice)) throw new Error('DIAGNOSTIC_CHANGED');
        setRun(active?.id);
        attempt.current = {
          eventId,
          target: confirmed,
          model: selectedModel,
          locale,
          diagnostic: choice.diagnostic,
          origin: choice.origin,
          documentVersion,
          editorVersion: baseline.editorVersion,
          contentVersion: baseline.contentVersion,
          ...(include && choice.snippet ? { snippet: choice.snippet } : {}),
        };
      }
      await submit.mutateAsync(attempt.current);
    } catch (cause) {
      setError(
        !preview.current(choice) ||
          (cause instanceof Error && cause.message === 'DIAGNOSTIC_CHANGED') ||
          (cause instanceof Error &&
            'status' in cause &&
            [404, 403, 409].includes(Number(cause.status)))
          ? 'stale'
          : 'unknown',
      );
    } finally {
      lock.current = false;
    }
  };
  function status() {
    if (!current || error === 'stale') return <FieldError>{t('stale')}</FieldError>;
    if (error) return <FieldError>{t(error)}</FieldError>;
    if (loading) return <p role="status">{t('loading')}</p>;
    if (failure) return <FieldError>{t('failed')}</FieldError>;
    if (invalid) return <FieldError>{t('tree')}</FieldError>;
    if (destination && !valid) return <FieldError>{t('unavailable')}</FieldError>;
    return busy ? <p role="status">{t('busy')}</p> : null;
  }
  return (
    <Dialog
      open
      onOpenChange={(value) => {
        if (!value && !lock.current) close();
      }}
    >
      <DialogContent
        className="flex w-[min(580px,calc(100%-32px))] flex-col overflow-hidden"
        showCloseButton={!working}
        onCloseAutoFocus={(e) => {
          e.preventDefault();
          preview.focus();
        }}
      >
        <DialogHeader>
          <DialogTitle>{t('title')}</DialogTitle>
          <DialogDescription>{t('description')}</DialogDescription>
        </DialogHeader>
        <div className="flex min-h-0 flex-col gap-4 overflow-auto text-sm">
          {markers.length > 1 && !receipt && (
            <Field>
              <FieldLabel htmlFor="diagnostic-choice">{t('issue')}</FieldLabel>
              <Select
                value={String(index)}
                disabled={locked}
                onValueChange={(value) => {
                  select(Number(value));
                  approve(false);
                }}
              >
                <SelectTrigger id="diagnostic-choice" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectGroup>
                    {markers.map(({ diagnostic }, i) => (
                      <SelectItem key={String(i)} value={String(i)}>
                        {diagnostic.source} {diagnostic.code} · {diagnostic.message.slice(0, 65)}
                      </SelectItem>
                    ))}
                  </SelectGroup>
                </SelectContent>
              </Select>
            </Field>
          )}
          <div className="flex flex-col gap-1 rounded-md bg-muted p-3 wrap-anywhere">
            <code className="tabular-nums">
              {filePath}:{d.line}:{d.column}–{d.endLine}:{d.endColumn}
            </code>
            <p className="text-xs text-muted-foreground">
              {t(origin === 'lsp' ? 'source' : 'marker')} · {d.source} {d.code}
            </p>
            <p className="max-h-32 overflow-auto whitespace-pre-wrap">{d.message}</p>
          </div>
          {receipt && accepted ? (
            <Receipt
              preview={preview}
              receipt={receipt}
              originalRun={originalRun}
              sessionId={accepted.sessionId}
              editorOnly={origin === 'marker'}
              open={open}
              close={close}
            />
          ) : (
            <>
              {baseline && (
                <Field>
                  <p className="text-muted-foreground">
                    {t(baseline.editorVersion === baseline.contentVersion ? 'saved' : 'unsaved', {
                      version: documentVersion,
                    })}
                  </p>
                  {snippet && (
                    <>
                      <FieldLabel htmlFor="diagnostic-excerpt">
                        <Checkbox
                          id="diagnostic-excerpt"
                          checked={include}
                          disabled={locked}
                          onCheckedChange={approve}
                        />
                        {t('include')}
                      </FieldLabel>
                      <pre className="max-h-28 overflow-auto rounded-md border border-border px-3 py-2 text-xs">
                        {snippet}
                      </pre>
                    </>
                  )}
                </Field>
              )}
              <Field>
                <FieldLabel htmlFor="diagnostic-target">{t('target')}</FieldLabel>
                <Select
                  disabled={locked}
                  value={destination}
                  onValueChange={(value) => {
                    choose(value);
                    setModel('');
                  }}
                >
                  <SelectTrigger id="diagnostic-target" className="w-full">
                    <SelectValue placeholder={t('target')} />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectGroup>
                      {sessionId && (
                        <SelectItem value="current">
                          {t('current', { name: session.data?.session.title || sessionId })}
                        </SelectItem>
                      )}
                      {engines.map((e) => (
                        <SelectItem key={e.engine} value={e.engine} disabled={!e.available}>
                          {t('create', { engine: e.engine })}
                        </SelectItem>
                      ))}
                    </SelectGroup>
                  </SelectContent>
                </Select>
                {here && target && (
                  <p className="text-xs text-muted-foreground wrap-anywhere">
                    {target.engine} · {selectedModel} · {target.sessionId}
                  </p>
                )}
              </Field>
              {!here && engine && (
                <Field>
                  <FieldLabel htmlFor="diagnostic-model">{t('model')}</FieldLabel>
                  <Select value={selectedModel} disabled={locked} onValueChange={setModel}>
                    <SelectTrigger id="diagnostic-model" className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectGroup>
                        {engine.models.map((m) => (
                          <SelectItem key={m} value={m}>
                            {m}
                          </SelectItem>
                        ))}
                      </SelectGroup>
                    </SelectContent>
                  </Select>
                </Field>
              )}
              {status()}
            </>
          )}
        </div>
        {!receipt && (
          <DialogFooter>
            <Button variant="outline" onClick={close} disabled={working}>
              {t('cancel')}
            </Button>
            {failure ? (
              <Button
                onClick={() => {
                  if (file.isError) void file.refetch();
                  if (targets.isError) void targets.refetch();
                  if (here && session.isError) void session.refetch();
                }}
              >
                {t('retry')}
              </Button>
            ) : (
              <Button
                disabled={!ready || working || error === 'stale'}
                onClick={() => void submitPreview()}
              >
                {t(working ? 'sending' : error ? 'retry' : busy ? 'queue' : 'send')}
              </Button>
            )}
          </DialogFooter>
        )}
      </DialogContent>
    </Dialog>
  );
}
