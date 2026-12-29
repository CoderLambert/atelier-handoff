/**
 * @file 渲染模型选择器的右侧列表面板与底部悬浮详情条。
 * @implementation 承接三列表头、发现/错误提示横幅、默认与手动模型选项、骨架屏、空搜索引导、最近/全部模型列表与渐进披露详情条。
 * @updated 2026-12-29T02:56:00-08:00
 */
import { Check } from 'lucide-react';
import { Button } from '@components/ui/button';
import { cn } from '@components/ui/utils';
import { translateError, useUiTranslation } from '@/i18n';
import type { CatalogModelEntry, ModelRowMetrics } from './model';
import { ModelRow, type ModelRowLabels } from './model-row';

const SKELETON_ROWS = [0, 1, 2, 3, 4] as const;

export interface ModelListPaneProps {
  id: string;
  activeProvider: string;
  trimmedQuery: string;
  model?: string;
  workspaceDefault: string;
  modelUnavailable: boolean;
  models: readonly CatalogModelEntry[];
  orderedModels: readonly CatalogModelEntry[];
  recentModels: readonly CatalogModelEntry[];
  otherModels: readonly CatalogModelEntry[];
  safeHighlight: number;
  usageCounts: Record<string, number>;
  rowLabels: ModelRowLabels;
  discoveryMessages: readonly (string | undefined)[];
  isFetching: boolean;
  isError: boolean;
  error: unknown;
  magpieDisabled: (targetId: string) => boolean;
  onRefresh: () => void;
  onSelect: (target?: string) => void;
  onHighlight: (index: number) => void;
  onOpenManualWith: (query: string) => void;
}

