/**
 * @file 展示输入框右下角对话额度条、Hover 2×2 速览卡、按需展开明细与一键压缩入口。
 * @implementation 平时单行呈现上下文占比/参考费用/缓存命中率，悬停 150ms 即出极简速览卡，点击锁定并支持展开分类明细或执行 `/compact`。
 * @updated 2026-12-29T00:58:00-08:00
 */
import { ChevronRight } from 'lucide-react';
import { Fragment, useCallback, useEffect, useId, useRef, useState, type MouseEvent } from 'react';
import { cacheHitRatio, contextStats, type ContextUsage } from '@shared/run/context-usage';
import type { ResolvedContextWindow } from '@shared/types';
import { Button } from '@components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@components/ui/popover';
import { useUiTranslation } from '@/i18n';
import { useCompactSession } from '@/use-query/sessions/use-compact-session';
import { commandError } from '../commands/errors';
import {
  formatCompactTokens,
  formatEstimateUsd,
  formatQuotaPercent,
  type SessionUsageSummary,
} from './session-quota';
import { ContextUsageBreakdown } from './usage-breakdown';
import { AppTooltip } from '@components/ui/tooltip';

const HOVER_OPEN_DELAY_MS = 150;
const HOVER_CLOSE_DELAY_MS = 180;

export interface ContextUsageSample {
  context: ContextUsage;
  previous: boolean;
  resolvedContext?: ResolvedContextWindow;
}

