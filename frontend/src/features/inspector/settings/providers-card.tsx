/**
 * @file 提供统一的扩展模型提供方设置卡片（合并 Magpie 与自定义 Provider 接入点，弹窗配置与一键预设）。
 * @implementation 将 Magpie 收敛为标准列表行，委托 ProviderEditorDialog 与校验辅助模块管理多 ProviderEndpoint（含快速/子代理模型档位展示与候选提示），全部操作即时保存。
 * @updated 2026-12-14T15:10:00+08:00
 */
import { useId, useRef, useState, type FormEvent } from 'react';
import { Plus } from 'lucide-react';
import type { GatewayModelCatalog, ProviderEndpoint } from '@shared/types';
import { Badge } from '@components/ui/badge';
import { Button } from '@components/ui/button';
import { Switch } from '@components/ui/switch';
import { useUiTranslation } from '@/i18n';
import { useUpdateAppConfig } from '@/use-query/settings/use-update-app-config';
import { errorMessage } from '../shared';
import { draftFromPreset, draftFromProvider, type ProviderDraft } from '../provider-presets';
import { ProviderEditorDialog } from './provider-dialog';
import { collectProviderModelSuggestions, validateProviderDraft } from './provider-draft-helpers';
import { ProviderEndpointRow } from './provider-row';

type DiscoveryMap = NonNullable<GatewayModelCatalog['discovery']['providers']>;

