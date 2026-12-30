/**
 * @file 渲染上下文窗口的详细分类构成、消息细分与最近请求明细。
 * @implementation 从 usage-popover.tsx 抽离为按需展开的详情子组件，保持默认速览卡极简克制。
 * @updated 2026-12-29T00:28:00-08:00
 */
import { ChevronRight } from 'lucide-react';
import type { ReactNode } from 'react';
import type { ContextUsage, contextStats } from '@shared/run/context-usage';
import type { ResolvedContextWindow } from '@shared/types';
import { useUiTranslation } from '@/i18n';
import { AppTooltip } from '@components/ui/tooltip';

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

const sourceLabels = {
  suffix: 'window.source.suffix',
  config: 'window.source.config',
  provider: 'window.source.provider',
  'models-dev': 'window.source.modelsDev',
  default: 'window.source.default',
} as const;

function categoryTone(id: string | undefined) {
  if (id === 'system_prompt') return 'system';
  if (id === 'messages') return 'messages';
  if (id === 'system_tools' || id === 'mcp_tools') return 'tools';
  return 'other';
}

function Metric({ label, children, tone }: { label: string; children: ReactNode; tone?: string }) {
  return (
    <div className="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-2 py-0.5">
      <AppTooltip content={label} side="top">
        <dt className="truncate text-muted-foreground">
          {tone && (
            <span
              data-context-tone={tone}
              className="me-1.5 inline-block size-2 rounded-full"
              aria-hidden="true"
            />
          )}
          {label}
        </dt>
      </AppTooltip>
      <dd className="text-right font-medium tabular-nums">{children}</dd>
    </div>
  );
}

function NestedDisclosure({ label, children }: { label: string; children: ReactNode }) {
  return (
    <details className="group">
      <summary className="flex cursor-pointer list-none items-center gap-1.5 rounded-md py-1 text-xs text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring [&::-webkit-details-marker]:hidden">
        <ChevronRight
          data-icon="inline-start"
          className="size-3.5 shrink-0 transition-transform group-open:rotate-90"
          aria-hidden="true"
        />
        <span className="min-w-0 break-words">{label}</span>
      </summary>
      {children}
    </details>
  );
}

export function ContextUsageBreakdown({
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
  const time = new Intl.DateTimeFormat(locale, { dateStyle: 'short', timeStyle: 'short' });
  const tokens = (value: number | null | undefined) =>
    value == null ? t('window.unavailable') : numbers.format(value);
  const usage = context.requestUsage;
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
    <div className="grid gap-2 border-t border-border pt-2.5 text-xs">
      <section className="grid gap-1">
        <h3 className="m-0 text-xs font-semibold">{t('window.composition')}</h3>
        <div className="my-0.5 h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden="true">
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
          <NestedDisclosure label={t('window.messageDetails')}>
            <div className="rounded-md bg-muted/50 px-2.5 py-1.5">
              <dl>{breakdown}</dl>
              <p className="m-0 mt-1 text-xs text-muted-foreground">
                {t('window.messageEstimate')}
              </p>
            </div>
          </NestedDisclosure>
        )}
        {deferred.length > 0 && (
          <NestedDisclosure label={t('window.deferred')}>
            <dl className="rounded-md bg-muted/50 px-2.5 py-1.5">{rows(deferred)}</dl>
          </NestedDisclosure>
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
      </dl>
      {usage && (
        <section className="border-t border-border pt-1">
          <NestedDisclosure label={t('window.requestDetails')}>
            <dl className="rounded-md bg-muted/50 px-2.5 py-1.5">
              <Metric label={t('window.uncachedInput')}>{tokens(usage.inputTokens)}</Metric>
              <Metric label={t('window.cacheRead')}>{tokens(usage.cacheReadTokens)}</Metric>
              <Metric label={t('window.cacheWrite')}>{tokens(usage.cacheCreationTokens)}</Metric>
              <Metric label={t('window.output')}>{tokens(usage.outputTokens)}</Metric>
            </dl>
          </NestedDisclosure>
        </section>
      )}
      <div className="grid gap-0.5 border-t border-border pt-2 text-xs text-muted-foreground">
        <AppTooltip content={context.model} side="top">
          <p className="m-0 truncate">
            {t(previous ? 'window.previousSample' : 'window.sample', {
              model: context.model,
              time: time.format(new Date(context.capturedAt)),
            })}
          </p>
        </AppTooltip>
        <p className="m-0">{t('window.estimated')}</p>
      </div>
    </div>
  );
}
