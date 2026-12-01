/**
 * @file 提供多 ProviderEndpoint（如 LiteLLM、直连厂商、自定义网关）的独立设置卡片组件。
 * @implementation 复用工作台共享表单控件实现增删改启停与即时保存，使用 providerEndpointSchema 校验外网 HTTPS 与环境变量密钥名。
 * @updated 2026-12-01T00:28:00-06:00
 */
import { useId, useRef, useState, type FormEvent } from 'react';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import {
  providerEndpointSchema,
  type GatewayModelCatalog,
  type ProviderAuthScheme,
  type ProviderDiscoveryMode,
  type ProviderEndpoint,
  type ProviderProtocol,
} from '@shared/types';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { useUiTranslation } from '@/i18n';
import { useUpdateAppConfig } from '@/use-query/settings/use-update-app-config';
import { errorMessage } from './shared';

type DiscoveryMap = NonNullable<GatewayModelCatalog['discovery']['providers']>;

interface ProviderDraft {
  id: string;
  name: string;
  enabled: boolean;
  protocol: ProviderProtocol;
  baseUrl: string;
  authScheme: ProviderAuthScheme;
  apiKeyEnv: string;
  discovery: ProviderDiscoveryMode;
  modelsText: string;
}

function emptyDraft(): ProviderDraft {
  return {
    id: '',
    name: '',
    enabled: true,
    protocol: 'openai-chat',
    baseUrl: '',
    authScheme: 'bearer',
    apiKeyEnv: '',
    discovery: 'openai-models',
    modelsText: '',
  };
}

function draftFromProvider(provider: ProviderEndpoint): ProviderDraft {
  return {
    id: provider.id,
    name: provider.name,
    enabled: provider.enabled,
    protocol: provider.protocol,
    baseUrl: provider.baseUrl,
    authScheme: provider.authScheme,
    apiKeyEnv: provider.apiKeyEnv ?? '',
    discovery: provider.discovery,
    modelsText: (provider.models ?? []).join(', '),
  };
}

function parseStaticModels(text: string): string[] | undefined {
  const items = text
    .split(/[\s,]+/u)
    .map((item) => item.trim())
    .filter(Boolean);
  return items.length ? [...new Set(items)] : undefined;
}