export function ModelListPane({
  id,
  activeProvider,
  trimmedQuery,
  model,
  workspaceDefault,
  modelUnavailable,
  models,
  orderedModels,
  recentModels,
  otherModels,
  safeHighlight,
  usageCounts,
  rowLabels,
  discoveryMessages,
  isFetching,
  isError,
  error,
  magpieDisabled,
  onRefresh,
  onSelect,
  onHighlight,
  onOpenManualWith,
}: ModelListPaneProps) {
  const { t } = useUiTranslation('chat');

  return (
    <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
      <div className="grid grid-cols-[minmax(0,1fr)_6.5rem_3.25rem] items-center gap-2 border-b border-border-subtle px-3.5 py-1.5 text-2xs whitespace-nowrap text-muted-foreground">
        <span>{t('model.colModel')}</span>
        <span className="text-right">{t('model.colPricing')}</span>
        <span className="text-right">{t('model.colContext')}</span>
      </div>

      {discoveryMessages.length > 0 || isError ? (
        <div className="flex flex-col gap-1 border-b border-border-subtle px-2 py-1.5">
          {discoveryMessages
            .filter((m): m is string => Boolean(m))
            .map((message) => (
              <p
                key={message}
                className="rounded-md border border-warning-border bg-warning-soft px-2.5 py-1.5 text-xs text-warning"
                role="status"
              >
                {message}
              </p>
            ))}
          {isError ? (
            <div
              className="flex items-center justify-between gap-2 rounded-md border border-destructive-border bg-destructive-soft px-2.5 py-1.5 text-xs text-destructive"
              role="alert"
            >
              <span className="min-w-0 wrap-anywhere">
                {t('model.loadFailed', {
                  message: translateError(error, t('model.retry')),
                })}
              </span>
              <Button
                type="button"
                size="xs"
                variant="outline"
                onClick={onRefresh}
                className="shrink-0 border-destructive-border text-destructive hover:bg-destructive/10"
              >
                {t('model.retryAction')}
              </Button>
            </div>
          ) : null}
        </div>
      ) : null}

      <div
        id={`${id}-listbox`}
        key={activeProvider}
        role="listbox"
        aria-label={t('model.availableTitle')}
        className="flex flex-1 flex-col gap-0.5 overflow-y-auto p-1.5"
      >
        {activeProvider === 'all' && !trimmedQuery ? (
          <button
            type="button"
            role="option"
            aria-selected={model === undefined}
            disabled={magpieDisabled(workspaceDefault)}
            onClick={() => onSelect(undefined)}
            className={cn(
              'relative flex w-full items-center justify-between gap-2 rounded-md px-2.5 py-2 text-left transition-colors',
              model === undefined
                ? 'bg-selected text-selected-foreground'
                : 'text-foreground hover:bg-accent/70',
              magpieDisabled(workspaceDefault) && 'cursor-not-allowed opacity-50',
            )}
          >
            <div className="min-w-0">
              <div className="truncate text-xs font-medium">
                {magpieDisabled(workspaceDefault)
                  ? t('model.defaultDisabled')
                  : t('model.useDefault')}
              </div>
              <div className="truncate font-mono text-2xs text-muted-foreground">
                {workspaceDefault}
              </div>
            </div>
            {model === undefined ? (
              <Check className="size-3.5 shrink-0 text-primary" aria-hidden="true" />
            ) : null}
          </button>
        ) : null}

        {model !== undefined && !models.some((entry) => entry.id === model) ? (
          <button
            type="button"
            role="option"
            aria-selected={true}
            disabled={modelUnavailable}
            onClick={() => onSelect(model)}
            className="flex w-full items-center justify-between gap-2 rounded-md bg-selected px-2.5 py-2 text-left text-selected-foreground"
          >
            <div className="min-w-0">
              <div className="truncate text-xs font-medium">
                {modelUnavailable ? t('model.disabledEntry', { model }) : model}
              </div>
              <div className="truncate font-mono text-2xs text-muted-foreground">
                {t('model.manualBadge')}
              </div>
            </div>
            <Check className="size-3.5 shrink-0 text-primary" aria-hidden="true" />
          </button>
        ) : null}

        {isFetching && !models.length ? (
          <div className="flex flex-col gap-1 py-1" role="status" aria-label={t('model.loading')}>
            {SKELETON_ROWS.map((row) => (
              <div
                key={row}
                className="grid grid-cols-[minmax(0,1fr)_4.5rem_2.5rem] items-center gap-3 px-2.5 py-2"
              >
                <div className="flex flex-col gap-1.5">
                  <div className="h-3 w-3/5 animate-pulse rounded-sm bg-muted" />
                  <div className="h-2.5 w-2/5 animate-pulse rounded-sm bg-muted" />
                </div>
                <div className="h-3 w-full animate-pulse rounded-sm bg-muted" />
                <div className="h-3 w-full animate-pulse rounded-sm bg-muted" />
              </div>
            ))}
          </div>
        ) : null}

        {!isFetching && orderedModels.length === 0 ? (
          <div
            className="flex flex-1 flex-col items-center justify-center gap-2 px-4 py-8 text-center text-xs text-muted-foreground"
            role="status"
          >
            <p>{trimmedQuery ? t('model.noSearchMatch') : t('model.empty')}</p>
            {trimmedQuery ? (
              <Button
                type="button"
                size="xs"
                variant="outline"
                className="font-mono"
                onClick={() => onOpenManualWith(trimmedQuery)}
              >
                {t('model.useManualQuery', { query: trimmedQuery })}
              </Button>
            ) : null}
          </div>
        ) : null}

        {recentModels.length > 0 ? (
          <>
            <div
              role="presentation"
              className="px-2 pt-1.5 pb-0.5 text-2xs font-medium text-muted-foreground"
            >
              {t('model.sectionRecent')}
            </div>
            {recentModels.map((entry, idx) => (
              <ModelRow
                key={`${entry.source ?? 'shunt'}:${entry.providerId ?? ''}:${entry.id}`}
                optionId={`${id}-opt-${idx}`}
                entry={entry}
                isSelected={model === entry.id}
                isHighlighted={safeHighlight === idx}
                disabled={magpieDisabled(entry.id)}
                showProviderPrefix={activeProvider === 'all'}
                usageCount={usageCounts[entry.id] ?? 0}
                labels={rowLabels}
                tooltipBelow={idx === 0}
                onSelect={() => onSelect(entry.id)}
                onHighlight={() => onHighlight(idx)}
              />
            ))}
            <div
              role="presentation"
              className="px-2 pt-2 pb-0.5 text-2xs font-medium text-muted-foreground"
            >
              {t('model.sectionAll')}
            </div>
            {otherModels.map((entry, idx) => {
              const flatIndex = recentModels.length + idx;
              return (
                <ModelRow
                  key={`${entry.source ?? 'shunt'}:${entry.providerId ?? ''}:${entry.id}`}
                  optionId={`${id}-opt-${flatIndex}`}
                  entry={entry}
                  isSelected={model === entry.id}
                  isHighlighted={safeHighlight === flatIndex}
                  disabled={magpieDisabled(entry.id)}
                  showProviderPrefix={activeProvider === 'all'}
                  usageCount={usageCounts[entry.id] ?? 0}
                  labels={rowLabels}
                  onSelect={() => onSelect(entry.id)}
                  onHighlight={() => onHighlight(flatIndex)}
                />
              );
            })}
          </>
        ) : (
          orderedModels.map((entry, idx) => (
            <ModelRow
              key={`${entry.source ?? 'shunt'}:${entry.providerId ?? ''}:${entry.id}`}
              optionId={`${id}-opt-${idx}`}
              entry={entry}
              isSelected={model === entry.id}
              isHighlighted={safeHighlight === idx}
              disabled={magpieDisabled(entry.id)}
              showProviderPrefix={activeProvider === 'all'}
              usageCount={usageCounts[entry.id] ?? 0}
              labels={rowLabels}
              tooltipBelow={idx === 0}
              onSelect={() => onSelect(entry.id)}
              onHighlight={() => onHighlight(idx)}
            />
          ))
        )}
      </div>
    </div>
  );
}

