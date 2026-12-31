/**
 * @file 提供当前项目原消息和上下文的只读历史检索。
 * @implementation 提交后逐批搜索，离开或改词时取消并清理；原消息复验成功且窗口仍有效才打开任务轨迹。
 * @updated 2027-01-01T02:24:00+08:00
 */
import { useNavigate } from '@tanstack/react-router';
import { useLayoutEffect, useRef, useState } from 'react';
import type { HistoryCursor, HistoryHit } from '@shared/memory/history';
import { Button } from '@components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@components/ui/dialog';
import { Input } from '@components/ui/input';
import { useUiTranslation } from '@/i18n';
import { useMemoryHistory } from '@/use-query/memory/use-memory-history';
import { useVerifyHistorySource } from '@/use-query/memory/use-verify-history-source';

function MessageHit({
  hit,
  disabled,
  open,
}: {
  hit: HistoryHit;
  disabled: boolean;
  open: () => void;
}) {
  const { t, locale } = useUiTranslation('chat');
  const author = (role: HistoryHit['role']) =>
    t(role === 'user' ? 'conversation.you' : 'conversation.assistant');
  return (
    <article className="grid gap-2 border-t pt-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-medium">
          {hit.title || t('experience.session', { id: hit.sessionId })}
        </h3>
        <Button size="sm" variant="outline" disabled={disabled} onClick={open}>
          {t('history.open')}
        </Button>
      </div>
      <p className="text-xs text-muted-foreground">
        {t(`history.${hit.kind}`)} · {author(hit.role)} ·{' '}
        <time dateTime={hit.createdAt}>{new Date(hit.createdAt).toLocaleString(locale)}</time>
      </p>
      <p className="whitespace-pre-wrap">{hit.excerpt}</p>
      <details>
        <summary className="cursor-pointer text-xs text-muted-foreground">
          {t('history.context')}
        </summary>
        <p className="text-xs text-muted-foreground">
          {t('experience.session', { id: hit.sessionId })} ·{' '}
          {t('experience.run', { id: hit.runId })} · {t('history.message', { id: hit.messageId })}
        </p>
        {hit.context.map((quote, index) => (
          <p className="whitespace-pre-wrap" key={index}>
            {author(quote.role)} · {quote.excerpt}
          </p>
        ))}
      </details>
    </article>
  );
}

export default function MemoryHistoryDialog({
  projectId,
  onClose,
  onRestoreFocus,
}: {
  projectId: string;
  onClose: () => void;
  onRestoreFocus: () => void;
}) {
  const { t } = useUiTranslation('chat');
  const navigate = useNavigate();
  const [text, setText] = useState('');
  const query = text.trim();
  const active = useRef<AbortController | null>(null);
  const search = useMemoryHistory(projectId);
  const verify = useVerifyHistorySource(projectId);
  const busy = search.isPending || verify.isPending;
  const valid = query.length >= 2 && query.length <= 160;
  const view = search.data;
  const next = view?.next;

  useLayoutEffect(() => () => active.current?.abort(), []);

  function clear() {
    active.current?.abort();
    search.reset();
    verify.reset();
  }
  function close() {
    active.current?.abort();
    onClose();
  }
  function submit(cursor?: HistoryCursor) {
    if (!valid || busy) return;
    clear();
    active.current = new AbortController();
    search.mutate({ request: { query, confirmed: true, cursor }, signal: active.current.signal });
  }
  function openSource({ sessionId, runId, messageId, fingerprint }: HistoryHit) {
    if (busy) return;
    active.current?.abort();
    active.current = new AbortController();
    const { signal } = active.current;
    verify.mutate(
      { request: { sessionId, runId, messageId, fingerprint, confirmed: true }, signal },
      {
        onError: () => {
          if (!signal.aborted) search.reset();
        },
        onSuccess: () => {
          if (signal.aborted) return;
          void navigate({ to: '/sessions/$sessionId/trace/$runId', params: { sessionId, runId } });
          close();
        },
      },
    );
  }
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) close();
      }}
    >
      <DialogContent
        className="flex w-full max-w-xl flex-col overflow-hidden"
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          onRestoreFocus();
        }}
      >
        <DialogHeader className="shrink-0">
          <DialogTitle>{t('history.title')}</DialogTitle>
          <DialogDescription>{t('history.description')}</DialogDescription>
        </DialogHeader>
        <form
          className="grid shrink-0 gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            event.stopPropagation();
            submit();
          }}
        >
          <p className="text-xs text-muted-foreground">{t('history.limits')}</p>
          <div className="flex items-center gap-2">
            <Input
              aria-label={t('history.input')}
              placeholder={t('history.placeholder')}
              autoComplete="off"
              maxLength={160}
              value={text}
              onChange={(event) => {
                clear();
                setText(event.target.value);
              }}
            />
            <Button type="submit" disabled={!valid || busy}>
              {t('history.search')}
            </Button>
          </div>
        </form>
        <div className="grid min-h-0 gap-3 overflow-y-auto px-1 text-sm [overflow-wrap:anywhere]">
          {busy && (
            <p role="status">{t(search.isPending ? 'history.loading' : 'history.verifying')}</p>
          )}
          {(search.isError || verify.isError) && (
            <p className="text-destructive" role="alert">
              {t(search.isError ? 'history.failed' : 'history.invalid')}
            </p>
          )}
          {view?.partial && <p className="text-xs text-muted-foreground">{t('history.partial')}</p>}
          {view && !view.hits.length && <p role="status">{t('history.empty')}</p>}
          {view?.hits.map((hit) => (
            <MessageHit
              key={hit.messageId}
              hit={hit}
              disabled={busy}
              open={() => openSource(hit)}
            />
          ))}
        </div>
        <DialogFooter className="shrink-0">
          {next && (
            <Button variant="outline" disabled={busy} onClick={() => submit(next)}>
              {t('history.earlier')}
            </Button>
          )}
          <Button variant="outline" onClick={close}>
            {t('personal.close')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
