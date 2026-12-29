/**
 * @file 为会话选择网关模型、思考开关与推理深度。
 * @implementation 采用双栏服务商+模型卡片弹层展示模型能力（推理、可关思考、识图、PDF、音视频、上下文窗口与静态端点模型来源）及本地使用频次排序；紧凑布局把推理深度并入同一弹层，独立布局保留原下拉，并处理目录降级提示与手动 ID 校验。
 * @updated 2026-12-29T01:13:00-08:00
 */
import { useUiTranslation, translateError } from '@/i18n';
import { useId, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, Cpu, RefreshCw, Search, SlidersHorizontal, Zap } from 'lucide-react';
import {
  defaultModelCapabilities,
  magpieModelPrefix,
  reasoningEfforts,
  type ReasoningEffort,
} from '@shared/types';
import { Button } from '@components/ui/button';
import { cn } from '@components/ui/utils';
import { Popover, PopoverContent, PopoverTrigger } from '@components/ui/popover';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@components/ui/dialog';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from '@components/ui/select';
import { useGatewayModels } from '@/use-query/settings/use-gateway-models';
import { Input } from '@components/ui/input';
import {
  buildProviderGroups,
  deriveModelCapabilityBadges,
  filterAndSortModels,
  readModelUsageCounts,
  recordModelUsage,
  resolveModelSubtitleProvider,
  resolveProviderLabel,
  resolveUpstreamModelId,
  type ModelCapabilityBadge,
} from './model';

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
  const [open, setOpen] = useState(false);
  const [effortOpen, setEffortOpen] = useState(false);
  const [manualOpen, setManualOpen] = useState(false);
  const [manualInput, setManualInput] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedProvider, setSelectedProvider] = useState<string>('all');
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

  function renderBadgeLabel(badge: ModelCapabilityBadge): string {
    if (badge.kind === 'context' || badge.kind === 'pricing') return badge.label ?? '';
    if (badge.kind === 'reasoning') return t('model.capReasoning');
    if (badge.kind === 'thinkingToggle') return t('model.capThinkingToggle');
    if (badge.kind === 'image') return t('model.capVision');
    if (badge.kind === 'pdf') return t('model.capPdf');
    if (badge.kind === 'modelsDev') return t('model.capModelsDev');
    if (badge.kind === 'staticFallback') return t('model.capStaticFallback');
    return t('model.capMedia');
  }

  const triggerDisplayLabel = modelUnavailable
    ? t('model.magpieDisabled')
    : !compact &&
        currentProviderLabel &&
        !modelName.toLowerCase().includes(currentProviderLabel.toLowerCase())
      ? `${modelName} · ${currentProviderLabel}`
      : modelName;

  function renderEffortSelect(inPopover: boolean) {
    return (
      <Select
        value={fixedEffort ?? effort ?? defaultValue}
        open={effortOpen && !effortDisabled}
        onOpenChange={setEffortOpen}
        disabled={effortDisabled}
        onValueChange={(value) => {
          if (effortDisabled) return;
          if (value === defaultValue) onEffortChange();
          else {
            const level = supportedEfforts.find((entry) => entry === value);
            if (level) onEffortChange(level);
          }
        }}
      >
        <SelectTrigger
          id={`${id}-effort`}
          size="sm"
          className={cn(
            inPopover
              ? 'h-8 min-w-36 justify-between border-border/70 bg-background text-xs'
              : 'composer-ghost-select shrink-0 gap-1 border border-border/60 bg-background/50 px-2.5 text-xs font-medium hover:bg-accent/70',
          )}
          aria-label={t('model.chooseEffort')}
          aria-describedby={`${id}-effort-help`}
          aria-invalid={fixedEffort === undefined && unsupportedEffort}
          title={effortTitle}
        >
          {inPopover ? null : (
            <Zap
              className={cn(
                'size-3.5 shrink-0',
                selectedEffort === 'off' ? 'text-muted-foreground/50' : 'text-muted-foreground',
              )}
              aria-hidden="true"
            />
          )}
          <SelectValue>{effortLabel}</SelectValue>
        </SelectTrigger>
        <SelectContent position="popper" side="top" align="end" sideOffset={4}>
          <SelectGroup>
            <SelectLabel>{t('model.effort')}</SelectLabel>
            <SelectItem value={defaultValue}>{t('model.default')}</SelectItem>
            {supportedEfforts.map((level) => (
              <SelectItem key={level} value={level} textValue={t(effortLabels[level])}>
                <span>{t(effortLabels[level])}</span>
                <span className="ml-2 text-xs text-muted-foreground">{t(effortHints[level])}</span>
              </SelectItem>
            ))}
          </SelectGroup>
        </SelectContent>
      </Select>
    );
  }

  return (
    <div className="flex min-w-0 items-center gap-1">
      <Popover
        open={open && !disabled}
        onOpenChange={(nextOpen) => {
          setOpen(nextOpen);
          if (!nextOpen) {
            setSearchQuery('');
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
          sideOffset={6}
          aria-label={t('model.availableTitle')}
          className="flex w-[min(36rem,calc(100vw-24px))] flex-col overflow-hidden rounded-xl border border-border bg-popover p-0 shadow-lg"
          onCloseAutoFocus={(event) => {
            if (manualOpen) event.preventDefault();
          }}
        >
          <div className="flex items-center justify-between gap-2 px-3.5 pt-3 pb-2">
            <span className="text-xs font-medium text-muted-foreground">
              {t('model.availableTitle')}
            </span>
            <div className="flex items-center gap-1">
              <Button
                type="button"
                size="icon-xs"
                variant="outline"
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
                variant="outline"
                aria-label={t('model.manualTitle')}
                title={t('model.manualTitle')}
                onClick={() => {
                  setManualInput(model ?? '');
                  setManualOpen(true);
                  setOpen(false);
                }}
              >
                <SlidersHorizontal className="size-3.5" aria-hidden="true" />
              </Button>
            </div>
          </div>

          <div className="border-b border-border/70 px-3.5 pb-2.5">
            <div className="relative flex items-center">
              <Search
                className="pointer-events-none absolute left-2.5 size-3.5 text-muted-foreground"
                aria-hidden="true"
              />
              <Input
                value={searchQuery}
                onChange={(event) => setSearchQuery(event.target.value)}
                placeholder={t('model.searchPlaceholder')}
                aria-label={t('model.searchPlaceholder')}
                className="h-8 pl-8 text-xs"
              />
            </div>
          </div>

          <div className="flex h-[min(22rem,55vh)] min-h-48">
            <aside
              aria-label={t('model.providersHeading')}
              className="flex w-36 shrink-0 flex-col gap-0.5 overflow-y-auto border-r border-border/70 p-2"
            >
              <span className="px-2 py-1 text-2xs font-medium text-muted-foreground">
                {t('model.providersHeading')}
              </span>
              <button
                type="button"
                onClick={() => setSelectedProvider('all')}
                className={cn(
                  'flex w-full items-center justify-between gap-2 rounded-md px-2 py-1.5 text-left text-xs transition-colors',
                  activeProvider === 'all'
                    ? 'bg-primary/15 font-medium text-primary'
                    : 'text-muted-foreground hover:bg-accent hover:text-foreground',
                )}
              >
                <span className="truncate">{t('model.allProviders')}</span>
                <span className="shrink-0 tabular-nums text-2xs opacity-75">{models.length}</span>
              </button>
              {providerGroups.map((group) => (
                <button
                  key={group.id}
                  type="button"
                  onClick={() => setSelectedProvider(group.id)}
                  className={cn(
                    'flex w-full items-center justify-between gap-2 rounded-md px-2 py-1.5 text-left text-xs transition-colors',
                    activeProvider === group.id
                      ? 'bg-primary/15 font-medium text-primary'
                      : 'text-muted-foreground hover:bg-accent hover:text-foreground',
                  )}
                >
                  <span className="truncate">{group.label}</span>
                  <span className="shrink-0 tabular-nums text-2xs opacity-75">{group.count}</span>
                </button>
              ))}
            </aside>

            <div
              key={activeProvider}
              className="flex min-w-0 flex-1 flex-col gap-0.5 overflow-y-auto p-1.5"
            >
              {discoveryMessages.map((message) => (
                <p
                  key={message}
                  className="rounded-md bg-warning/10 px-2.5 py-1.5 text-xs text-warning"
                  role="status"
                >
                  {message}
                </p>
              ))}
              {catalog.isError ? (
                <p className="px-2.5 py-1.5 text-xs text-destructive wrap-anywhere" role="alert">
                  {t('model.loadFailed', {
                    message: translateError(catalog.error, t('model.retry')),
                  })}
                </p>
              ) : null}

              {activeProvider === 'all' && !searchQuery.trim() ? (
                <button
                  type="button"
                  disabled={magpieDisabled(workspaceDefault)}
                  onClick={() => select(undefined)}
                  className={cn(
                    'flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left transition-colors',
                    model === undefined
                      ? 'bg-accent text-foreground'
                      : 'hover:bg-accent/60 text-foreground',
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
                  disabled={modelUnavailable}
                  onClick={() => select(model)}
                  className="flex w-full items-center justify-between gap-2 rounded-lg bg-accent px-2.5 py-2 text-left"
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
                <p className="px-2.5 py-4 text-center text-xs text-muted-foreground" role="status">
                  {t('model.loading')}
                </p>
              ) : null}

              {!catalog.isFetching && filteredModels.length === 0 ? (
                <p className="px-2.5 py-4 text-center text-xs text-muted-foreground" role="status">
                  {searchQuery.trim() ? t('model.noSearchMatch') : t('model.empty')}
                </p>
              ) : null}

              {filteredModels.map((entry) => {
                const entryDisabled = magpieDisabled(entry.id);
                const isSelected = model === entry.id;
                const providerLabel = resolveModelSubtitleProvider(entry);
                const upstreamId = resolveUpstreamModelId(entry);
                const count = usageCounts[entry.id] ?? 0;
                const badges = deriveModelCapabilityBadges(entry);
                return (
                  <button
                    key={`${entry.source ?? 'shunt'}:${entry.providerId ?? ''}:${entry.id}`}
                    type="button"
                    disabled={entryDisabled}
                    onClick={() => select(entry.id)}
                    title={entry.id}
                    className={cn(
                      'flex w-full flex-col gap-1 rounded-lg px-2.5 py-2 text-left transition-colors',
                      isSelected ? 'bg-accent text-foreground' : 'hover:bg-accent/60',
                      entryDisabled && 'cursor-not-allowed opacity-50',
                    )}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate text-sm font-medium">
                        {entry.displayName || upstreamId}
                      </span>
                      {isSelected ? (
                        <Check className="size-3.5 shrink-0 text-primary" aria-hidden="true" />
                      ) : null}
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5 text-2xs text-muted-foreground">
                      <span className="font-mono">{providerLabel}</span>
                      <span className="truncate font-mono opacity-80">{upstreamId}</span>
                      {count > 0 ? (
                        <span className="rounded border border-primary/30 bg-primary/12 px-1.5 py-0 text-2xs font-medium text-primary tabular-nums">
                          {t('model.usedCount', { count })}
                        </span>
                      ) : null}
                      {badges.map((badge) => (
                        <span
                          key={`${badge.kind}:${badge.label ?? ''}`}
                          title={badge.title}
                          className={cn(
                            'rounded border border-border/80 bg-muted/60 px-1.5 py-0 text-2xs text-muted-foreground',
                            (badge.kind === 'context' || badge.kind === 'pricing') &&
                              'tabular-nums',
                          )}
                        >
                          {renderBadgeLabel(badge)}
                        </span>
                      ))}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
          {compact ? (
            <div className="flex items-center justify-between gap-4 border-t border-border/70 px-3.5 py-2.5">
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 text-xs font-medium text-foreground">
                  <Zap className="size-3.5 text-muted-foreground" aria-hidden="true" />
                  {t('model.effort')}
                </div>
                <p className="mt-0.5 truncate text-2xs text-muted-foreground" title={effortTitle}>
                  {effortTitle}
                </p>
              </div>
              {renderEffortSelect(true)}
            </div>
          ) : null}
        </PopoverContent>
      </Popover>

      {compact ? null : renderEffortSelect(false)}

      {modelUnavailable ? (
        <span id={`${id}-model-help`} className="sr-only">
          {magpieNotice}
        </span>
      ) : null}
      <span id={`${id}-effort-help`} className="sr-only">
        {effortTitle}
      </span>

      <Dialog open={manualOpen && !disabled} onOpenChange={setManualOpen}>
        <DialogContent
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            triggerRef.current?.focus();
          }}
        >
          <DialogHeader>
            <DialogTitle>{t('model.manualTitle')}</DialogTitle>
            <DialogDescription>{t('model.manualDescription')}</DialogDescription>
          </DialogHeader>
          <label className="flex flex-col gap-1" data-invalid={Boolean(manualError)}>
            <span className="text-sm">{t('model.id')}</span>
            <Input
              id={`${id}-manual`}
              value={manualInput}
              disabled={disabled}
              autoComplete="off"
              spellCheck={false}
              className="chat-field"
              aria-invalid={Boolean(manualError)}
              aria-describedby={`${id}-manual-help`}
              onChange={(event) => setManualInput(event.target.value)}
              onKeyDown={(event) => {
                if (event.key !== 'Enter' || event.nativeEvent.isComposing) return;
                event.preventDefault();
                event.stopPropagation();
                if (manualValid) select(manualId);
              }}
            />
          </label>
          <p
            id={`${id}-manual-help`}
            className={cn('text-sm', manualError ? 'text-destructive' : 'text-muted-foreground')}
            role={manualError ? 'alert' : undefined}
          >
            {manualError || t('model.idHelp')}
          </p>
          <DialogFooter>
            <DialogClose asChild>
              <Button variant="outline">{t('model.cancel')}</Button>
            </DialogClose>
            <Button disabled={disabled || !manualValid} onClick={() => select(manualId)}>
              {t('model.use')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
