/**
 * @file 为会话选择网关模型、思考开关与推理深度。
 * @implementation 采用命令面板式合并搜索头部、服务商侧栏、三列对齐模型列表（模型/价格/上下文）、底部渐进披露详情条与单点分段推理深度控件，完整支持骨架屏、错误重试、空搜索手动引导与键盘导航。
 * @updated 2027-01-01T02:14:35+08:00
 */
import { useUiTranslation } from '@/i18n';
import { type KeyboardEvent, useId, useMemo, useRef, useState } from 'react';
import { ChevronDown, Cpu, RefreshCw, Search, SlidersHorizontal, X, Zap } from 'lucide-react';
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
import { ModelHoverStrip, ModelListPane, ModelProviderRail } from './model-list-pane';
import { EffortControl, type EffortOptionItem } from './effort-control';
import { ManualModelDialog } from './manual-model-dialog';
import { AppTooltip } from '@components/ui/tooltip';

const defaultValue = 'workspace-default';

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
        <AppTooltip
          content={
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
          side="top"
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
              disabled={disabled}
              className={cn(
                'min-w-0 border border-border/60 bg-background/50 text-xs font-medium hover:bg-accent/70 data-[state=open]:bg-accent',
                compact ? 'composer-model-trigger max-w-40 gap-1 px-2' : 'max-w-56 gap-1.5 px-2.5',
              )}
            >
              <Cpu
                className="composer-model-icon size-3.5 shrink-0 text-muted-foreground"
                aria-hidden="true"
              />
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
        </AppTooltip>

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
              <AppTooltip content={t('model.refresh')} side="top">
                <Button
                  type="button"
                  size="icon-xs"
                  variant="ghost"
                  aria-label={t('model.refresh')}
                  disabled={catalog.isFetching}
                  onClick={() => void catalog.refresh()}
                >
                  <RefreshCw
                    className={cn('size-3.5', catalog.isFetching && 'animate-spin')}
                    aria-hidden="true"
                  />
                </Button>
              </AppTooltip>
              <AppTooltip content={t('model.manualTitle')} side="top">
                <Button
                  type="button"
                  size="icon-xs"
                  variant="ghost"
                  aria-label={t('model.manualTitle')}
                  onClick={() => openManualWith(model ?? '')}
                >
                  <SlidersHorizontal className="size-3.5" aria-hidden="true" />
                </Button>
              </AppTooltip>
            </div>
          </div>

          {/* 2. Two-Column Body: Provider Rail + Aligned Model List */}
          <div className="flex h-[min(23rem,56vh)] min-h-56">
            <ModelProviderRail
              activeProvider={activeProvider}
              totalCount={models.length}
              providerGroups={providerGroups}
              onSelectProvider={(providerId) => {
                setSelectedProvider(providerId);
                setHighlightedIndex(0);
              }}
            />

            <ModelListPane
              id={id}
              activeProvider={activeProvider}
              trimmedQuery={trimmedQuery}
              model={model}
              workspaceDefault={workspaceDefault}
              modelUnavailable={modelUnavailable}
              models={models}
              orderedModels={orderedModels}
              recentModels={recentModels}
              otherModels={otherModels}
              safeHighlight={safeHighlight}
              usageCounts={usageCounts}
              rowLabels={rowLabels}
              discoveryMessages={discoveryMessages}
              isFetching={catalog.isFetching}
              isError={catalog.isError}
              error={catalog.error}
              magpieDisabled={magpieDisabled}
              onRefresh={() => void catalog.refresh()}
              onSelect={select}
              onHighlight={setHighlightedIndex}
              onOpenManualWith={openManualWith}
            />
          </div>

          {/* 3. Quiet Hover Detail Strip (Progressive Disclosure) */}
          <ModelHoverStrip
            inspectedMetrics={inspectedMetrics}
            inspectedCapabilitiesText={inspectedCapabilitiesText}
          />

          {/* 4. Footer: 1-Click Segmented Reasoning Effort Control */}
          {compact ? (
            <div className="flex items-center justify-between gap-3 border-t border-border-subtle px-3.5 py-2">
              <div className="flex min-w-0 items-center gap-1.5 text-xs font-medium text-foreground">
                <Zap className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
                <AppTooltip content={effortTitle} side="top">
                  <span className="truncate">{t('model.effort')}</span>
                </AppTooltip>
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
