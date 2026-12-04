/**
 * @file 提供模型设置页的默认模型、网关连接与执行限制表单分区。
 * @implementation 拆离通用设置标签页下的三个独立 fieldset 视图与模型分组纯函数，降低网关主表单体积。
 * @updated 2026-12-04T06:28:00Z
 */
import { ChevronDown, ChevronRight, CircleCheck, CircleHelp, RefreshCw } from 'lucide-react';
import type { GatewayModelCatalog } from '@shared/types';
import type { ConfigInfo } from '@/api/types';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { useUiTranslation } from '@/i18n';
import { errorMessage } from '../shared';
import type { SettingsValidationError } from './validation';

type GatewayModelEntry = GatewayModelCatalog['models'][number];

function groupGatewayModels(models: readonly GatewayModelEntry[]) {
  const names = [
    'Shunt',
    'Magpie',
    ...[
      ...new Set(
        models
          .filter((entry) => entry.source === 'provider')
          .map((entry) => entry.providerId || entry.provider || 'Provider'),
      ),
    ],
  ];
  return names
    .map((gateway) => ({
      gateway,
      entries: models.filter((entry) =>
        entry.source === 'provider'
          ? (entry.providerId || entry.provider || 'Provider') === gateway
          : (entry.source === 'magpie' ? 'Magpie' : 'Shunt') === gateway,
      ),
    }))
    .filter((group) => group.entries.length > 0);
}

export function DefaultModelSection({
  id,
  formBusy,
  sourceChanged,
  magpieModelDisabled,
  manualEntry,
  model,
  models,
  selectedModel,
  unavailableModel,
  modelOpen,
  validation,
  catalog,
  onModelChange,
  onManualEntryToggle,
  onModelOpenChange,
  onRefreshModels,
}: {
  id: string;
  formBusy: boolean;
  sourceChanged: boolean;
  magpieModelDisabled: boolean;
  manualEntry: boolean;
  model: string;
  models: readonly GatewayModelEntry[];
  selectedModel: GatewayModelEntry | undefined;
  unavailableModel: boolean;
  modelOpen: boolean;
  validation: SettingsValidationError | undefined;
  catalog: {
    data: GatewayModelCatalog | undefined;
    isFetching: boolean;
    isError: boolean;
    error: unknown;
  };
  onModelChange: (next: string) => void;
  onManualEntryToggle: () => void;
  onModelOpenChange: (open: boolean) => void;
  onRefreshModels: () => void;
}) {
  const { t } = useUiTranslation('inspector');
  const modelGroups = groupGatewayModels(models);

  return (
    <fieldset className="settings-form-section" disabled={formBusy}>
      <legend>{t('settings.defaultModel')}</legend>
      {magpieModelDisabled ? (
        <p className="settings-source-notice" role="status">
          {t('settings.magpieDisabledModel')}
        </p>
      ) : null}
      <p className="settings-section-description">{t('settings.defaultModelHint')}</p>
      <div className="settings-field-row" data-invalid={validation?.field === 'model'}>
        <div className="settings-field-copy">
          <label htmlFor={`${id}-model`}>
            {manualEntry ? t('settings.modelName') : t('settings.defaultModel')}
          </label>
          <p id={`${id}-model-help`}>
            {manualEntry ? t('settings.modelManualHint') : t('settings.modelSelectHint')}
          </p>
        </div>
        <div className="settings-field-control">
          {manualEntry ? (
            <Input
              id={`${id}-model`}
              className="field settings-input"
              required
              maxLength={200}
              disabled={formBusy}
              value={model}
              onChange={(event) => onModelChange(event.target.value)}
              autoComplete="off"
              spellCheck={false}
              aria-invalid={validation?.field === 'model'}
              aria-describedby={`${id}-model-help${validation?.field === 'model' ? ` ${id}-validation` : ''}`}
              placeholder={t('settings.modelPlaceholder')}
            />
          ) : (
            <Select
              value={`model:${model}`}
              open={modelOpen && !sourceChanged && !formBusy}
              onOpenChange={onModelOpenChange}
              disabled={formBusy || sourceChanged}
              onValueChange={(value) => {
                const entry = models.find((item) => `model:${item.id}` === value);
                if (entry) onModelChange(entry.id);
              }}
            >
              <SelectTrigger
                id={`${id}-model`}
                className="w-full min-w-0 [&_[data-slot=select-value]]:min-w-0"
                aria-invalid={validation?.field === 'model'}
                aria-describedby={`${id}-model-help${validation?.field === 'model' ? ` ${id}-validation` : ''}`}
                title={model}
              >
                <SelectValue>
                  <span className="truncate">{selectedModel?.displayName || model}</span>
                </SelectValue>
              </SelectTrigger>
              <SelectContent position="popper" align="end" className="settings-model-options">
                <SelectGroup>
                  <SelectLabel>{t('settings.gatewayModels')}</SelectLabel>
                  {!selectedModel && model ? (
                    <SelectItem
                      value={`model:${model}`}
                      textValue={model}
                      title={model}
                      disabled={magpieModelDisabled}
                    >
                      <span className="truncate">
                        {model}
                        {magpieModelDisabled
                          ? t('settings.disabledSuffix')
                          : t('settings.currentSettingSuffix')}
                      </span>
                    </SelectItem>
                  ) : null}
                </SelectGroup>
                {modelGroups.map(({ gateway, entries }) => (
                  <SelectGroup key={gateway}>
                    <SelectLabel>{gateway}</SelectLabel>
                    {entries.map((entry) => (
                      <SelectItem
                        key={entry.id}
                        value={`model:${entry.id}`}
                        textValue={[entry.displayName, entry.id].filter(Boolean).join(' ')}
                        title={entry.id}
                      >
                        <span className="truncate">{entry.displayName || entry.id}</span>
                      </SelectItem>
                    ))}
                  </SelectGroup>
                ))}
              </SelectContent>
            </Select>
          )}
          <div className="settings-model-actions">
            <Button
              type="button"
              variant="link"
              size="sm"
              disabled={formBusy}
              onClick={onManualEntryToggle}
            >
              {manualEntry ? t('settings.selectModel') : t('settings.enterModel')}
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={formBusy || sourceChanged || catalog.isFetching}
              onClick={onRefreshModels}
            >
              <RefreshCw data-icon="inline-start" aria-hidden="true" />
              {t('settings.refreshModels')}
            </Button>
          </div>
        </div>
      </div>
      {!sourceChanged ? (
        <div className="settings-catalog-status" aria-live="polite">
          {catalog.isFetching ? <p>{t('settings.loadingModels')}</p> : null}
          {catalog.isError ? (
            <p className="settings-error" role="alert">
              {t('settings.modelsFailed', { error: errorMessage(catalog.error) })}
            </p>
          ) : catalog.data && !models.length ? (
            <p>{t('settings.emptyModels')}</p>
          ) : null}
          {unavailableModel ? <p>{t('settings.modelNotListed')}</p> : null}
          {catalog.data &&
          [catalog.data.discovery.routes.status, catalog.data.discovery.codex.status].some(
            (status) => ['partial', 'unavailable', 'stale'].includes(status),
          ) ? (
            <p>{t('settings.partialModels')}</p>
          ) : null}
        </div>
      ) : null}
    </fieldset>
  );
}

