/**
 * @file 提供统一的扩展模型提供方设置卡片（合并 Magpie 与自定义 Provider 接入点，弹窗配置与一键预设）。
 * @implementation 将 Magpie 收敛为标准列表行，通过共享 Dialog、厂商预设与可折叠高级选项管理多 ProviderEndpoint，全部操作即时保存。
 * @updated 2026-12-01T03:55:00-06:00
 */
import { useId, useRef, useState, type FormEvent } from 'react';
import { ChevronDown, ChevronRight, Pencil, Plus, Trash2 } from 'lucide-react';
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
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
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
  idTouched: boolean;
  name: string;
  enabled: boolean;
  protocol: ProviderProtocol;
  baseUrl: string;
  authScheme: ProviderAuthScheme;
  apiKey: string;
  clearApiKey: boolean;
  apiKeyEnv: string;
  discovery: ProviderDiscoveryMode;
  modelsText: string;
}

type PresetKey =
  'gemini' | 'openai' | 'deepseek' | 'zhipu' | 'openrouter' | 'litellm' | 'anthropic';

function slugifyProviderId(name: string): string {
  const slug = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/gu, '-')
    .replace(/^-+|-+$/gu, '')
    .slice(0, 48);
  return slug === 'magpie' ? 'magpie-custom' : slug;
}

function draftFromPreset(preset: PresetKey): ProviderDraft {
  if (preset === 'gemini') {
    return {
      id: 'gemini',
      idTouched: false,
      name: 'Google Gemini',
      enabled: true,
      protocol: 'google-gemini',
      baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
      authScheme: 'x-api-key',
      apiKey: '',
      clearApiKey: false,
      apiKeyEnv: 'GEMINI_API_KEY',
      discovery: 'google-models',
      modelsText: '',
    };
  }
  if (preset === 'deepseek') {
    return {
      id: 'deepseek',
      idTouched: false,
      name: 'DeepSeek',
      enabled: true,
      protocol: 'deepseek',
      baseUrl: 'https://api.deepseek.com',
      authScheme: 'bearer',
      apiKey: '',
      clearApiKey: false,
      apiKeyEnv: 'DEEPSEEK_API_KEY',
      discovery: 'static',
      modelsText: 'deepseek-flash, deepseek-v4-pro',
    };
  }
  if (preset === 'zhipu') {
    return {
      id: 'zhipu',
      idTouched: false,
      name: '智谱 GLM',
      enabled: true,
      protocol: 'anthropic-messages',
      baseUrl: 'https://open.bigmodel.cn/api/anthropic',
      authScheme: 'x-api-key',
      apiKey: '',
      clearApiKey: false,
      apiKeyEnv: 'ZHIPU_API_KEY',
      discovery: 'static',
      modelsText: 'glm-5.4, glm-5.3',
    };
  }
  if (preset === 'openrouter') {
    return {
      id: 'openrouter',
      idTouched: false,
      name: 'OpenRouter',
      enabled: true,
      protocol: 'anthropic-messages',
      baseUrl: 'https://openrouter.ai/api',
      authScheme: 'bearer',
      apiKey: '',
      clearApiKey: false,
      apiKeyEnv: 'OPENROUTER_API_KEY',
      discovery: 'openai-models',
      modelsText: '',
    };
  }
  if (preset === 'litellm') {
    return {
      id: 'litellm',
      idTouched: false,
      name: 'LiteLLM',
      enabled: true,
      protocol: 'anthropic-messages',
      baseUrl: 'http://127.0.0.1:4000',
      authScheme: 'bearer',
      apiKey: '',
      clearApiKey: false,
      apiKeyEnv: 'LITELLM_API_KEY',
      discovery: 'openai-models',
      modelsText: '',
    };
  }
  if (preset === 'anthropic') {
    return {
      id: 'anthropic-custom',
      idTouched: false,
      name: 'Anthropic',
      enabled: true,
      protocol: 'anthropic-messages',
      baseUrl: 'https://api.anthropic.com',
      authScheme: 'x-api-key',
      apiKey: '',
      clearApiKey: false,
      apiKeyEnv: 'ANTHROPIC_API_KEY',
      discovery: 'openai-models',
      modelsText: '',
    };
  }
  return {
    id: 'openai',
    idTouched: false,
    name: 'OpenAI',
    enabled: true,
    protocol: 'openai-responses',
    baseUrl: 'https://api.openai.com/v1',
    authScheme: 'bearer',
    apiKey: '',
    clearApiKey: false,
    apiKeyEnv: 'OPENAI_API_KEY',
    discovery: 'openai-models',
    modelsText: '',
  };
}

