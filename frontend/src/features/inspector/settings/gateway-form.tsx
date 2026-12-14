/**
 * @file 提供模型与网关设置标签表单，统筹通用连接、扩展提供方和增强能力配置。
 * @implementation 管理网关配置草稿状态、提交校验与目录查询，并组合各分区组件与保存反馈栏。
 * @updated 2026-12-14T15:10:00+08:00
 */
import { useId, useRef, useState, type FormEvent } from 'react';
import { Check, LoaderCircle } from 'lucide-react';
import { magpieModelPrefix } from '@shared/types';
import type { ConfigInfo } from '@/api/types';
import { Button } from '@components/ui/button';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@components/ui/tabs';
import { useUiTranslation } from '@/i18n';
import { useGatewayModels } from '@/use-query/settings/use-gateway-models';
import { useUpdateAppConfig } from '@/use-query/settings/use-update-app-config';
import { buildHostedSearchModelOptions } from '../hosted-search-options';
import { errorMessage } from '../shared';
import { BundledAccountCard } from './account-card';
import {
  DefaultModelSection,
  ExecutionLimitsSection,
  GatewayConnectionSection,
} from './gateway-form-sections';
import { ProvidersSettingsCard } from './providers-card';
import {
  normalizeGatewayUrl,
  validateSettingsDraft,
  type SettingsValidationError,
} from './validation';
import { VoiceSttSettingsCard } from './voice-stt-card';
import { WebSearchSettingsCard } from './web-search-card';

