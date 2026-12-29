/**
 * @file 为会话选择网关模型、思考开关与推理深度。
 * @implementation 采用命令面板式合并搜索头部、服务商侧栏、三列对齐模型列表（模型/价格/上下文）、底部渐进披露详情条与单点分段推理深度控件，完整支持骨架屏、错误重试、空搜索手动引导与键盘导航。
 * @updated 2026-12-29T01:46:00-08:00
 */
import { useUiTranslation, translateError } from '@/i18n';
import { type KeyboardEvent, useId, useMemo, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  Cpu,
  RefreshCw,
  Search,
  SlidersHorizontal,
  X,
  Zap,
} from 'lucide-react';
import {
  defaultModelCapabilities,
  magpieModelPrefix,
  reasoningEfforts,
  type ReasoningEffort,
} from '@shared/types';
import { Button } from '@components/ui/button';
import { Input } from '@components/ui/input';
import { cn } from '@components/ui/utils';
import { Popover, PopoverContent, PopoverTrigger } from '@components/ui/popover';
import { useGatewayModels } from '@/use-query/settings/use-gateway-models';
import {
  buildProviderGroups,
  deriveModelRowMetrics,
  filterAndSortModels,
  readModelUsageCounts,
  recordModelUsage,
  resolveProviderLabel,
  splitRecentAndOtherModels,
} from './model';
import { ModelRow } from './model-row';
import { EffortControl, type EffortOptionItem } from './effort-control';
import { ManualModelDialog } from './manual-model-dialog';

const defaultValue = 'workspace-default';
const SKELETON_ROWS = [0, 1, 2, 3, 4] as const;

const effortLabels = {
  off: 'model.effortOff',
  low: 'model.effortLow',
  medium: 'model.effortMedium',
  high: 'model.effortHigh',
  xhigh: 'model.effortVeryHigh',
  max: 'model.effortMax',
} as const satisfies Record<ReasoningEffort, string>;

const effortHints = {
  off: 'model.effortOffHint',
  low: 'model.effortLowHint',
  medium: 'model.effortMediumHint',
  high: 'model.effortHighHint',
  xhigh: 'model.effortVeryHighHint',
  max: 'model.effortMaxHint',
} as const satisfies Record<ReasoningEffort, string>;