export function ProvidersSettingsCard({
  shuntEnabled,
  magpieEnabled,
  magpieUnavailable,
  providers,
  providerSecrets,
  discovery,
  catalogModels,
}: {
  shuntEnabled: boolean;
  magpieEnabled: boolean;
  magpieUnavailable: boolean;
  providers: readonly ProviderEndpoint[];
  providerSecrets?: Readonly<Record<string, boolean>>;
  discovery?: DiscoveryMap;
  catalogModels?: readonly { id: string }[];
}) {
  const { t } = useUiTranslation('inspector');
  const id = useId();
  const flagMutation = useUpdateAppConfig();
  const providerMutation = useUpdateAppConfig();
  const flagLock = useRef(false);
  const providerLock = useRef(false);
  const [editingId, setEditingId] = useState<string | '__new__' | null>(null);
  const [draft, setDraft] = useState<ProviderDraft>(() => draftFromPreset('deepseek'));
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [validationError, setValidationError] = useState('');

  async function toggleFlag(key: 'shuntEnabled' | 'magpieEnabled', enabled: boolean) {
    if (flagLock.current) return;
    flagLock.current = true;
    try {
      await flagMutation.mutateAsync({ [key]: enabled });
    } catch {
      // Keep the switch on its last saved value and show the mutation error.
    } finally {
      flagLock.current = false;
    }
  }

  async function saveProviders(
    next: ProviderEndpoint[],
    secretUpdates?: Record<string, string | null>,
  ): Promise<boolean> {
    if (providerLock.current) return false;
    providerLock.current = true;
    try {
      await providerMutation.mutateAsync({
        providers: next,
        ...(secretUpdates && Object.keys(secretUpdates).length > 0
          ? { providerSecrets: secretUpdates }
          : {}),
      });
      return true;
    } catch {
      return false;
    } finally {
      providerLock.current = false;
    }
  }

  function startCreate() {
    setValidationError('');
    setAdvancedOpen(false);
    setDraft(draftFromPreset('deepseek'));
    setEditingId('__new__');
  }

  function startEdit(provider: ProviderEndpoint) {
    setValidationError('');
    setAdvancedOpen(false);
    setDraft(draftFromProvider(provider));
    setEditingId(provider.id);
  }

  function closeDialog() {
    setValidationError('');
    setEditingId(null);
  }

  async function toggleProviderEnabled(providerId: string, enabled: boolean) {
    const next = providers.map((entry) =>
      entry.id === providerId ? { ...entry, enabled } : entry,
    );
    await saveProviders(next);
  }

  async function removeProvider(providerId: string) {
    const next = providers.filter((entry) => entry.id !== providerId);
    const ok = await saveProviders(next);
    if (ok && editingId === providerId) setEditingId(null);
  }

  async function submitDraft(event: FormEvent) {
    event.preventDefault();
    setValidationError('');
    const result = validateProviderDraft(draft, providers, editingId);
    if (!result.ok) {
      setValidationError(
        result.errorKey === 'settings.providerDuplicateId'
          ? t('settings.providerDuplicateId', { id: result.duplicateId })
          : t('settings.providerInvalid'),
      );
      return;
    }
    const next =
      editingId === '__new__'
        ? [...providers, result.endpoint]
        : providers.map((entry) => (entry.id === editingId ? result.endpoint : entry));
    const ok = await saveProviders(next, result.secretUpdates);
    if (ok) setEditingId(null);
  }

  const busy = providerMutation.isPending || flagMutation.isPending;
  const activeError = flagMutation.error ?? providerMutation.error;
  const modelSuggestions = collectProviderModelSuggestions(
    draft.id,
    draft.modelsText,
    catalogModels,
  );

  return (
    <fieldset className="settings-form-section" disabled={busy}>
      <legend>{t('settings.providersTitle')}</legend>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <p className="settings-section-description m-0 flex-1">{t('settings.providersHint')}</p>
        <Button type="button" size="sm" variant="outline" onClick={startCreate}>
          <Plus data-icon="inline-start" aria-hidden="true" />
          {t('settings.providersAdd')}
        </Button>
      </div>

      <div className="mt-3 flex flex-col gap-2">
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-background/60 px-3 py-2.5">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <strong className="text-sm">{t('settings.providerShuntName')}</strong>
              <Badge variant="outline">{t('settings.providerPrimaryGatewayBadge')}</Badge>
            </div>
            <p id={`${id}-shunt-help`} className="mt-0.5 text-xs text-muted-foreground">
              {t('settings.shuntHint')}
            </p>
          </div>
          <Switch
            id={`${id}-shunt`}
            className="settings-switch"
            checked={shuntEnabled}
            disabled={flagMutation.isPending}
            aria-label={t('settings.shuntEnable')}
            aria-describedby={`${id}-shunt-help`}
            onCheckedChange={(checked) => void toggleFlag('shuntEnabled', checked)}
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-background/60 px-3 py-2.5">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <strong className="text-sm">{t('settings.providerMagpieName')}</strong>
              <Badge variant="outline">{t('settings.providerLocalProxyBadge')}</Badge>
              {magpieEnabled && magpieUnavailable ? (
                <Badge variant="outline">{t('settings.providerStatusUnavailable')}</Badge>
              ) : null}
            </div>
            <p id={`${id}-magpie-help`} className="mt-0.5 text-xs text-muted-foreground">
              {t('settings.magpieHint')}
            </p>
          </div>
          <Switch
            id={`${id}-magpie`}
            className="settings-switch"
            checked={magpieEnabled}
            disabled={flagMutation.isPending}
            aria-label={t('settings.magpieEnable')}
            aria-describedby={`${id}-magpie-help`}
            onCheckedChange={(checked) => void toggleFlag('magpieEnabled', checked)}
          />
        </div>

        {providers.map((provider) => (
          <ProviderEndpointRow
            key={provider.id}
            provider={provider}
            status={discovery?.[provider.id]}
            hasSavedSecret={Boolean(providerSecrets?.[provider.id])}
            disabled={providerMutation.isPending}
            onToggleEnabled={(checked) => void toggleProviderEnabled(provider.id, checked)}
            onEdit={() => startEdit(provider)}
            onRemove={() => void removeProvider(provider.id)}
          />
        ))}
      </div>

      {activeError ? (
        <p className="settings-error" role="alert">
          {errorMessage(activeError)}
        </p>
      ) : busy ? (
        <p className="settings-help" role="status">
          {t('settings.providersSaving')}
        </p>
      ) : null}

      <ProviderEditorDialog
        id={id}
        editingId={editingId}
        draft={draft}
        advancedOpen={advancedOpen}
        validationError={validationError}
        isSaving={providerMutation.isPending}
        providerSecrets={providerSecrets}
        modelSuggestions={modelSuggestions}
        onDraftChange={setDraft}
        onToggleAdvanced={() => setAdvancedOpen((open) => !open)}
        onClearValidationError={() => setValidationError('')}
        onClose={closeDialog}
        onSubmit={(event) => void submitDraft(event)}
      />
    </fieldset>
  );
}
