/**
 * @file 展示经会话授权的分页回执和二进制附件。
 * @implementation 单页读取长文本并校验续页，完整单页可展示原生差异，组件卸载或范围失效时释放媒体地址。
 * @updated 2027-01-01T20:20:25+08:00
 */
import { useEffect, useState } from 'react';
import { Button } from '@components/ui/button';
import { useUiTranslation } from '@/i18n';
import {
  transcriptErrorCodeSchema,
  transcriptErrorMessages,
} from '@shared/sessions/performance/errors';
import type { TranscriptText } from '@shared/sessions/performance/projection';
import {
  canRetryTranscriptReceipt,
  useTranscriptReceiptMedia,
  useTranscriptReceiptPage,
} from '@/use-query/sessions/transcript-receipt-queries';
import type {
  TranscriptContentReference,
  TranscriptPermissionBinding,
  TranscriptToolBinding,
} from '@/use-query/sessions/transcript-receipt';
import type { TranscriptContentPage } from '@shared/sessions/performance/reads';
import { parseNativeTool } from '@shared/sessions/interop/native-tool';
import { CodexDiff } from './codex-diff';
import { ErrorNotice, Loading, errorMessage, preClass } from '../shared';

type Binding = TranscriptToolBinding | TranscriptPermissionBinding;

export function TranscriptReceiptError({
  error,
  onRetry,
}: {
  error: unknown;
  onRetry?: () => void;
}) {
  const { locale } = useUiTranslation('inspector');
  const code = transcriptErrorCodeSchema.safeParse(
    error && typeof error === 'object' && 'code' in error ? error.code : undefined,
  );
  return (
    <ErrorNotice
      message={code.success ? transcriptErrorMessages[code.data][locale] : errorMessage(error)}
      onRetry={canRetryTranscriptReceipt(error) ? onRetry : undefined}
    />
  );
}

export function TranscriptReceiptContent({
  binding,
  label,
  text,
  codex,
}: {
  codex?: 'input' | 'diff';
  binding: Binding;
  label: string;
  text: TranscriptText;
}) {
  const { t } = useUiTranslation('inspector');
  const [open, setOpen] = useState(false);
  const preview =
    codex === 'input' && text.format === 'reference' ? null : (
      <pre className={preClass} tabIndex={0}>
        {(text.format === 'inline' ? text.text : text.preview) || t('tool.empty')}
      </pre>
    );
  return (
    <section aria-label={label} className="flex min-w-0 flex-col gap-2">
      <h4 className="tool-detail__label">{label}</h4>
      {text.format === 'inline' || !open ? (
        codex === 'diff' && text.format === 'inline' ? (
          <CodexDiff text={text.text}>{preview}</CodexDiff>
        ) : (
          preview
        )
      ) : (
        <TranscriptReceiptPages binding={binding} reference={text} label={label} codex={codex} />
      )}
      {text.format === 'reference' ? (
        <Button
          className="self-start"
          type="button"
          size="sm"
          variant="outline"
          data-preserve-scroll
          aria-expanded={open}
          onClick={() => setOpen(!open)}
        >
          {t(open ? 'tool.closeContent' : 'tool.readContent')}
        </Button>
      ) : null}
    </section>
  );
}

export function TranscriptReceiptPages({
  binding,
  reference,
  label,
  codex,
}: {
  codex?: 'input' | 'diff';
  binding: Binding;
  reference: TranscriptContentReference;
  label: string;
}) {
  const { t, locale } = useUiTranslation('inspector');
  // Keep visited offsets, plus one adjacent page for continuation validation.
  const [position, setPosition] = useState<{
    offsets: number[];
    previous?: TranscriptContentPage;
  }>({ offsets: [0] });
  const offset = position.offsets.at(-1) ?? 0;
  const { query, current } = useTranscriptReceiptPage(
    binding,
    reference,
    offset,
    position.previous,
  );
  if (!current) return null;
  const page = query.data;
  const whole = page && page.offset === 0 && page.nextOffset === null;
  const native =
    whole && codex === 'input' && binding.entry.kind === 'tool'
      ? parseNativeTool(binding.entry.name, page.text)
      : undefined;
  const rawPage =
    page && !query.error ? (
      <pre key={offset} aria-label={label} className={preClass} tabIndex={0}>
        {(native?.summary ?? page.text) || t('tool.emptyOutput')}
      </pre>
    ) : null;
  return (
    <div className="flex min-w-0 flex-col gap-2" aria-busy={query.isFetching}>
      {query.isPending ? <Loading /> : null}
      {query.error ? (
        <TranscriptReceiptError error={query.error} onRetry={() => void query.refetch()} />
      ) : null}
      {rawPage && codex === 'diff' && whole ? (
        <CodexDiff text={page.text}>{rawPage}</CodexDiff>
      ) : (
        rawPage
      )}
      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={offset === 0 || query.isFetching}
          onClick={() => setPosition({ offsets: position.offsets.slice(0, -1) })}
        >
          {t('common.previous')}
        </Button>
        {page && !query.error ? (
          <span className="text-xs text-muted-foreground" aria-live="polite">
            {t('tool.outputRange', {
              range: '',
              start: (page.text.length ? page.offset + 1 : 0).toLocaleString(locale),
              end: (page.offset + page.text.length).toLocaleString(locale),
              total: page.utf16Length.toLocaleString(locale),
            })}
          </span>
        ) : null}
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={page?.nextOffset == null || query.isFetching || Boolean(query.error)}
          onClick={() => {
            if (page?.nextOffset != null)
              setPosition({ offsets: [...position.offsets, page.nextOffset], previous: page });
          }}
        >
          {t('common.next')}
        </Button>
      </div>
    </div>
  );
}

