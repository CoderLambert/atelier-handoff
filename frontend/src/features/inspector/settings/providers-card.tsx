/**
 * @file 提供统一的扩展模型提供方设置卡片（合并 Magpie 与自定义 Provider 接入点，弹窗配置与一键预设）。
 * @implementation 将 Magpie 收敛为标准列表行，委托 ProviderEditorDialog 与校验辅助模块管理多 ProviderEndpoint，全部操作即时保存。
 * @updated 2026-12-04T06:28:00Z
 */
import { useId, useRef, useState, type FormEvent } from 'react';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import type { GatewayModelCatalog, ProviderEndpoint } from '@shared/types';
import { Badge } from '@components/ui/badge';
import { Button } from '@components/ui/button';
import { Switch } from '@components/ui/switch';
import { useUiTranslation } from '@/i18n';
import { useUpdateAppConfig } from '@/use-query/settings/use-update-app-config';
import { errorMessage } from '../shared';
import { draftFromPreset, draftFromProvider, type ProviderDraft } from '../provider-presets';
import { ProviderEditorDialog } from './provider-dialog';
import { providerProtocolLabelKey, validateProviderDraft } from './provider-draft-helpers';

type DiscoveryMap = NonNullable<GatewayModelCatalog['discovery']['providers']>;

export function ProvidersSettingsCard({
  shuntEnabled,
  magpieEnabled,
  magpieUnavailable,
  providers,
  providerSecrets,
  discovery,
}: {
  shuntEnabled: boolean;
  magpieEnabled: boolean;
  magpieUnavailable: boolean;
  providers: readonly ProviderEndpoint[];
  providerSecrets?: Readonly<Record<string, boolean>>;
  discovery?: DiscoveryMap;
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

        {providers.map((provider) => {
          const status = discovery?.[provider.id];
          return (
            <div
              key={provider.id}
              className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-background/60 px-3 py-2.5"
            >
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <strong className="truncate text-sm">{provider.name}</strong>
                  <Badge variant="outline">{provider.id}</Badge>
                  <Badge variant="secondary">
                    {t(providerProtocolLabelKey(provider.protocol))}
                  </Badge>
                  {status && status.status !== 'skipped' ? (
                    <Badge variant={status.status === 'ready' ? 'secondary' : 'outline'}>
                      {status.status === 'ready'
                        ? t('settings.providerStatusReady', { count: status.modelCount })
                        : status.status === 'partial'
                          ? t('settings.providerStatusPartial', { count: status.modelCount })
                          : t('settings.providerStatusUnavailable')}
                    </Badge>
                  ) : null}
                </div>
                <p className="mt-0.5 truncate text-xs text-muted-foreground">
                  {provider.baseUrl}
                  {providerSecrets?.[provider.id]
                    ? ` · ${t('settings.providerApiKeySavedBadge')}`
                    : provider.apiKeyEnv
                      ? ` · $${provider.apiKeyEnv}`
                      : ''}
                </p>
              </div>
              <div className="flex items-center gap-1.5">
                <Switch
                  className="settings-switch"
                  checked={provider.enabled}
                  disabled={providerMutation.isPending}
                  aria-label={t('settings.providerEnableToggle', { name: provider.name })}
                  onCheckedChange={(checked) => void toggleProviderEnabled(provider.id, checked)}
                />
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  disabled={providerMutation.isPending}
                  onClick={() => startEdit(provider)}
                >
                  <Pencil data-icon="inline-start" aria-hidden="true" />
                  {t('settings.providersEdit')}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  disabled={providerMutation.isPending}
                  onClick={() => void removeProvider(provider.id)}
                >
                  <Trash2 data-icon="inline-start" aria-hidden="true" />
                  {t('settings.providersRemove')}
                </Button>
              </div>
            </div>
          );
        })}
      </div>

      {flagMutation.error ? (
        <p className="settings-error" role="alert">
          {errorMessage(flagMutation.error)}
        </p>
      ) : providerMutation.error ? (
        <p className="settings-error" role="alert">
          {errorMessage(providerMutation.error)}
        </p>
      ) : flagMutation.isPending ? (
        <p className="settings-help" role="status">
          {t('settings.providersSaving')}
        </p>
      ) : providerMutation.isPending ? (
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
        onDraftChange={setDraft}
        onToggleAdvanced={() => setAdvancedOpen((open) => !open)}
        onClearValidationError={() => setValidationError('')}
        onClose={closeDialog}
        onSubmit={(event) => void submitDraft(event)}
      />
    </fieldset>
  );
}