function draftFromProvider(provider: ProviderEndpoint): ProviderDraft {
  return {
    id: provider.id,
    idTouched: true,
    name: provider.name,
    enabled: provider.enabled,
    protocol: provider.protocol,
    baseUrl: provider.baseUrl,
    authScheme: provider.authScheme,
    apiKey: '',
    clearApiKey: false,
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
  magpieEnabled,
  magpieUnavailable,
  providers,
  providerSecrets,
  discovery,
}: {
  magpieEnabled: boolean;
  magpieUnavailable: boolean;
  providers: readonly ProviderEndpoint[];
  providerSecrets?: Readonly<Record<string, boolean>>;
  discovery?: DiscoveryMap;
}) {
  const { t } = useUiTranslation('inspector');
  const id = useId();
  const magpieMutation = useUpdateAppConfig();
  const providerMutation = useUpdateAppConfig();
  const magpieLock = useRef(false);
  const providerLock = useRef(false);
  const [editingId, setEditingId] = useState<string | '__new__' | null>(null);
  const [draft, setDraft] = useState<ProviderDraft>(() => draftFromPreset('deepseek'));
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [validationError, setValidationError] = useState('');

  async function toggleMagpie(enabled: boolean) {
    if (magpieLock.current) return;
    magpieLock.current = true;
    try {
      await magpieMutation.mutateAsync({ magpieEnabled: enabled });
    } catch {
      // Keep the switch on its last saved value and show the mutation error.
    } finally {
      magpieLock.current = false;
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
    const resolvedId = (
      draft.idTouched ? draft.id : slugifyProviderId(draft.name) || draft.id
    ).trim();
    const candidate = {
      id: resolvedId,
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
    const trimmedKey = draft.apiKey.trim();
    const secretUpdates: Record<string, string | null> = {};
    if (parsed.data.authScheme === 'none' || draft.clearApiKey) {
      secretUpdates[parsed.data.id] = null;
    } else if (trimmedKey) {
      secretUpdates[parsed.data.id] = trimmedKey;
    }
    const ok = await saveProviders(next, secretUpdates);
    if (ok) setEditingId(null);
  }

  const busy = providerMutation.isPending || magpieMutation.isPending;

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
            disabled={magpieMutation.isPending}
            aria-label={t('settings.magpieEnable')}
            aria-describedby={`${id}-magpie-help`}
            onCheckedChange={(checked) => void toggleMagpie(checked)}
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
                    {provider.protocol === 'deepseek'
                      ? t('settings.providerProtocolDeepSeek')
                      : provider.protocol === 'google-gemini'
                        ? t('settings.providerProtocolGoogleGemini')
                        : provider.protocol === 'openai-responses'
                          ? t('settings.providerProtocolOpenAIResponses')
                          : provider.protocol === 'openai-chat'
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

      {magpieMutation.error ? (
        <p className="settings-error" role="alert">
          {errorMessage(magpieMutation.error)}
        </p>
      ) : providerMutation.error ? (
        <p className="settings-error" role="alert">
          {errorMessage(providerMutation.error)}
        </p>
      ) : magpieMutation.isPending ? (
        <p className="settings-help" role="status">
          {t('settings.magpieSaving')}
        </p>
      ) : providerMutation.isPending ? (
        <p className="settings-help" role="status">
          {t('settings.providersSaving')}
        </p>
      ) : null}

      <Dialog
        open={editingId !== null}
        onOpenChange={(open) => (!open ? closeDialog() : undefined)}
      >
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>
              {editingId === '__new__'
                ? t('settings.providersAdd')
                : t('settings.providerDialogEditTitle')}
            </DialogTitle>
            <DialogDescription>{t('settings.providerDialogHint')}</DialogDescription>
          </DialogHeader>

          {editingId === '__new__' ? (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-xs text-muted-foreground">
                {t('settings.providerPresetsLabel')}
              </span>
              {(
                [
                  ['gemini', t('settings.providerPresetGemini')],
                  ['openai', t('settings.providerPresetOpenAI')],
                  ['deepseek', 'DeepSeek'],
                  ['zhipu', t('settings.providerPresetZhipu')],
                  ['openrouter', t('settings.providerPresetOpenRouter')],
                  ['litellm', 'LiteLLM'],
                  ['anthropic', t('settings.providerPresetAnthropic')],
                ] as const
              ).map(([presetKey, label]) => (
                <Button
                  key={presetKey}
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    setValidationError('');
                    setDraft(draftFromPreset(presetKey));
                  }}
                >
                  {label}
                </Button>
              ))}
            </div>
          ) : null}

          <form
            className="flex flex-col gap-3"
            onSubmit={(event) => void submitDraft(event)}
            noValidate
          >
            <div className="flex flex-col gap-1.5">
              <label className="text-sm font-medium" htmlFor={`${id}-provider-name`}>
                {t('settings.providerName')}
              </label>
              <Input
                id={`${id}-provider-name`}
                className="field"
                value={draft.name}
                onChange={(event) => {
                  const name = event.target.value;
                  setDraft({
                    ...draft,
                    name,
                    ...(editingId === '__new__' && !draft.idTouched
                      ? { id: slugifyProviderId(name) }
                      : {}),
                  });
                }}
                placeholder={t('settings.providerNamePlaceholder')}
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <label className="text-sm font-medium" htmlFor={`${id}-provider-url`}>
                {t('settings.providerBaseUrl')}
              </label>
              <Input
                id={`${id}-provider-url`}
                className="field"
                type="url"
                value={draft.baseUrl}
                onChange={(event) => setDraft({ ...draft, baseUrl: event.target.value })}
                placeholder={t('settings.providerBaseUrlPlaceholder')}
                autoComplete="off"
                spellCheck={false}
              />
              <p className="text-xs text-muted-foreground">{t('settings.providerBaseUrlHint')}</p>
            </div>

            {draft.authScheme !== 'none' ? (
              <div className="flex flex-col gap-1.5">
                <div className="flex items-center justify-between gap-2">
                  <label className="text-sm font-medium" htmlFor={`${id}-provider-key`}>
                    {t('settings.providerApiKey')}
                  </label>
                  {editingId !== '__new__' && editingId !== null && providerSecrets?.[editingId] ? (
                    <div className="flex items-center gap-1.5">
                      {!draft.clearApiKey ? (
                        <Badge variant="secondary">{t('settings.providerApiKeySavedBadge')}</Badge>
                      ) : null}
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        className="h-6 px-2 text-xs"
                        onClick={() =>
                          setDraft({
                            ...draft,
                            clearApiKey: !draft.clearApiKey,
                            apiKey: '',
                          })
                        }
                      >
                        {draft.clearApiKey
                          ? t('settings.providerApiKeyUndoClear')
                          : t('settings.providerApiKeyClear')}
                      </Button>
                    </div>
                  ) : null}
                </div>
                <Input
                  id={`${id}-provider-key`}
                  className="field"
                  type="password"
                  disabled={draft.clearApiKey}
                  value={draft.apiKey}
                  onChange={(event) =>
                    setDraft({ ...draft, apiKey: event.target.value, clearApiKey: false })
                  }
                  placeholder={
                    editingId !== '__new__' &&
                    editingId !== null &&
                    providerSecrets?.[editingId] &&
                    !draft.clearApiKey
                      ? t('settings.providerApiKeyKeepPlaceholder')
                      : t('settings.providerApiKeyPlaceholder')
                  }
                  autoComplete="new-password"
                  spellCheck={false}
                />
                <p className="text-xs text-muted-foreground">
                  {draft.clearApiKey
                    ? t('settings.providerApiKeyClearingHint')
                    : t('settings.providerApiKeyHint')}
                </p>
              </div>
            ) : null}

            {draft.discovery === 'static' ? (
              <div className="flex flex-col gap-1.5">
                <label className="text-sm font-medium" htmlFor={`${id}-provider-models`}>
                  {t('settings.providerModels')}
                </label>
                <Input
                  id={`${id}-provider-models`}
                  className="field"
                  value={draft.modelsText}
                  onChange={(event) => setDraft({ ...draft, modelsText: event.target.value })}
                  placeholder={t('settings.providerModelsPlaceholder')}
                  autoComplete="off"
                  spellCheck={false}
                />
                <p className="text-xs text-muted-foreground">{t('settings.providerModelsHint')}</p>
              </div>
            ) : null}

            <div className="border-t border-border pt-2">
              <Button
                type="button"
                size="sm"
                variant="ghost"
                className="px-0"
                onClick={() => setAdvancedOpen((open) => !open)}
              >
                {advancedOpen ? (
                  <ChevronDown data-icon="inline-start" aria-hidden="true" />
                ) : (
                  <ChevronRight data-icon="inline-start" aria-hidden="true" />
                )}
                {t('settings.providerAdvancedToggle')}
              </Button>

              {advancedOpen ? (
                <div className="mt-2 flex flex-col gap-3">
                  <div className="flex flex-col gap-1.5">
                    <label className="text-sm font-medium" htmlFor={`${id}-provider-id`}>
                      {t('settings.providerId')}
                    </label>
                    <Input
                      id={`${id}-provider-id`}
                      className="field"
                      disabled={editingId !== '__new__' || providerMutation.isPending}
                      value={draft.id}
                      onChange={(event) =>
                        setDraft({ ...draft, id: event.target.value, idTouched: true })
                      }
                      placeholder={t('settings.providerIdPlaceholder')}
                      autoComplete="off"
                      spellCheck={false}
                    />
                    <p className="text-xs text-muted-foreground">{t('settings.providerIdHint')}</p>
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div className="flex flex-col gap-1.5">
                      <label className="text-sm font-medium" htmlFor={`${id}-provider-protocol`}>
                        {t('settings.providerProtocol')}
                      </label>
                      <Select
                        value={draft.protocol}
                        onValueChange={(value) =>
                          setDraft({ ...draft, protocol: value as ProviderProtocol })
                        }
                      >
                        <SelectTrigger id={`${id}-provider-protocol`} className="w-full min-w-0">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent position="popper" align="end">
                          <SelectGroup>
                            <SelectItem value="anthropic-messages">
                              {t('settings.providerProtocolAnthropic')}
                            </SelectItem>
                            <SelectItem value="deepseek">
                              {t('settings.providerProtocolDeepSeek')}
                            </SelectItem>
                            <SelectItem value="google-gemini">
                              {t('settings.providerProtocolGoogleGemini')}
                            </SelectItem>
                            <SelectItem value="openai-responses">
                              {t('settings.providerProtocolOpenAIResponses')}
                            </SelectItem>
                            <SelectItem value="openai-chat">
                              {t('settings.providerProtocolOpenAI')}
                            </SelectItem>
                          </SelectGroup>
                        </SelectContent>
                      </Select>
                    </div>

                    <div className="flex flex-col gap-1.5">
                      <label className="text-sm font-medium" htmlFor={`${id}-provider-auth`}>
                        {t('settings.providerAuth')}
                      </label>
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
                            <SelectItem value="bearer">
                              {t('settings.providerAuthBearer')}
                            </SelectItem>
                            <SelectItem value="x-api-key">
                              {t('settings.providerAuthApiKey')}
                            </SelectItem>
                            <SelectItem value="none">{t('settings.providerAuthNone')}</SelectItem>
                          </SelectGroup>
                        </SelectContent>
                      </Select>
                    </div>
                  </div>

                  {draft.authScheme !== 'none' ? (
                    <div className="flex flex-col gap-1.5">
                      <label className="text-sm font-medium" htmlFor={`${id}-provider-env`}>
                        {t('settings.providerApiKeyEnv')}
                      </label>
                      <Input
                        id={`${id}-provider-env`}
                        className="field"
                        value={draft.apiKeyEnv}
                        onChange={(event) => setDraft({ ...draft, apiKeyEnv: event.target.value })}
                        placeholder={t('settings.providerApiKeyEnvPlaceholder')}
                        autoComplete="off"
                        spellCheck={false}
                      />
                      <p className="text-xs text-muted-foreground">
                        {t('settings.providerApiKeyEnvHint')}
                      </p>
                    </div>
                  ) : null}

                  <div className="flex flex-col gap-1.5">
                    <label className="text-sm font-medium" htmlFor={`${id}-provider-discovery`}>
                      {t('settings.providerDiscovery')}
                    </label>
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
                          <SelectItem value="google-models">
                            {t('settings.providerDiscoveryGoogle')}
                          </SelectItem>
                          <SelectItem value="shunt-routes">
                            {t('settings.providerDiscoveryShunt')}
                          </SelectItem>
                          <SelectItem value="static">
                            {t('settings.providerDiscoveryStatic')}
                          </SelectItem>
                        </SelectGroup>
                      </SelectContent>
                    </Select>
                  </div>
                </div>
              ) : null}
            </div>

            {validationError ? (
              <p className="settings-error" role="alert">
                {validationError}
              </p>
            ) : null}

            <DialogFooter>
              <Button type="button" size="sm" variant="ghost" onClick={closeDialog}>
                {t('settings.providersCancel')}
              </Button>
              <Button type="submit" size="sm" disabled={providerMutation.isPending}>
                {t('settings.providersSave')}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </fieldset>
  );
}
