/**
 * @file 展示当前会话的上下文窗口、最近请求缓存与手动压缩入口。
 * @implementation 按 SDK 分类呈现估算窗口，将缓存命中率与累计用量区分，并允许在空闲会话中一键触发 `/compact`。
 * @updated 2026-12-05T00:32:00+08:00
 */
import { ChevronRight } from 'lucide-react';
import { useId, useRef, useState, type ReactNode } from 'react';
import { cacheHitRatio, contextStats, type ContextUsage } from '@shared/run/context-usage';
import type { ResolvedContextWindow } from '@shared/types';
import { Button } from '@components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@components/ui/popover';
import { useUiTranslation } from '@/i18n';
import { useCompactSession } from '@/use-query/sessions/use-compact-session';
import { commandError } from '../commands/errors';

const categoryEntries = [
  ['system_prompt', 'window.systemPrompt'],
  ['system_tools', 'window.systemTools'],
  ['mcp_tools', 'window.mcpTools'],
  ['mcp_instructions', 'window.mcpInstructions'],
  ['mcp_tools_deferred', 'window.mcpTools'],
  ['system_tools_deferred', 'window.systemTools'],
  ['custom_agents', 'window.agents'],
  ['memory_files', 'window.memory'],
  ['skills', 'window.skills'],
  ['messages', 'window.messages'],
] as const;
const categoryLabels = new Map<string, (typeof categoryEntries)[number][1]>(categoryEntries);

const messageLabels = [
  ['userMessageTokens', 'window.userMessages'],
  ['assistantMessageTokens', 'window.assistantMessages'],
  ['toolCallTokens', 'window.toolCalls'],
  ['toolResultTokens', 'window.toolResults'],
  ['attachmentTokens', 'window.attachments'],
  ['redirectedContextTokens', 'window.redirectedContext'],
  ['unattributedTokens', 'window.otherMessages'],
] as const;

function categoryTone(id: string | undefined) {
  if (id === 'system_prompt') return 'system';
  if (id === 'messages') return 'messages';
  if (id === 'system_tools' || id === 'mcp_tools') return 'tools';
  return 'other';
}

function Metric({ label, children, tone }: { label: string; children: ReactNode; tone?: string }) {
  return (
    <div className="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-2 py-0.5">
      <dt className="truncate text-muted-foreground" title={label}>
        {tone && (
          <span
            data-context-tone={tone}
            className="me-1.5 inline-block size-2 rounded-full"
            aria-hidden="true"
          />
        )}
        {label}
      </dt>
      <dd className="text-right font-medium tabular-nums">{children}</dd>
    </div>
  );
}

function UsageDisclosure({ label, children }: { label: string; children: ReactNode }) {
  return (
    <details className="group">
      <summary className="flex cursor-pointer list-none items-center gap-1.5 rounded-md py-1.5 text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring [&::-webkit-details-marker]:hidden">
        <ChevronRight
          data-icon="inline-start"
          className="size-3.5 shrink-0 group-open:rotate-90"
          aria-hidden="true"
        />
        <span className="min-w-0 break-words">{label}</span>
      </summary>
      {children}
    </details>
  );
}

const sourceLabels = {
  suffix: 'window.source.suffix',
  config: 'window.source.config',
  provider: 'window.source.provider',
  'models-dev': 'window.source.modelsDev',
  default: 'window.source.default',
} as const;