export function ContextUsagePopover({
  sample,
  sessionUsage,
  sessionId,
  compactDisabled = false,
}: {
  sample?: ContextUsageSample;
  sessionUsage?: SessionUsageSummary;
  sessionId?: string;
  compactDisabled?: boolean;
}) {
  const { t } = useUiTranslation('chat');
  const [open, setOpen] = useState(false);
  const [pinned, setPinned] = useState(false);
  const [showBreakdown, setShowBreakdown] = useState(false);
  const headingId = useId();
  const openTimerRef = useRef<number | null>(null);
  const closeTimerRef = useRef<number | null>(null);

  const clearTimers = useCallback(() => {
    if (openTimerRef.current !== null) {
      window.clearTimeout(openTimerRef.current);
      openTimerRef.current = null;
    }
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  }, []);

  useEffect(() => clearTimers, [clearTimers]);

  if (!sample && !sessionUsage) return null;

  const stats = sample ? contextStats(sample.context) : null;
  const level = !stats
    ? 'normal'
    : stats.remainingRatio < 0.15
      ? 'danger'
      : stats.remainingRatio < 0.3
        ? 'warning'
        : 'normal';
  const fillPercent = stats ? Math.min(100, stats.usedRatio * 100) : 0;
  const percentText = stats ? formatQuotaPercent(stats.usedRatio) : null;
  const compactUsed = sample ? formatCompactTokens(sample.context.usedTokens) : null;
  const compactMax = sample ? formatCompactTokens(sample.context.windowTokens) : null;
  const hit = sample ? cacheHitRatio(sample.context.requestUsage) : null;
  const cachePercentText = hit !== null ? formatQuotaPercent(hit) : null;
  const isConfigCost = sessionUsage?.pricingSource === 'config';
  const isModelsDevCost = sessionUsage?.pricingSource === 'models-dev';
  const isCalibratedMixedCost = sessionUsage?.pricingSource === 'calibrated-mixed';
  const isCalibratedCost = isConfigCost || isModelsDevCost || isCalibratedMixedCost;
  const costText =
    sessionUsage?.estimateUsd != null
      ? formatEstimateUsd(sessionUsage.estimateUsd, { calibrated: isCalibratedCost })
      : null;

  const segments: { id: 'tokens' | 'cost' | 'cache'; text: string }[] = [];
  if (compactUsed && percentText) {
    segments.push({ id: 'tokens', text: `${compactUsed} (${percentText})` });
  } else if (sessionUsage?.totalTokens != null) {
    segments.push({ id: 'tokens', text: formatCompactTokens(sessionUsage.totalTokens) });
  }
  if (costText) {
    segments.push({ id: 'cost', text: costText });
  }
  if (cachePercentText) {
    segments.push({ id: 'cache', text: t('window.cacheShort', { percent: cachePercentText }) });
  }
  if (segments.length === 0) return null;

  const summaryText = segments.map((segment) => segment.text).join(' · ');
  const description = sample?.previous ? `${summaryText} · ${t('window.staleTitle')}` : summaryText;

  const handleHoverEnter = () => {
    clearTimers();
    if (open) return;
    openTimerRef.current = window.setTimeout(() => {
      openTimerRef.current = null;
      setOpen(true);
    }, HOVER_OPEN_DELAY_MS);
  };

  const handleHoverLeave = () => {
    clearTimers();
    if (pinned) return;
    closeTimerRef.current = window.setTimeout(() => {
      closeTimerRef.current = null;
      setOpen(false);
      setShowBreakdown(false);
    }, HOVER_CLOSE_DELAY_MS);
  };

  const handleOpenChange = (nextOpen: boolean) => {
    clearTimers();
    setOpen(nextOpen);
    if (!nextOpen) {
      setPinned(false);
      setShowBreakdown(false);
    }
  };

  const handleTriggerClick = (event: MouseEvent<HTMLButtonElement>) => {
    event.preventDefault();
    clearTimers();
    if (open && pinned) {
      handleOpenChange(false);
      return;
    }
    setOpen(true);
    setPinned(true);
  };

  const inputSummary =
    sessionUsage?.inputTokens != null ? formatCompactTokens(sessionUsage.inputTokens) : null;
  const outputSummary =
    sessionUsage?.outputTokens != null ? formatCompactTokens(sessionUsage.outputTokens) : null;
  const reasoningSub =
    sessionUsage?.reasoningTokens != null && sessionUsage.reasoningTokens > 0
      ? t('window.sessionReasoningSub', {
          tokens: formatCompactTokens(sessionUsage.reasoningTokens),
        })
      : undefined;

  return (
    <Popover open={open} onOpenChange={handleOpenChange}>
      <AppTooltip content={description} side="top">
        <PopoverTrigger asChild>
          <Button
            type="button"
            variant="ghost"
            size="xs"
            className="context-usage-trigger"
            data-level={level}
            data-stale={sample?.previous || undefined}
            aria-label={t('window.title')}
            aria-description={description}

            onMouseEnter={handleHoverEnter}
            onMouseLeave={handleHoverLeave}
            onClick={handleTriggerClick}
          >
            {sample ? (
              <svg
                viewBox="0 0 16 16"
                className="size-3 shrink-0"
                fill="none"
                stroke="currentColor"
                strokeWidth={1.8}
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
            ) : null}
            <span className="context-quota-readout tabular-nums" aria-hidden="true">
              {segments.map((segment, index) => (
                <Fragment key={segment.id}>
                  {index > 0 ? <span className="context-quota-sep">·</span> : null}
                  <span>{segment.text}</span>
                </Fragment>
              ))}
            </span>
          </Button>
        </PopoverTrigger>
      </AppTooltip>
      <PopoverContent
        side="top"
        align="end"
        sideOffset={8}
        aria-labelledby={headingId}
        className="flex w-[min(19.5rem,calc(100vw_-_24px))] flex-col gap-2.5 p-3.5 text-sm leading-snug [&_dd]:m-0 [&_dl]:m-0"
        onMouseEnter={handleHoverEnter}
        onMouseLeave={handleHoverLeave}
        onOpenAutoFocus={(event) => {
          if (!pinned) event.preventDefault();
        }}
      >
        <div className="grid gap-1.5">
          <div className="flex items-baseline justify-between gap-2">
            <h2 id={headingId} className="m-0 text-xs font-semibold text-foreground">
              {sample ? t('window.quotaTitle') : t('window.sessionUsageTitle')}
            </h2>
            {compactUsed && compactMax && percentText ? (
              <span className="text-xs font-semibold tabular-nums text-foreground">
                {compactUsed}{' '}
                <span className="font-normal text-muted-foreground">
                  / {compactMax} ({percentText})
                </span>
              </span>
            ) : null}
          </div>
          {sample ? (
            <div className="h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden="true">
              {fillPercent > 0 ? (
                <div
                  className="context-quota-bar-fill h-full rounded-full"
                  data-level={level}
                  style={{ width: `${fillPercent}%` }}
                />
              ) : null}
            </div>
          ) : null}
        </div>

        <dl className="grid grid-cols-2 gap-2">
          <QuotaKpi label={t('window.sessionCost')} value={costText ?? t('window.unavailable')} />
          <QuotaKpi
            label={t('window.cacheHit')}
            value={cachePercentText ?? t('window.unavailable')}
          />
          <QuotaKpi
            label={t('window.sessionInput')}
            value={inputSummary ?? t('window.unavailable')}
          />
          <QuotaKpi
            label={t('window.sessionOutput')}
            value={outputSummary ?? t('window.unavailable')}
            sub={reasoningSub}
          />
        </dl>

        {sessionUsage?.hasUnknownPricing ? (
          <p className="m-0 text-xs text-muted-foreground">{t('window.sessionCostNote')}</p>
        ) : isConfigCost && costText ? (
          <p className="m-0 text-xs text-muted-foreground">{t('window.sessionCostConfigNote')}</p>
        ) : isCalibratedMixedCost && costText ? (
          <p className="m-0 text-xs text-muted-foreground">
            {t('window.sessionCostCalibratedMixedNote')}
          </p>
        ) : isModelsDevCost && costText ? (
          <p className="m-0 text-xs text-muted-foreground">
            {t('window.sessionCostModelsDevNote')}
          </p>
        ) : null}

        {sample ? (
          <div className="flex items-center justify-between gap-2 border-t border-border pt-2">
            <button
              type="button"
              className="inline-flex items-center gap-1 rounded-md px-1 py-0.5 text-xs text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
              aria-expanded={showBreakdown}
              onClick={() => {
                setPinned(true);
                setShowBreakdown((prev) => !prev);
              }}
            >
              <span>{t('window.breakdownToggle')}</span>
              <ChevronRight
                className={`size-3.5 shrink-0 transition-transform ${showBreakdown ? 'rotate-90' : ''}`}
                aria-hidden="true"
              />
            </button>
            {sessionId ? (
              <ContextCompactButton
                sessionId={sessionId}
                disabled={compactDisabled}
                onDone={() => handleOpenChange(false)}
              />
            ) : null}
          </div>
        ) : null}

        {sample && stats && showBreakdown ? (
          <ContextUsageBreakdown
            context={sample.context}
            stats={stats}
            fillPercent={fillPercent}
            previous={sample.previous}
            resolvedContext={sample.resolvedContext}
          />
        ) : null}
      </PopoverContent>
    </Popover>
  );
}

function QuotaKpi({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="rounded-md bg-muted/60 px-2.5 py-1.5">
      <dt className="truncate text-xs text-muted-foreground">{label}</dt>
      <dd className="mt-0.5 text-sm font-semibold tabular-nums text-foreground">{value}</dd>
      {sub ? <p className="m-0 mt-0.5 truncate text-xs text-muted-foreground">{sub}</p> : null}
    </div>
  );
}

function ContextCompactButton({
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
    <div className="grid justify-items-end gap-1">
      <Button
        type="button"
        size="xs"
        variant="outline"
        disabled={disabled || compact.isPending}
        onClick={() => {
          void (async () => {
            setErrorMessage(undefined);
            try {
              await compact.mutateAsync({ idempotencyKey: crypto.randomUUID() });
              onDone();
            } catch (cause) {
              setErrorMessage(commandError(cause, t('window.compactFailed'), t));
            }
          })();
        }}
      >
        {compact.isPending ? t('window.compacting') : t('window.compact')}
      </Button>
      {errorMessage ? (
        <p className="m-0 text-xs text-destructive" role="alert">
          {errorMessage}
        </p>
      ) : null}
    </div>
  );
}