export function ModelHoverStrip({
  inspectedMetrics,
  inspectedCapabilitiesText,
}: {
  inspectedMetrics?: ModelRowMetrics | null;
  inspectedCapabilitiesText: string;
}) {
  const { t } = useUiTranslation('chat');

  return (
    <div className="flex min-h-8 items-center justify-between gap-3 border-t border-border-subtle bg-muted/45 px-3.5 py-1.5 text-2xs text-muted-foreground">
      <div className="flex min-w-0 items-center gap-1.5 truncate">
        {inspectedMetrics?.cacheReadLabel ? (
          <span className="shrink-0 font-medium text-foreground tabular-nums">
            {t('model.cacheReadRate', {
              rate: inspectedMetrics.cacheReadLabel,
            })}
          </span>
        ) : inspectedMetrics && !inspectedMetrics.pricingLabel ? (
          <span className="shrink-0">{t('model.unpricedHint')}</span>
        ) : null}
        {inspectedCapabilitiesText ? (
          <span className="truncate">
            {inspectedMetrics?.cacheReadLabel || !inspectedMetrics?.pricingLabel ? '· ' : ''}
            {inspectedCapabilitiesText}
          </span>
        ) : null}
      </div>
      <div className="flex shrink-0 items-center gap-2 whitespace-nowrap opacity-80">
        <span>↑↓ {t('model.kbdNavigate')}</span>
        <span>↵ {t('model.kbdSelect')}</span>
      </div>
    </div>
  );
}

export function ModelProviderRail({
  activeProvider,
  totalCount,
  providerGroups,
  onSelectProvider,
}: {
  activeProvider: string;
  totalCount: number;
  providerGroups: readonly {
    readonly id: string;
    readonly label: string;
    readonly count: number;
  }[];
  onSelectProvider: (providerId: string) => void;
}) {
  const { t } = useUiTranslation('chat');

  return (
    <aside
      aria-label={t('model.providersHeading')}
      className="flex w-36 shrink-0 flex-col gap-0.5 overflow-y-auto border-r border-border-subtle bg-sidebar/40 p-2"
    >
      <span className="px-2 py-1 text-2xs font-medium text-muted-foreground">
        {t('model.providersHeading')}
      </span>
      <button
        type="button"
        aria-pressed={activeProvider === 'all'}
        onClick={() => onSelectProvider('all')}
        className={cn(
          'flex w-full items-center justify-between gap-2 rounded-sm px-2 py-1.5 text-left text-xs transition-colors',
          activeProvider === 'all'
            ? 'bg-selected font-semibold text-selected-foreground'
            : 'text-muted-foreground hover:bg-accent hover:text-foreground',
        )}
      >
        <span className="truncate">{t('model.allProviders')}</span>
        <span className="shrink-0 text-2xs opacity-75 tabular-nums">{totalCount}</span>
      </button>
      {providerGroups.map((group) => (
        <button
          key={group.id}
          type="button"
          aria-pressed={activeProvider === group.id}
          onClick={() => onSelectProvider(group.id)}
          className={cn(
            'flex w-full items-center justify-between gap-2 rounded-sm px-2 py-1.5 text-left text-xs transition-colors',
            activeProvider === group.id
              ? 'bg-selected font-semibold text-selected-foreground'
              : 'text-muted-foreground hover:bg-accent hover:text-foreground',
          )}
        >
          <span className="truncate">{group.label}</span>
          <span className="shrink-0 text-2xs opacity-75 tabular-nums">{group.count}</span>
        </button>
      ))}
    </aside>
  );
}