export function ContextUsagePopover({
  sample,
  sessionId,
  compactDisabled = false,
}: {
  sample: { context: ContextUsage; previous: boolean; resolvedContext?: ResolvedContextWindow };
  sessionId?: string;
  compactDisabled?: boolean;
}) {
  const { t, locale } = useUiTranslation('chat');
  const [open, setOpen] = useState(false);
  const headingId = useId();
  const heading = useRef<HTMLHeadingElement>(null);
  const stats = contextStats(sample.context);
  const level =
    stats.remainingRatio < 0.15 ? 'danger' : stats.remainingRatio < 0.3 ? 'warning' : 'normal';
  const percent = new Intl.NumberFormat(locale, {
    style: 'percent',
    maximumFractionDigits: 0,
  }).format(stats.usedRatio);
  const fillPercent = Math.min(100, stats.usedRatio * 100);
  const usedLabel = t('window.triggerUsed', { percent });
  const description = sample.previous ? `${usedLabel} · ${t('window.staleTitle')}` : usedLabel;
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="xs"
          className="context-usage-trigger"
          data-level={level}
          data-stale={sample.previous || undefined}
          aria-label={t('window.title')}
          aria-description={description}
          title={description}
        >
          <svg
            viewBox="0 0 16 16"
            className="size-3.5"
            fill="none"
            stroke="currentColor"
            strokeWidth={1.75}
            aria-hidden="true"
          >
            <circle cx={8} cy={8} r={6} opacity={0.24} />
            {fillPercent > 0 && (
              <circle
                cx={8}
                cy={8}
                r={6}
                pathLength={100}
                transform="rotate(-90 8 8)"
                strokeDasharray={`${fillPercent} 100`}
              />
            )}
          </svg>
          <span className="tabular-nums" aria-hidden="true">
            {percent}
          </span>
        </Button>
      </PopoverTrigger>
      <PopoverContent
        side="top"
        align="center"
        sideOffset={8}
        aria-labelledby={headingId}
        className="flex w-[min(23rem,calc(100vw_-_24px))] flex-col gap-2.5 text-sm leading-snug [&_dd]:m-0 [&_dl]:m-0"
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          heading.current?.focus({ preventScroll: true });
        }}
      >
        <h2
          id={headingId}
          ref={heading}
          tabIndex={-1}
          className="m-0 text-sm font-semibold outline-none"
        >
          {t('window.title')}
        </h2>
        <ContextUsageDetails
          context={sample.context}
          stats={stats}
          fillPercent={fillPercent}
          previous={sample.previous}
          resolvedContext={sample.resolvedContext}
        />
        {sessionId ? (
          <ContextCompactAction
            sessionId={sessionId}
            disabled={compactDisabled}
            onDone={() => setOpen(false)}
          />
        ) : null}
      </PopoverContent>
    </Popover>
  );
}

function ContextCompactAction({
  sessionId,
  disabled,
  onDone,
}: {
  sessionId: string;
  disabled: boolean;
  onDone: () => void;
}) {
  const { t } = useUiTranslation('chat');
  const compact = useCompactSession(sessionId);
  const [errorMessage, setErrorMessage] = useState<string>();
  return (
    <div className="grid gap-1.5 border-t border-border pt-2.5">
      <div className="flex items-center justify-between gap-2">
        <p className="m-0 text-xs text-muted-foreground">{t('window.compactHint')}</p>
        <Button
          type="button"
          size="xs"
          variant="outline"
          disabled={disabled || compact.isPending}
          onClick={async () => {
            setErrorMessage(undefined);
            try {
              await compact.mutateAsync({ idempotencyKey: crypto.randomUUID() });
              onDone();
            } catch (cause) {
              setErrorMessage(commandError(cause, t('window.compactFailed'), t));
            }
          }}
        >
          {compact.isPending ? t('window.compacting') : t('window.compact')}
        </Button>
      </div>
      {errorMessage ? (
        <p className="m-0 text-xs text-destructive" role="alert">
          {errorMessage}
        </p>
      ) : null}
    </div>
  );
}