export function GatewayConnectionSection({
  id,
  formBusy,
  hasEnabledProviders,
  gatewayExpanded,
  sourceChanged,
  validation,
  connection,
  bundled,
  managedGateway,
  usingBundled,
  gateway,
  onToggleExpanded,
  onManagedGatewayChange,
  onGatewayChange,
}: {
  id: string;
  formBusy: boolean;
  hasEnabledProviders: boolean;
  gatewayExpanded: boolean;
  sourceChanged: boolean;
  validation: SettingsValidationError | undefined;
  connection: ConfigInfo['connection'];
  bundled: ConfigInfo['managedGateway'];
  managedGateway: boolean;
  usingBundled: boolean;
  gateway: string;
  onToggleExpanded: () => void;
  onManagedGatewayChange: (bundledMode: boolean) => void;
  onGatewayChange: (next: string) => void;
}) {
  const { t } = useUiTranslation('inspector');
  const expanded = gatewayExpanded || sourceChanged || validation?.field === 'gateway';

  return (
    <fieldset className="settings-form-section" disabled={formBusy}>
      <legend>{t('settings.gatewayConnection')}</legend>
      {hasEnabledProviders ? (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="m-0 text-xs text-muted-foreground">
            {t('settings.gatewayCollapsedSummary')}
          </p>
          <Button type="button" size="sm" variant="ghost" onClick={onToggleExpanded}>
            {expanded ? (
              <ChevronDown data-icon="inline-start" aria-hidden="true" />
            ) : (
              <ChevronRight data-icon="inline-start" aria-hidden="true" />
            )}
            {expanded ? t('settings.gatewayCollapseHide') : t('settings.gatewayCollapseShow')}
          </Button>
        </div>
      ) : null}
      {!hasEnabledProviders || expanded ? (
        <>
          <div className="settings-connection" role="status" data-connected={connection.available}>
            {connection.available ? (
              <CircleCheck aria-hidden="true" />
            ) : (
              <CircleHelp aria-hidden="true" />
            )}
            <div>
              <strong>
                {connection.available
                  ? t('settings.gatewayAvailable')
                  : t('settings.gatewayDisconnected')}
              </strong>
              <p>
                {t(
                  connection.available
                    ? 'settings.gatewayReachableHint'
                    : 'settings.gatewayUnreachableHint',
                )}
              </p>
            </div>
          </div>
          {bundled ? (
            <div className="settings-field-row">
              <div className="settings-field-copy">
                <label htmlFor={`${id}-gateway-source`}>{t('settings.gatewaySource')}</label>
                <p>{t('settings.gatewaySourceHint')}</p>
              </div>
              <Select
                value={managedGateway ? 'bundled' : 'external'}
                disabled={formBusy}
                onValueChange={(value) => onManagedGatewayChange(value === 'bundled')}
              >
                <SelectTrigger id={`${id}-gateway-source`} className="w-full min-w-0">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent position="popper" align="end">
                  <SelectGroup>
                    <SelectItem value="bundled">{t('settings.bundledShunt')}</SelectItem>
                    <SelectItem value="external">{t('settings.externalGateway')}</SelectItem>
                  </SelectGroup>
                </SelectContent>
              </Select>
            </div>
          ) : null}
          {!usingBundled ? (
            <div className="settings-field-row" data-invalid={validation?.field === 'gateway'}>
              <div className="settings-field-copy">
                <label htmlFor={`${id}-gateway`}>{t('settings.gatewayAddress')}</label>
                <p id={`${id}-gateway-help`}>{t('settings.gatewayAddressHint')}</p>
              </div>
              <Input
                id={`${id}-gateway`}
                className="field settings-input"
                autoComplete="url"
                type="url"
                required
                disabled={formBusy}
                value={gateway}
                aria-invalid={validation?.field === 'gateway'}
                aria-describedby={`${id}-gateway-help${validation?.field === 'gateway' ? ` ${id}-validation` : ''}`}
                onChange={(event) => onGatewayChange(event.target.value)}
                placeholder="http://127.0.0.1:3001"
              />
            </div>
          ) : null}
          {sourceChanged ? (
            <p className="settings-source-notice" role="status">
              {t('settings.gatewayUnsaved')}
            </p>
          ) : null}
        </>
      ) : null}
    </fieldset>
  );
}