export function TranscriptReceiptMedia({
  binding,
  view,
  downloadLabel,
}: {
  binding: TranscriptToolBinding;
  view: 'image' | 'bash-log';
  downloadLabel?: string;
}) {
  const { t } = useUiTranslation('inspector');
  const { query, current } = useTranscriptReceiptMedia(binding, view);
  const [resource, setResource] = useState<{ blob: Blob; url: string }>();
  const blob = current && !query.error ? query.data : undefined;
  useEffect(() => {
    if (!blob) return;
    const url = URL.createObjectURL(blob);
    setResource({ blob, url });
    return () => URL.revokeObjectURL(url);
  }, [blob]);
  if (!current) return null;
  if (query.error)
    return <TranscriptReceiptError error={query.error} onRetry={() => void query.refetch()} />;
  const url = resource?.blob === blob ? resource?.url : undefined;
  if (!url) return <Loading>{view === 'image' ? t('tool.imageLoading') : undefined}</Loading>;
  return (
    <div className="grid min-w-0 gap-2">
      {view === 'image' ? (
        <img
          src={url}
          alt={t('tool.imageOutput')}
          decoding="async"
          className="block max-h-[65dvh] max-w-full rounded-md border border-border object-contain"
        />
      ) : null}
      {view === 'bash-log' && blob ? <TranscriptBashLog blob={blob} /> : null}
      {downloadLabel ? (
        <div>
          <Button variant="outline" size="sm" asChild>
            <a href={url} download={view === 'image' ? 'read-output' : 'bash-output.log'}>
              {downloadLabel}
            </a>
          </Button>
        </div>
      ) : null}
    </div>
  );
}

function TranscriptBashLog({ blob }: { blob: Blob }) {
  const { t, locale } = useUiTranslation('inspector');
  const [decoded, setDecoded] = useState<{ blob: Blob; text: string }>();
  const [failed, setFailed] = useState(false);
  const [offsets, setOffsets] = useState([0]);
  useEffect(() => {
    let current = true;
    void blob.text().then(
      (text) => {
        if (current) setDecoded({ blob, text });
      },
      () => {
        if (current) setFailed(true);
      },
    );
    return () => {
      current = false;
    };
  }, [blob]);
  if (failed) return <p role="alert">{t('common.requestFailed')}</p>;
  if (decoded?.blob !== blob) return <Loading />;
  const text = decoded.text;
  const offset = offsets.at(-1) ?? 0;
  let end = Math.min(offset + 16_000, text.length);
  if (end < text.length && /[\uD800-\uDBFF]/.test(text.charAt(end - 1))) end--;
  return (
    <div className="grid min-w-0 gap-2">
      <pre key={offset} aria-label={t('tool.outputContents')} className={preClass} tabIndex={0}>
        {text.slice(offset, end) || t('tool.emptyOutput')}
      </pre>
      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={offset === 0}
          onClick={() => setOffsets(offsets.slice(0, -1))}
        >
          {t('common.previous')}
        </Button>
        <span className="text-xs text-muted-foreground" aria-live="polite">
          {t('tool.outputRange', {
            range: '',
            start: (text.length ? offset + 1 : 0).toLocaleString(locale),
            end: end.toLocaleString(locale),
            total: text.length.toLocaleString(locale),
          })}
        </span>
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={end === text.length}
          onClick={() => setOffsets([...offsets, end])}
        >
          {t('common.next')}
        </Button>
      </div>
    </div>
  );
}
