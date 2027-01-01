/**
 * @file 在消息、思考和继承记录中打开长正文阅读器。
 * @implementation 复用对话框展示当前有界文本段、读取进度、继续和重试动作。
 * @updated 2027-01-01T14:20:00+08:00
 */
import { use, useState, type ContextType } from 'react';
import { Button } from '@components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@components/ui/dialog';
import { useUiTranslation } from '@/i18n';
import {
  boundMessageBodies,
  TranscriptBodyContext,
} from '@/use-query/sessions/transcript-body-context';

type BodyReader = NonNullable<ContextType<typeof TranscriptBodyContext>>;

function TranscriptBodyDialog({ id, reader }: { id: string; reader: BodyReader }) {
  const { t, locale } = useUiTranslation('chat');
  const [open, setOpen] = useState(false);
  const body = reader.bodies.get(id);
  if (!body || (!open && reader.texts.has(id))) return null;
  const numbers = new Intl.NumberFormat(locale);
  const canContinue = body.status !== 'complete' && (body.status !== 'error' || body.canRetry);

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next && body.status === 'preview' && !body.isFetching) void reader.loadMore(id);
      }}
    >
      <DialogTrigger asChild>
        <Button type="button" variant="ghost" size="xs" data-preserve-scroll>
          {t('transcript.body.open')}
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t('transcript.body.title')}</DialogTitle>
          <DialogDescription>
            {body.loadedLength > body.start
              ? t('transcript.body.progress', {
                  start: numbers.format(body.start + 1),
                  end: numbers.format(body.loadedLength),
                  total: numbers.format(body.utf16Length),
                })
              : t('transcript.body.preview')}
          </DialogDescription>
        </DialogHeader>
        {body.text && (
          <pre
            key={body.start}
            className="max-h-[58dvh] overflow-auto whitespace-pre-wrap break-words rounded-md bg-muted p-3 text-sm text-foreground"
            aria-label={t('transcript.body.title')}
            tabIndex={0}
          >
            {body.text}
          </pre>
        )}
        {body.status === 'error' && (
          <p role="status" className="text-sm text-destructive">
            {t('transcript.body.unavailable')}
          </p>
        )}
        <DialogFooter>
          {body.start > 0 && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={body.isFetching}
              onClick={() => void reader.restart(id)}
            >
              {t('transcript.body.restart')}
            </Button>
          )}
          {canContinue && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={body.isFetching}
              onClick={() =>
                void (body.status === 'error' ? reader.retry(id) : reader.loadMore(id))
              }
            >
              {body.isFetching
                ? t('transcript.body.loading')
                : body.status === 'error'
                  ? t('transcript.body.retry')
                  : t('transcript.body.loadMore')}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function MessageContinuation({ message }: { message?: object }) {
  const reader = use(TranscriptBodyContext);
  const refs = boundMessageBodies(message);
  if (!reader || !refs?.length) return null;
  return refs.map((id) => <TranscriptBodyDialog key={id} id={id} reader={reader} />);
}