export function ModelPicker({
  model,
  effort,
  defaultModel,
  disabled,
  compact = false,
  onModelChange,
  onEffortChange,
}: {
  model?: string;
  effort?: ReasoningEffort;
  defaultModel: string;
  disabled: boolean;
  compact?: boolean;
  onModelChange: (model?: string) => void;
  onEffortChange: (effort?: ReasoningEffort) => void;
}) {
  const { t } = useUiTranslation('chat');
  const id = useId();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [effortOpen, setEffortOpen] = useState(false);
  const [manualOpen, setManualOpen] = useState(false);
  const [manualInput, setManualInput] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedProvider, setSelectedProvider] = useState<string>('all');
  const [highlightedIndex, setHighlightedIndex] = useState(0);
  const [usageCounts, setUsageCounts] = useState<Record<string, number>>(() =>
    readModelUsageCounts(),
  );

  const catalog = useGatewayModels((open || effortOpen) && !disabled);
  const workspaceDefault = catalog.data?.defaultModel ?? defaultModel;
  const models = useMemo(() => catalog.data?.models ?? [], [catalog.data?.models]);
  const currentModel = model ?? workspaceDefault;
  const magpieDisabled = (targetId: string) =>
    !catalog.magpieEnabled && targetId.startsWith(magpieModelPrefix);
  const modelUnavailable = magpieDisabled(currentModel);
  const currentRoute = models.find((entry) => entry.id === currentModel);
  const currentCaps = currentRoute?.capabilities ?? defaultModelCapabilities(currentModel);
  const modelName = currentRoute?.displayName || currentModel || t('model.label');
  const currentProviderLabel = currentRoute ? resolveProviderLabel(currentRoute) : undefined;
  const fixedEffort = currentRoute?.effort;
  const selectedEffort =
    fixedEffort === undefined ? effort : reasoningEfforts.find((level) => level === fixedEffort);

  const baseEfforts = reasoningEfforts.filter(
    (level) => !currentRoute?.supportedEfforts || currentRoute.supportedEfforts.includes(level),
  );
  const supportedEfforts =
    currentCaps.thinkingControl === 'always-on'
      ? baseEfforts.filter((level) => level !== 'off')
      : currentCaps.thinkingControl === 'unsupported'
        ? []
        : baseEfforts;

  const effortDisabled = disabled || fixedEffort !== undefined || supportedEfforts.length === 0;
  const unsupportedEffort =
    effort !== undefined && supportedEfforts.length > 0 && !supportedEfforts.includes(effort);
  const effortLabel = selectedEffort
    ? t(effortLabels[selectedEffort])
    : fixedEffort !== undefined
      ? t('model.fixed')
      : t('model.default');
  const effortTitle =
    fixedEffort !== undefined
      ? t('model.fixedEffortHelp', {
          effort: selectedEffort ? t(effortLabels[selectedEffort]) : fixedEffort,
        })
      : unsupportedEffort
        ? t('model.unsupportedEffort')
        : !supportedEfforts.length
          ? t('model.noEffort')
          : t('model.effortHelp');
  const showEffortSuffix =
    compact && (fixedEffort !== undefined || (effort !== undefined && effort !== 'off'));

  const effortOptions: EffortOptionItem[] = [
    { value: defaultValue, label: t('model.default') },
    ...supportedEfforts.map((level) => ({
      value: level,
      label: t(effortLabels[level]),
      hint: t(effortHints[level]),
    })),
  ];

  const discovery = catalog.data?.discovery;
  const discoveryMessages = [
    discovery?.routes.status === 'partial'
      ? t('model.routesPartial')
      : discovery?.routes.status === 'unavailable'
        ? t('model.routesUnavailable')
        : undefined,
    discovery?.codex.status === 'stale'
      ? t('model.supplementStale')
      : discovery?.codex.status === 'partial'
        ? t('model.supplementPartial')
        : discovery?.codex.status === 'unavailable'
          ? t('model.supplementUnavailable')
          : undefined,
    discovery?.magpie?.status === 'partial' ? t('model.magpiePartial') : undefined,
  ].filter(Boolean);

  const providerGroups = useMemo(() => buildProviderGroups(models), [models]);
  const activeProvider =
    selectedProvider === 'all' || providerGroups.some((group) => group.id === selectedProvider)
      ? selectedProvider
      : 'all';
  const filteredModels = useMemo(
    () =>
      filterAndSortModels(models, {
        providerKey: activeProvider,
        query: searchQuery,
        usageCounts,
      }),
    [models, activeProvider, searchQuery, usageCounts],
  );
  const { recent: recentModels, rest: otherModels } = useMemo(
    () => splitRecentAndOtherModels(filteredModels, usageCounts, searchQuery),
    [filteredModels, usageCounts, searchQuery],
  );
  const orderedModels = useMemo(
    () => (recentModels.length > 0 ? [...recentModels, ...otherModels] : filteredModels),
    [recentModels, otherModels, filteredModels],
  );

  const safeHighlight =
    orderedModels.length > 0 ? Math.min(highlightedIndex, orderedModels.length - 1) : 0;
  const trimmedQuery = searchQuery.trim();
  const inspectedEntry = trimmedQuery
    ? orderedModels[safeHighlight]
    : (orderedModels[safeHighlight] ?? currentRoute);
  const inspectedMetrics = inspectedEntry ? deriveModelRowMetrics(inspectedEntry) : undefined;

  const manualId = manualInput.trim();
  const magpieNotice = t('model.magpieDisabledHelp');
  const manualError = magpieDisabled(manualId)
    ? magpieNotice
    : manualId && (manualId.length > 200 || !/^\S+$/u.test(manualId))
      ? t('model.invalidId')
      : '';
  const manualValid = Boolean(manualId && !manualError);

  function select(value?: string) {
    if (disabled) return;
    if (value) {
      setUsageCounts(recordModelUsage(value));
    }
    onModelChange(value);
    setManualOpen(false);
    setOpen(false);
  }

  function openManualWith(prefill: string) {
    setManualInput(prefill);
    setManualOpen(true);
    setOpen(false);
  }

  function moveHighlight(nextIndex: number) {
    setHighlightedIndex(nextIndex);
    const optEl = document.getElementById(`${id}-opt-${nextIndex}`);
    optEl?.scrollIntoView({ block: 'nearest' });
  }

  function handlePopoverKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.nativeEvent.isComposing || orderedModels.length === 0) return;
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      moveHighlight((safeHighlight + 1) % orderedModels.length);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      moveHighlight((safeHighlight - 1 + orderedModels.length) % orderedModels.length);
    } else if (event.key === 'Enter' && document.activeElement === searchInputRef.current) {
      event.preventDefault();
      const target = orderedModels[safeHighlight];
      if (target && !magpieDisabled(target.id)) {
        select(target.id);
      }
    }
  }

  const rowLabels = useMemo(
    () => ({
      reasoning: t('model.capTooltipReasoning'),
      vision: t('model.capTooltipVision'),
      pdf: t('model.capTooltipPdf'),
      media: t('model.capTooltipMedia'),
      unpriced: t('model.unpricedHint'),
      pricingTooltip: (rate: string, cacheRead?: string) =>
        cacheRead
          ? t('model.pricingTooltipWithCache', { rate, cache: cacheRead })
          : t('model.pricingTooltip', { rate }),
      usedCount: (count: number) => t('model.usedCount', { count }),
    }),
    [t],
  );

  const inspectedCapabilitiesText = inspectedMetrics
    ? [
        inspectedMetrics.reasoning ? t('model.capReasoning') : null,
        inspectedMetrics.image ? t('model.capVision') : null,
        inspectedMetrics.pdf ? t('model.capPdf') : null,
        inspectedMetrics.media ? t('model.capMedia') : null,
      ]
        .filter(Boolean)
        .join(' · ')
    : '';

  const triggerDisplayLabel = modelUnavailable
    ? t('model.magpieDisabled')
    : !compact &&
        currentProviderLabel &&
        !modelName.toLowerCase().includes(currentProviderLabel.toLowerCase())
      ? `${modelName} · ${currentProviderLabel}`
      : modelName;

  return (
    <div className="flex min-w-0 items-center gap-1">
      <Popover
        open={open && !disabled}
        onOpenChange={(nextOpen) => {
          setOpen(nextOpen);
          if (!nextOpen) {
            setSearchQuery('');
            setHighlightedIndex(0);
          }
        }}
      >
        <PopoverTrigger asChild>
          <Button
            ref={triggerRef}
            id={`${id}-model`}
            type="button"
            size="sm"
            variant="ghost"
            aria-label={t('model.settings')}
            aria-describedby={modelUnavailable ? `${id}-model-help` : undefined}
            title={
              modelUnavailable
                ? magpieNotice
                : t('model.triggerTitle', {
                    model:
                      currentProviderLabel &&
                      !currentModel.toLowerCase().includes(currentProviderLabel.toLowerCase())
                        ? `${currentModel} (${currentProviderLabel})`
                        : currentModel,
                    defaultNote: model === undefined ? t('model.defaultNote') : '',
                  })
            }
            disabled={disabled}
            className={cn(
              'min-w-0 border border-border/60 bg-background/50 text-xs font-medium hover:bg-accent/70 data-[state=open]:bg-accent',
              compact ? 'composer-model-trigger max-w-40 gap-1 px-2' : 'max-w-56 gap-1.5 px-2.5',
            )}
          >
            {compact ? null : (
              <Cpu className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
            )}
            <span className="truncate">{triggerDisplayLabel}</span>
            {showEffortSuffix ? (
              <span className="composer-effort-suffix shrink-0" aria-hidden="true">
                {t('model.effortSummary', { effort: effortLabel })}
              </span>
            ) : null}
            <ChevronDown
              className="size-3 shrink-0 text-muted-foreground transition-transform"
              aria-hidden="true"
            />
          </Button>
        </PopoverTrigger>

        <PopoverContent
          side="top"
          align="end"
          sideOffset={8}
          collisionPadding={12}
          aria-label={t('model.availableTitle')}
          onKeyDown={handlePopoverKeyDown}
          onCloseAutoFocus={(event) => {
            if (manualOpen) event.preventDefault();
          }}
          className="flex w-[min(40rem,calc(100vw-24px))] flex-col overflow-hidden rounded-lg border border-border bg-popover p-0 shadow-overlay"
        >
          <span className="sr-only">{t('model.availableTitle')}</span>

          {/* 1. Consolidated Command-Palette Search Header */}
          <div className="flex items-center gap-2 border-b border-border-subtle px-3 py-2.5">
            <div className="relative flex min-w-0 flex-1 items-center">
              <Search
                className="pointer-events-none absolute left-2.5 size-3.5 text-muted-foreground"
                aria-hidden="true"
              />
              <Input
                ref={searchInputRef}
                value={searchQuery}
                onChange={(event) => {
                  setSearchQuery(event.target.value);
                  setHighlightedIndex(0);
                }}
                placeholder={t('model.searchPlaceholder')}
                aria-label={t('model.searchPlaceholder')}
                aria-controls={`${id}-listbox`}
                aria-activedescendant={
                  orderedModels.length > 0 ? `${id}-opt-${safeHighlight}` : undefined
                }
                spellCheck={false}
                className="h-8 border-transparent bg-muted/70 pr-7 pl-8 text-xs focus-visible:border-ring focus-visible:bg-card"
              />
              {searchQuery ? (
                <button
                  type="button"
                  aria-label={t('model.clearSearch')}
                  onClick={() => {
                    setSearchQuery('');
                    setHighlightedIndex(0);
                    searchInputRef.current?.focus();
                  }}
                  className="absolute right-1.5 inline-flex size-5 items-center justify-center rounded-sm text-muted-foreground hover:bg-accent hover:text-foreground"
                >
                  <X className="size-3" aria-hidden="true" />
                </button>
              ) : null}
            </div>
            <div className="flex shrink-0 items-center gap-1">
              <Button
                type="button"
                size="icon-xs"
                variant="ghost"
                aria-label={t('model.refresh')}
                title={t('model.refresh')}
                disabled={catalog.isFetching}
                onClick={() => void catalog.refresh()}
              >
                <RefreshCw
                  className={cn('size-3.5', catalog.isFetching && 'animate-spin')}
                  aria-hidden="true"
                />
              </Button>
              <Button
                type="button"
                size="icon-xs"
                variant="ghost"
                aria-label={t('model.manualTitle')}
                title={t('model.manualTitle')}
                onClick={() => openManualWith(model ?? '')}
              >
                <SlidersHorizontal className="size-3.5" aria-hidden="true" />
              </Button>
            </div>
          </div>

          {/* 2. Two-Column Body: Provider Rail + Aligned Model List */}
          <div className="flex h-[min(23rem,56vh)] min-h-56">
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
                onClick={() => {
                  setSelectedProvider('all');
                  setHighlightedIndex(0);
                }}
                className={cn(
                  'flex w-full items-center justify-between gap-2 rounded-sm px-2 py-1.5 text-left text-xs transition-colors',
                  activeProvider === 'all'
                    ? 'bg-selected font-semibold text-selected-foreground'
                    : 'text-muted-foreground hover:bg-accent hover:text-foreground',
                )}
              >
                <span className="truncate">{t('model.allProviders')}</span>
                <span className="shrink-0 text-2xs opacity-75 tabular-nums">{models.length}</span>
              </button>
              {providerGroups.map((group) => (
                <button
                  key={group.id}
                  type="button"
                  aria-pressed={activeProvider === group.id}
                  onClick={() => {
                    setSelectedProvider(group.id);
                    setHighlightedIndex(0);
                  }}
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

            <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
              <div className="grid grid-cols-[minmax(0,1fr)_6.5rem_3.25rem] items-center gap-2 border-b border-border-subtle px-3.5 py-1.5 text-2xs whitespace-nowrap text-muted-foreground">
                <span>{t('model.colModel')}</span>
                <span className="text-right">{t('model.colPricing')}</span>
                <span className="text-right">{t('model.colContext')}</span>
              </div>

              {discoveryMessages.length > 0 || catalog.isError ? (
                <div className="flex flex-col gap-1 border-b border-border-subtle px-2 py-1.5">
                  {discoveryMessages.map((message) => (
                    <p
                      key={message}
                      className="rounded-md border border-warning-border bg-warning-soft px-2.5 py-1.5 text-xs text-warning"
                      role="status"
                    >
                      {message}
                    </p>
                  ))}
                  {catalog.isError ? (
                    <div
                      className="flex items-center justify-between gap-2 rounded-md border border-destructive-border bg-destructive-soft px-2.5 py-1.5 text-xs text-destructive"
                      role="alert"
                    >
                      <span className="min-w-0 wrap-anywhere">
                        {t('model.loadFailed', {
                          message: translateError(catalog.error, t('model.retry')),
                        })}
                      </span>
                      <Button
                        type="button"
                        size="xs"
                        variant="outline"
                        onClick={() => void catalog.refresh()}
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
                    onClick={() => select(undefined)}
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
                    onClick={() => select(model)}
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

                {catalog.isFetching && !models.length ? (
                  <div
                    className="flex flex-col gap-1 py-1"
                    role="status"
                    aria-label={t('model.loading')}
                  >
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

                {!catalog.isFetching && orderedModels.length === 0 ? (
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
                        onClick={() => openManualWith(trimmedQuery)}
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
                        onSelect={() => select(entry.id)}
                        onHighlight={() => setHighlightedIndex(idx)}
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
                          onSelect={() => select(entry.id)}
                          onHighlight={() => setHighlightedIndex(flatIndex)}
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
                      onSelect={() => select(entry.id)}
                      onHighlight={() => setHighlightedIndex(idx)}
                    />
                  ))
                )}
              </div>
            </div>
          </div>

          {/* 3. Quiet Hover Detail Strip (Progressive Disclosure) */}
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

          {/* 4. Footer: 1-Click Segmented Reasoning Effort Control */}
          {compact ? (
            <div className="flex items-center justify-between gap-3 border-t border-border-subtle px-3.5 py-2">
              <div className="flex min-w-0 items-center gap-1.5 text-xs font-medium text-foreground">
                <Zap className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
                <span className="truncate" title={effortTitle}>
                  {t('model.effort')}
                </span>
              </div>
              <EffortControl
                id={`${id}-effort`}
                inPopover={true}
                value={fixedEffort ?? effort ?? defaultValue}
                displayLabel={effortLabel}
                ariaLabel={t('model.chooseEffort')}
                helpId={`${id}-effort-help`}
                title={effortTitle}
                groupLabel={t('model.effort')}
                options={effortOptions}
                disabled={effortDisabled}
                invalid={fixedEffort === undefined && unsupportedEffort}
                open={effortOpen}
                onOpenChange={setEffortOpen}
                onChange={onEffortChange}
              />
            </div>
          ) : null}
        </PopoverContent>
      </Popover>

      {compact ? null : (
        <EffortControl
          id={`${id}-effort`}
          inPopover={false}
          value={fixedEffort ?? effort ?? defaultValue}
          displayLabel={effortLabel}
          ariaLabel={t('model.chooseEffort')}
          helpId={`${id}-effort-help`}
          title={effortTitle}
          groupLabel={t('model.effort')}
          options={effortOptions}
          disabled={effortDisabled}
          invalid={fixedEffort === undefined && unsupportedEffort}
          open={effortOpen}
          onOpenChange={setEffortOpen}
          onChange={onEffortChange}
        />
      )}

      {modelUnavailable ? (
        <span id={`${id}-model-help`} className="sr-only">
          {magpieNotice}
        </span>
      ) : null}
      <span id={`${id}-effort-help`} className="sr-only">
        {effortTitle}
      </span>

      <ManualModelDialog
        id={id}
        open={manualOpen}
        disabled={disabled}
        value={manualInput}
        error={manualError}
        valid={manualValid}
        triggerRef={triggerRef}
        onOpenChange={setManualOpen}
        onValueChange={setManualInput}
        onConfirm={() => select(manualId)}
      />
    </div>
  );
}