export function GatewaySettingsForm({ initial, active }: { initial: ConfigInfo; active: boolean }) {
  const { t } = useUiTranslation('inspector');
  const id = useId();
  const [gateway, setGateway] = useState(
    initial.managedGateway?.externalGateway ?? initial.config.gateway,
  );
  const [managedGateway, setManagedGateway] = useState(initial.config.managedGateway !== false);
  const [model, setModel] = useState(initial.config.model);
  const [manualEntry, setManualEntry] = useState(false);
  const [modelOpen, setModelOpen] = useState(false);
  const hasEnabledProviders = (initial.config.providers ?? []).some((provider) => provider.enabled);
  const [gatewayExpanded, setGatewayExpanded] = useState(() => !hasEnabledProviders);
  const [gatewayTab, setGatewayTab] = useState<'general' | 'providers' | 'capabilities'>('general');
  const [limitExecution, setLimitExecution] = useState(initial.config.limitExecution ?? false);
  const [maxTurns, setMaxTurns] = useState(String(initial.config.maxTurns));
  const [timeoutMs, setTimeoutMs] = useState(String(initial.config.timeoutMs));
  const [validation, setValidation] = useState<SettingsValidationError>();
  const [saved, setSaved] = useState<ConfigInfo>();
  const lock = useRef(false);
  const mutation = useUpdateAppConfig();
  const bundled = initial.managedGateway;
  const usingBundled = Boolean(bundled && managedGateway);
  const shuntEnabled = initial.config.shuntEnabled !== false;
  const magpieEnabled = initial.config.magpieEnabled === true;
  const magpieModelDisabled = !magpieEnabled && model.startsWith(magpieModelPrefix);
  const formBusy = mutation.isPending;
  const sourceChanged =
    usingBundled !== Boolean(bundled && initial.config.managedGateway !== false) ||
    (!usingBundled && normalizeGatewayUrl(gateway) !== normalizeGatewayUrl(initial.config.gateway));
  const catalog = useGatewayModels(active && !sourceChanged && !formBusy);
  const models = sourceChanged ? [] : (catalog.data?.models ?? []);
  const hostedSearchModels = buildHostedSearchModelOptions(
    models,
    initial.hostedSearchProviders ?? [],
    initial.config.providers ?? [],
  );
  const selectedModel = models.find((entry) => entry.id === model);
  const unavailableModel = Boolean(catalog.data && !selectedModel && !sourceChanged);
  const dirty =
    sourceChanged ||
    model !== initial.config.model ||
    limitExecution !== (initial.config.limitExecution ?? false) ||
    maxTurns !== String(initial.config.maxTurns) ||
    timeoutMs !== String(initial.config.timeoutMs);

  const change = () => {
    setSaved(undefined);
    setValidation(undefined);
    mutation.reset();
  };

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (lock.current) return;
    setValidation(undefined);
    setSaved(undefined);
    const check = validateSettingsDraft({
      usingBundled,
      gateway,
      model,
      limitExecution,
      maxTurns,
      timeoutMs,
    });
    if (!check.ok) {
      setValidation(check.error);
      return;
    }

    lock.current = true;
    try {
      const data = await mutation.mutateAsync({
        gateway: normalizeGatewayUrl(gateway),
        ...(bundled ? { managedGateway } : {}),
        model: model.trim(),
        effort: initial.config.effort,
        limitExecution,
        maxTurns: check.validTurns ? check.turns : initial.config.maxTurns,
        timeoutMs: check.validTimeout ? check.timeout : initial.config.timeoutMs,
      });
      setModel(data.config.model);
      setGateway(data.managedGateway?.externalGateway ?? data.config.gateway);
      setManagedGateway(data.config.managedGateway !== false);
      setLimitExecution(data.config.limitExecution ?? false);
      setMaxTurns(String(data.config.maxTurns));
      setTimeoutMs(String(data.config.timeoutMs));
      setSaved(data);
    } catch {
      // The mutation exposes the server error while the draft stays intact.
    } finally {
      lock.current = false;
    }
  }

  const enabledProviderCount = (initial.config.providers ?? []).filter(
    (p) => p.enabled !== false,
  ).length;
  const searchModeSummary = initial.config.webSearch?.provider ?? 'auto';
  const voiceModeSummary = initial.config.voiceStt?.protocol ?? 'auto';

  return (
    <div className="settings-form">
      <div
        className="settings-gateway-overview"
        role="region"
        aria-label={t('settings.gatewayConnection')}
      >
        <button
          type="button"
          className="settings-gateway-pill"
          onClick={() => setGatewayTab('general')}
        >
          {t('settings.gatewaySummaryModel', { model: selectedModel?.displayName || model || '—' })}
        </button>
        <button
          type="button"
          className="settings-gateway-pill"
          onClick={() => setGatewayTab('providers')}
        >
          {t('settings.gatewaySummaryProviders', { count: enabledProviderCount })}
        </button>
        <button
          type="button"
          className="settings-gateway-pill"
          onClick={() => setGatewayTab('capabilities')}
        >
          {t('settings.gatewaySummarySearch', { mode: searchModeSummary })}
        </button>
        <button
          type="button"
          className="settings-gateway-pill"
          onClick={() => setGatewayTab('capabilities')}
        >
          {t('settings.gatewaySummaryVoice', { mode: voiceModeSummary })}
        </button>
      </div>

      <Tabs
        value={gatewayTab}
        onValueChange={(next) => setGatewayTab(next as 'general' | 'providers' | 'capabilities')}
        variant="pill"
        className="settings-gateway-tabs"
      >
        <TabsList className="settings-gateway-tabs-list">
          <TabsTrigger value="general">{t('settings.gatewayTabGeneral')}</TabsTrigger>
          <TabsTrigger value="providers">
            {t('settings.gatewayTabProviders')}
            {enabledProviderCount > 0 ? (
              <span className="settings-gateway-tab-count">{enabledProviderCount}</span>
            ) : null}
          </TabsTrigger>
          <TabsTrigger value="capabilities">{t('settings.gatewayTabCapabilities')}</TabsTrigger>
        </TabsList>

        <TabsContent value="general" className="settings-gateway-tab-panel">
          <form className="settings-form" onSubmit={(event) => void submit(event)} noValidate>
            <DefaultModelSection
              id={id}
              formBusy={formBusy}
              sourceChanged={sourceChanged}
              magpieModelDisabled={magpieModelDisabled}
              manualEntry={manualEntry}
              model={model}
              models={models}
              selectedModel={selectedModel}
              unavailableModel={unavailableModel}
              modelOpen={modelOpen}
              validation={validation}
              catalog={catalog}
              onModelChange={(next) => {
                change();
                setModel(next);
              }}
              onManualEntryToggle={() => setManualEntry((prev) => !prev)}
              onModelOpenChange={setModelOpen}
              onRefreshModels={() => void catalog.refresh()}
            />

            <GatewayConnectionSection
              id={id}
              formBusy={formBusy}
              hasEnabledProviders={hasEnabledProviders}
              gatewayExpanded={gatewayExpanded}
              sourceChanged={sourceChanged}
              validation={validation}
              connection={initial.connection}
              bundled={bundled}
              managedGateway={managedGateway}
              usingBundled={usingBundled}
              gateway={gateway}
              onToggleExpanded={() => setGatewayExpanded((open) => !open)}
              onManagedGatewayChange={(bundledMode) => {
                change();
                setModelOpen(false);
                setManagedGateway(bundledMode);
              }}
              onGatewayChange={(next) => {
                change();
                setModelOpen(false);
                setGateway(next);
              }}
            />

            <ExecutionLimitsSection
              id={id}
              formBusy={formBusy}
              limitExecution={limitExecution}
              maxTurns={maxTurns}
              timeoutMs={timeoutMs}
              validation={validation}
              commandsAvailable={initial.capabilities.commands}
              onLimitExecutionChange={(checked) => {
                change();
                setLimitExecution(checked);
              }}
              onMaxTurnsChange={(next) => {
                change();
                setMaxTurns(next);
              }}
              onTimeoutMsChange={(next) => {
                change();
                setTimeoutMs(next);
              }}
            />

            <div className="settings-save-bar">
              <div className="settings-save-feedback" aria-live="polite">
                {validation ? (
                  <p id={`${id}-validation`} className="settings-error" role="alert">
                    {t(validation.messageKey)}
                  </p>
                ) : null}
                {mutation.error ? (
                  <p className="settings-error" role="alert">
                    {errorMessage(mutation.error)}
                  </p>
                ) : null}
                {saved ? (
                  <p className="settings-saved" role="status">
                    <Check aria-hidden="true" />
                    {t(
                      saved.connection.available
                        ? 'settings.savedConnected'
                        : 'settings.savedDisconnected',
                    )}
                  </p>
                ) : !validation && !mutation.error ? (
                  <p>{dirty ? t('settings.unsaved') : t('settings.saveHint')}</p>
                ) : null}
              </div>
              <Button type="submit" disabled={formBusy}>
                {mutation.isPending ? (
                  <LoaderCircle
                    className="settings-loading-icon"
                    data-icon="inline-start"
                    aria-hidden="true"
                  />
                ) : null}
                {mutation.isPending ? t('settings.savingAndChecking') : t('settings.save')}
              </Button>
            </div>
          </form>
        </TabsContent>

        <TabsContent value="providers" className="settings-gateway-tab-panel">
          <div className="settings-form">
            <ProvidersSettingsCard
              shuntEnabled={shuntEnabled}
              magpieEnabled={magpieEnabled}
              magpieUnavailable={Boolean(
                magpieEnabled && catalog.data?.discovery.magpie?.status === 'unavailable',
              )}
              providers={initial.config.providers ?? []}
              providerSecrets={initial.providerSecrets}
              discovery={catalog.data?.discovery.providers}
              catalogModels={models}
            />
            {usingBundled && bundled ? <BundledAccountCard bundled={bundled} /> : null}
          </div>
        </TabsContent>

        <TabsContent value="capabilities" className="settings-gateway-tab-panel">
          <div className="settings-form">
            <WebSearchSettingsCard
              webSearch={initial.config.webSearch}
              webSearchSecrets={initial.webSearchSecrets}
              hostedSearchProviders={initial.hostedSearchProviders}
              hostedSearchModels={hostedSearchModels}
            />
            <VoiceSttSettingsCard
              voiceStt={initial.config.voiceStt}
              voiceSttSecret={initial.voiceSttSecret}
              sttProviders={initial.voiceSttProviders ?? []}
            />
          </div>
        </TabsContent>
      </Tabs>
    </div>
  );
}
