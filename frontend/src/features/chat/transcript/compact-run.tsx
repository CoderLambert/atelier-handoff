/**
 * @file 将 `/compact` 上下文压缩运行渲染为独立的系统分割条与可折叠摘要卡片。
 * @implementation 避免将压缩命令展示为普通用户/助手对话气泡；运行中展示紧凑进度条，完成后展示压缩 token 变化并提供默认收起的摘要详情与执行轨迹入口。
 * @updated 2026-12-05T01:54:00+08:00
 */
import { useId, useState } from 'react';
import { ChevronRight, Loader2, Minimize2 } from 'lucide-react';
import { Button } from '@components/ui/button';
import { cn } from '@components/ui/utils';
import { useUiTranslation } from '@/i18n';
import { Markdown } from '../markdown';
import { isActive, type OrderedTurnProps } from './turns';
import { AppTooltip } from '@components/ui/tooltip';

function compactFocusFromPrompt(prompt: string): string {
  return prompt
    .trim()
    .replace(/^\/compact\b\s*/iu, '')
    .trim();
}

export function CompactRunRow({
  slice,
  actions,
}: Pick<OrderedTurnProps['turn'], 'slice'> & Pick<OrderedTurnProps, 'actions'>) {
  const { t, locale } = useUiTranslation('chat');
  const [expanded, setExpanded] = useState(false);
  const panelId = useId();
  const { run, messages, events } = slice;
  const active = isActive(run);
  const numbers = new Intl.NumberFormat(locale);

  const compactedEvent = events.findLast((event) => event.type === 'sdk.compacted');
  const preTokens =
    typeof compactedEvent?.payload.preTokens === 'number'
      ? compactedEvent.payload.preTokens
      : undefined;
  const postTokens =
    typeof compactedEvent?.payload.postTokens === 'number'
      ? compactedEvent.payload.postTokens
      : run.contextUsage?.usedTokens;

  const focus = compactFocusFromPrompt(run.prompt);
  const assistantSummary = messages
    .filter((message) => message.role === 'assistant' && message.text.trim())
    .map((message) => message.text.trim())
    .join('\n\n');

  const label = active
    ? t('compactRun.running')
    : run.status === 'completed'
      ? preTokens !== undefined && postTokens !== undefined
        ? t('compactRun.doneRange', {
            before: numbers.format(preTokens),
            after: numbers.format(postTokens),
          })
        : postTokens !== undefined
          ? t('compactRun.doneCurrent', { current: numbers.format(postTokens) })
          : t('compactRun.done')
      : run.status === 'stopped' || run.status === 'interrupted'
        ? t('compactRun.stopped')
        : t('compactRun.failed');

  const canExpand = !active && Boolean(assistantSummary);

  return (
    <section
      className="my-3 flex flex-col gap-2"
      data-run-id={run.id}
      data-run-purpose="compact"
      aria-label={label}
    >
      <div className="flex items-center gap-3">
        <div className="h-px flex-1 bg-border" aria-hidden="true" />
        <div className="flex flex-wrap items-center justify-center gap-1.5">
          {canExpand ? (
            <Button
              type="button"
              variant="ghost"
              size="xs"
              className="h-7 gap-1.5 rounded-full border border-border/80 bg-muted/40 px-3 text-xs font-normal text-muted-foreground hover:bg-muted hover:text-foreground"
              aria-expanded={expanded}
              aria-controls={panelId}
              aria-label={t('compactRun.toggleSummary')}
              onClick={() => setExpanded((open) => !open)}
            >
              <Minimize2 className="size-3.5 shrink-0" aria-hidden="true" />
              <span className="tabular-nums">{label}</span>
              {focus ? (
                <AppTooltip content={focus} side="top">
                  <span className="max-w-44 truncate opacity-80">
                    · {t('compactRun.focus', { focus })}
                  </span>
                </AppTooltip>
              ) : null}
              <ChevronRight
                className={cn('size-3.5 shrink-0 transition-transform', expanded && 'rotate-90')}
                aria-hidden="true"
              />
            </Button>
          ) : (
            <span
              role="status"
              className={cn(
                'inline-flex h-7 items-center gap-1.5 rounded-full border border-border/80 bg-muted/40 px-3 text-xs tabular-nums',
                run.status === 'failed' ? 'text-destructive' : 'text-muted-foreground',
              )}
            >
              {active ? (
                <Loader2 className="size-3.5 shrink-0 animate-spin" aria-hidden="true" />
              ) : (
                <Minimize2 className="size-3.5 shrink-0" aria-hidden="true" />
              )}
              <span>{label}</span>
              {focus ? (
                <AppTooltip content={focus} side="top">
                  <span className="max-w-44 truncate opacity-80">
                    · {t('compactRun.focus', { focus })}
                  </span>
                </AppTooltip>
              ) : null}
            </span>
          )}
          <Button
            type="button"
            variant="ghost"
            size="xs"
            className="h-7 px-2 text-xs text-muted-foreground"
            onClick={() => actions.onTrace(run.id)}
          >
            {t('compactRun.viewTrace')}
          </Button>
        </div>
        <div className="h-px flex-1 bg-border" aria-hidden="true" />
      </div>
      {expanded && assistantSummary ? (
        <div
          id={panelId}
          className="rounded-lg border border-border/70 bg-muted/30 px-4 py-3 text-sm text-muted-foreground"
        >
          <Markdown text={assistantSummary} streaming={false} onLinkClick={actions.onLinkClick} />
        </div>
      ) : null}
    </section>
  );
}