function ContextUsageDetails({
  context,
  stats,
  fillPercent,
  previous,
  resolvedContext,
}: {
  context: ContextUsage;
  stats: ReturnType<typeof contextStats>;
  fillPercent: number;
  previous: boolean;
  resolvedContext?: ResolvedContextWindow;
}) {
  const { t, locale } = useUiTranslation('chat');
  const numbers = new Intl.NumberFormat(locale);
  const percent = new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: 1 });
  const time = new Intl.DateTimeFormat(locale, { dateStyle: 'short', timeStyle: 'short' });
  const tokens = (value: number | null | undefined) =>
    value == null ? t('window.unavailable') : numbers.format(value);
  const usage = context.requestUsage;
  const hit = cacheHitRatio(usage);
  const used = context.categories
    .filter((row) => row.kind === 'used' && row.tokens > 0)
    .toSorted((left, right) => right.tokens - left.tokens);
  const deferred = context.categories.filter((row) => row.kind === 'deferred' && row.tokens > 0);
  const rows = (categories: typeof used, showTone = false) =>
    categories.map((row, index) => {
      const label = row.id && categoryLabels.get(row.id);
      return (
        <Metric
          key={`${row.id ?? row.name}:${index}`}
          label={label ? t(label) : row.name}
          tone={showTone ? categoryTone(row.id) : undefined}
        >
          {tokens(row.tokens)}
        </Metric>
      );
    });
  const breakdown = messageLabels.flatMap(([key, label]) => {
    const value = context.messageBreakdown?.[key];
    return value
      ? [
          <Metric key={key} label={t(label)}>
            {tokens(value)}
          </Metric>,
        ]
      : [];
  });
  return (
    <>
      <p className="m-0 font-semibold tabular-nums">
        {t('window.used', {
          used: tokens(context.usedTokens),
          max: tokens(context.windowTokens),
          percent: percent.format(stats.usedRatio),
        })}
      </p>
      <section className="grid gap-1 border-t border-border pt-2.5">
        <h3 className="m-0 text-sm font-semibold">{t('window.composition')}</h3>
        <div className="my-1 h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden="true">
          {fillPercent > 0 && (
            <div
              className="flex h-full overflow-hidden rounded-full bg-muted-foreground"
              style={{ width: `${fillPercent}%` }}
            >
              {used.map((row, index) => (
                <span
                  key={`${row.id ?? row.name}:${index}`}
                  data-context-tone={categoryTone(row.id)}
                  style={{ flex: `${row.tokens} 1 0px` }}
                />
              ))}
            </div>
          )}
        </div>
        {used.length ? (
          <dl>{rows(used, true)}</dl>
        ) : (
          <p className="m-0 text-muted-foreground">{t('window.unavailable')}</p>
        )}
        {breakdown.length > 0 && (
          <UsageDisclosure label={t('window.messageDetails')}>
            <div className="rounded-md bg-muted/50 px-3 py-1.5">
              <dl>{breakdown}</dl>
              <p className="m-0 mt-1 text-xs text-muted-foreground">
                {t('window.messageEstimate')}
              </p>
            </div>
          </UsageDisclosure>
        )}
        {deferred.length > 0 && (
          <UsageDisclosure label={t('window.deferred')}>
            <dl className="rounded-md bg-muted/50 px-3 py-1.5">{rows(deferred)}</dl>
          </UsageDisclosure>
        )}
      </section>
      <dl className="grid border-t border-border pt-2">
        <Metric label={t('window.availableLabel')}>
          {t('window.tokenAmount', { tokens: tokens(stats.remainingTokens) })}
        </Metric>
        {stats.reservedTokens > 0 && (
          <Metric label={t('window.reserve')}>{tokens(stats.reservedTokens)}</Metric>
        )}
        {resolvedContext && (
          <Metric label={t('window.windowSource')}>
            {t(sourceLabels[resolvedContext.source])}
          </Metric>
        )}
        {hit !== null && (
          <>
            <Metric label={t('window.cacheHit')}>{percent.format(hit)}</Metric>
            <p className="m-0 -mt-0.5 text-right text-xs text-muted-foreground">
              {t('window.latestRequest')}
            </p>
          </>
        )}
      </dl>
      {usage && (
        <section className="border-t border-border">
          <UsageDisclosure label={t('window.requestDetails')}>
            <dl className="rounded-md bg-muted/50 px-3 py-1.5">
              <Metric label={t('window.uncachedInput')}>{tokens(usage.inputTokens)}</Metric>
              <Metric label={t('window.cacheRead')}>{tokens(usage.cacheReadTokens)}</Metric>
              <Metric label={t('window.cacheWrite')}>{tokens(usage.cacheCreationTokens)}</Metric>
              <Metric label={t('window.output')}>{tokens(usage.outputTokens)}</Metric>
            </dl>
          </UsageDisclosure>
        </section>
      )}
      <div className="grid gap-1 border-t border-border pt-2.5 text-xs text-muted-foreground">
        <p className="m-0 truncate" title={context.model}>
          {t(previous ? 'window.previousSample' : 'window.sample', {
            model: context.model,
            time: time.format(new Date(context.capturedAt)),
          })}
        </p>
        <p className="m-0">{t('window.estimated')}</p>
      </div>
    </>
  );
}