export function ExecutionLimitsSection({
  id,
  formBusy,
  limitExecution,
  maxTurns,
  timeoutMs,
  validation,
  commandsAvailable,
  onLimitExecutionChange,
  onMaxTurnsChange,
  onTimeoutMsChange,
}: {
  id: string;
  formBusy: boolean;
  limitExecution: boolean;
  maxTurns: string;
  timeoutMs: string;
  validation: SettingsValidationError | undefined;
  commandsAvailable: boolean;
  onLimitExecutionChange: (checked: boolean) => void;
  onMaxTurnsChange: (next: string) => void;
  onTimeoutMsChange: (next: string) => void;
}) {
  const { t } = useUiTranslation('inspector');

  return (
    <fieldset className="settings-form-section" disabled={formBusy}>
      <legend>{t('settings.execution')}</legend>
      <div className="settings-execution-toggle">
        <div className="settings-field-copy">
          <label htmlFor={`${id}-limit`}>{t('settings.limitExecution')}</label>
          <p id={`${id}-limit-help`}>{t('settings.continuousExecution')}</p>
        </div>
        <Switch
          id={`${id}-limit`}
          checked={limitExecution}
          disabled={formBusy}
          aria-describedby={`${id}-limit-help`}
          onCheckedChange={onLimitExecutionChange}
        />
      </div>
      {limitExecution ? (
        <div className="settings-number-fields">
          <label className="settings-number-field" data-invalid={validation?.field === 'turns'}>
            {t('settings.maxTurns')}
            <Input
              type="number"
              required
              min={1}
              max={100}
              step={1}
              className="field settings-input"
              disabled={formBusy}
              value={maxTurns}
              aria-invalid={validation?.field === 'turns'}
              aria-describedby={
                validation?.field === 'turns' ? `${id}-validation` : `${id}-turns-help`
              }
              onChange={(event) => onMaxTurnsChange(event.target.value)}
            />
            <span id={`${id}-turns-help`}>{t('settings.turnsRange')}</span>
          </label>
          <label className="settings-number-field" data-invalid={validation?.field === 'timeout'}>
            {t('settings.timeout')}
            <Input
              type="number"
              required
              min={10000}
              max={1800000}
              step={1}
              className="field settings-input"
              disabled={formBusy}
              value={timeoutMs}
              aria-invalid={validation?.field === 'timeout'}
              aria-describedby={
                validation?.field === 'timeout' ? `${id}-validation` : `${id}-timeout-help`
              }
              onChange={(event) => onTimeoutMsChange(event.target.value)}
            />
            <span id={`${id}-timeout-help`}>{t('settings.timeoutRange')}</span>
          </label>
        </div>
      ) : null}
      <p className="settings-help">
        {t('settings.commands', {
          status: commandsAvailable
            ? t('settings.commandsAvailable')
            : t('settings.commandsUnavailable'),
        })}
      </p>
    </fieldset>
  );
}