export function ProvidersSettingsCard({
  providers,
  discovery,
}: {
  providers: readonly ProviderEndpoint[];
  discovery?: DiscoveryMap;
}) {
  const { t } = useUiTranslation('inspector');
  const id = useId();
  const mutation = useUpdateAppConfig();
  const lock = useRef(false);
  const [editingId, setEditingId] = useState<string | '__new__' | null>(null);
  const [draft, setDraft] = useState<ProviderDraft>(emptyDraft);
  const [validationError, setValidationError] = useState('');

  async function saveProviders(next: ProviderEndpoint[]): Promise<boolean> {
    if (lock.current) return false;
    lock.current = true;
    try {
      await mutation.mutateAsync({ providers: next });
      return true;
    } catch {
      return false;
    } finally {
      lock.current = false;
    }
  }

  function startCreate() {
    setValidationError('');
    setDraft(emptyDraft());
    setEditingId('__new__');
  }

  function startEdit(provider: ProviderEndpoint) {
    setValidationError('');
    setDraft(draftFromProvider(provider));
    setEditingId(provider.id);
  }

  function cancelEdit() {
    setValidationError('');
    setEditingId(null);
  }

  async function toggleEnabled(providerId: string, enabled: boolean) {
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
    const candidate = {
      id: draft.id.trim(),
      name: draft.name.trim(),
      enabled: draft.enabled,
      protocol: draft.protocol,
      baseUrl: draft.baseUrl.trim(),
      authScheme: draft.authScheme,
      ...(draft.authScheme !== 'none' && draft.apiKeyEnv.trim()
        ? { apiKeyEnv: draft.apiKeyEnv.trim() }
        : {}),
      discovery: draft.discovery,
      ...(draft.discovery === 'static' ? { models: parseStaticModels(draft.modelsText) } : {}),
    };
    const parsed = providerEndpointSchema.safeParse(candidate);
    if (!parsed.success) {
      setValidationError(t('settings.providerInvalid'));
      return;
    }
    const isDuplicate = providers.some(
      (entry) => entry.id === parsed.data.id && entry.id !== editingId,
    );
    if (isDuplicate) {
      setValidationError(t('settings.providerDuplicateId', { id: parsed.data.id }));
      return;
    }
    const next =
      editingId === '__new__'
        ? [...providers, parsed.data]
        : providers.map((entry) => (entry.id === editingId ? parsed.data : entry));
    const ok = await saveProviders(next);
    if (ok) setEditingId(null);
  }

  return (
    <fieldset className="settings-form-section" disabled={mutation.isPending}>
      <legend>{t('settings.providersTitle')}</legend>
      <p className="settings-section-description">{t('settings.providersHint')}</p>

      {providers.length === 0 && editingId === null ? (
        <p className="settings-help">{t('settings.providersEmpty')}</p>
      ) : null}

      {providers.length > 0 ? (
        <div className="flex flex-col gap-2">
          {providers.map((provider) => {
            const status = discovery?.[provider.id];
            return (
              <div
                key={provider.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-background/60 px-3 py-2"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <strong className="truncate text-sm">{provider.name}</strong>
                    <Badge variant="outline">{provider.id}</Badge>
                    <Badge variant="secondary">
                      {provider.protocol === 'openai-chat'
                        ? t('settings.providerProtocolOpenAI')
                        : t('settings.providerProtocolAnthropic')}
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
                    {provider.apiKeyEnv ? ` · $${provider.apiKeyEnv}` : ''}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <Switch
                    className="settings-switch"
                    checked={provider.enabled}
                    disabled={mutation.isPending}
                    aria-label={t('settings.providerEnableToggle', { name: provider.name })}
                    onCheckedChange={(checked) => void toggleEnabled(provider.id, checked)}
                  />
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    disabled={mutation.isPending}
                    onClick={() => startEdit(provider)}
                  >
                    <Pencil data-icon="inline-start" aria-hidden="true" />
                    {t('settings.providersEdit')}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    disabled={mutation.isPending}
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
      ) : null}

      {editingId !== null ? (
        <form
          className="mt-3 flex flex-col gap-3 rounded-lg border border-border bg-background/80 p-3"
          onSubmit={(event) => void submitDraft(event)}
          noValidate
        >
          <div className="settings-field-row">
            <div className="settings-field-copy">
              <label htmlFor={`${id}-provider-id`}>{t('settings.providerId')}</label>
              <p>{t('settings.providerIdHint')}</p>
            </div>
            <Input
              id={`${id}-provider-id`}
              className="field settings-input"
              disabled={editingId !== '__new__' || mutation.isPending}
              value={draft.id}
              onChange={(event) => setDraft({ ...draft, id: event.target.value })}
              placeholder={t('settings.providerIdPlaceholder')}
              autoComplete="off"
              spellCheck={false}
            />
          </div>
          <div className="settings-field-row">
            <div className="settings-field-copy">
              <label htmlFor={`${id}-provider-name`}>{t('settings.providerName')}</label>
            </div>
            <Input
              id={`${id}-provider-name`}
              className="field settings-input"
              value={draft.name}
              onChange={(event) => setDraft({ ...draft, name: event.target.value })}
              placeholder={t('settings.providerNamePlaceholder')}
            />
          </div>
          <div className="settings-field-row">
            <div className="settings-field-copy">
              <label htmlFor={`${id}-provider-protocol`}>{t('settings.providerProtocol')}</label>
            </div>
            <Select
              value={draft.protocol}
              onValueChange={(value) => setDraft({ ...draft, protocol: value as ProviderProtocol })}
            >
              <SelectTrigger id={`${id}-provider-protocol`} className="w-full min-w-0">
                <SelectValue />
              </SelectTrigger>
              <SelectContent position="popper" align="end">
                <SelectGroup>
                  <SelectItem value="anthropic-messages">
                    {t('settings.providerProtocolAnthropic')}
                  </SelectItem>
                  <SelectItem value="openai-chat">
                    {t('settings.providerProtocolOpenAI')}
                  </SelectItem>
                </SelectGroup>
              </SelectContent>
            </Select>
          </div>
          <div className="settings-field-row">
            <div className="settings-field-copy">
              <label htmlFor={`${id}-provider-url`}>{t('settings.providerBaseUrl')}</label>
              <p>{t('settings.providerBaseUrlHint')}</p>
            </div>
            <Input
              id={`${id}-provider-url`}
              className="field settings-input"
              type="url"
              value={draft.baseUrl}
              onChange={(event) => setDraft({ ...draft, baseUrl: event.target.value })}
              placeholder={t('settings.providerBaseUrlPlaceholder')}
              autoComplete="off"
              spellCheck={false}
            />
          </div>
          <div className="settings-field-row">
            <div className="settings-field-copy">
              <label htmlFor={`${id}-provider-auth`}>{t('settings.providerAuth')}</label>
            </div>
            <Select
              value={draft.authScheme}
              onValueChange={(value) =>
                setDraft({ ...draft, authScheme: value as ProviderAuthScheme })
              }
            >
              <SelectTrigger id={`${id}-provider-auth`} className="w-full min-w-0">
                <SelectValue />
              </SelectTrigger>
              <SelectContent position="popper" align="end">
                <SelectGroup>
                  <SelectItem value="bearer">{t('settings.providerAuthBearer')}</SelectItem>
                  <SelectItem value="x-api-key">{t('settings.providerAuthApiKey')}</SelectItem>
                  <SelectItem value="none">{t('settings.providerAuthNone')}</SelectItem>
                </SelectGroup>
              </SelectContent>
            </Select>
          </div>
          {draft.authScheme !== 'none' ? (
            <div className="settings-field-row">
              <div className="settings-field-copy">
                <label htmlFor={`${id}-provider-env`}>{t('settings.providerApiKeyEnv')}</label>
                <p>{t('settings.providerApiKeyEnvHint')}</p>
              </div>
              <Input
                id={`${id}-provider-env`}
                className="field settings-input"
                value={draft.apiKeyEnv}
                onChange={(event) => setDraft({ ...draft, apiKeyEnv: event.target.value })}
                placeholder={t('settings.providerApiKeyEnvPlaceholder')}
                autoComplete="off"
                spellCheck={false}
              />
            </div>
          ) : null}
          <div className="settings-field-row">
            <div className="settings-field-copy">
              <label htmlFor={`${id}-provider-discovery`}>{t('settings.providerDiscovery')}</label>
            </div>
            <Select
              value={draft.discovery}
              onValueChange={(value) =>
                setDraft({ ...draft, discovery: value as ProviderDiscoveryMode })
              }
            >
              <SelectTrigger id={`${id}-provider-discovery`} className="w-full min-w-0">
                <SelectValue />
              </SelectTrigger>
              <SelectContent position="popper" align="end">
                <SelectGroup>
                  <SelectItem value="openai-models">
                    {t('settings.providerDiscoveryOpenAI')}
                  </SelectItem>
                  <SelectItem value="shunt-routes">
                    {t('settings.providerDiscoveryShunt')}
                  </SelectItem>
                  <SelectItem value="static">{t('settings.providerDiscoveryStatic')}</SelectItem>
                </SelectGroup>
              </SelectContent>
            </Select>
          </div>
          {draft.discovery === 'static' ? (
            <div className="settings-field-row">
              <div className="settings-field-copy">
                <label htmlFor={`${id}-provider-models`}>{t('settings.providerModels')}</label>
                <p>{t('settings.providerModelsHint')}</p>
              </div>
              <Input
                id={`${id}-provider-models`}
                className="field settings-input"
                value={draft.modelsText}
                onChange={(event) => setDraft({ ...draft, modelsText: event.target.value })}
                placeholder={t('settings.providerModelsPlaceholder')}
                autoComplete="off"
                spellCheck={false}
              />
            </div>
          ) : null}
          {validationError ? (
            <p className="settings-error" role="alert">
              {validationError}
            </p>
          ) : null}
          <div className="flex items-center justify-end gap-2">
            <Button type="button" size="sm" variant="ghost" onClick={cancelEdit}>
              {t('settings.providersCancel')}
            </Button>
            <Button type="submit" size="sm" disabled={mutation.isPending}>
              {t('settings.providersSave')}
            </Button>
          </div>
        </form>
      ) : (
        <div className="mt-2">
          <Button type="button" size="sm" variant="outline" onClick={startCreate}>
            <Plus data-icon="inline-start" aria-hidden="true" />
            {t('settings.providersAdd')}
          </Button>
        </div>
      )}

      {mutation.isPending ? (
        <p className="settings-help" role="status">
          {t('settings.providersSaving')}
        </p>
      ) : mutation.error ? (
        <p className="settings-error" role="alert">
          {errorMessage(mutation.error)}
        </p>
      ) : null}
    </fieldset>
  );
}
