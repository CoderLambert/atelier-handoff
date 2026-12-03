/**
 * @file 提供设置页「模型与网关」下的通用语音识别（STT）配置卡片。
 * @implementation 支持自动、Google Gemini 与 OpenAI 兼容 Whisper 协议切换，可复用已有模型提供商或配置独立地址、0600 密钥、模型与语言提示，并支持一键测试连接。
 * @updated 2026-12-02T23:56:00-06:00
 */
import { useId, useState, type FormEvent } from 'react';
import { AlertCircle, Check, ChevronDown, ChevronRight, Loader2, Wifi } from 'lucide-react';
import {
  voiceSttConfigSchema,
  type ProviderEndpoint,
  type VoiceSttConfig,
  type VoiceSttProtocol,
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
import { useUiTranslation } from '@/i18n';
import { useTestVoiceStt } from '@/use-query/settings/use-test-voice-stt';
import { useUpdateAppConfig } from '@/use-query/settings/use-update-app-config';
import { errorMessage } from './shared';

const CUSTOM_PROVIDER_VALUE = '__custom__';

export function VoiceSttSettingsCard({
  voiceStt,
  voiceSttSecret,
  providers,
}: {
  voiceStt?: VoiceSttConfig;
  voiceSttSecret?: boolean;
  providers: ProviderEndpoint[];
}) {
  const { t } = useUiTranslation('inspector');
  const id = useId();
  const mutation = useUpdateAppConfig();
  const testMutation = useTestVoiceStt();

  const [protocol, setProtocol] = useState<VoiceSttProtocol>(voiceStt?.protocol ?? 'auto');
  const [providerId, setProviderId] = useState(voiceStt?.providerId ?? CUSTOM_PROVIDER_VALUE);
  const [baseUrl, setBaseUrl] = useState(voiceStt?.baseUrl ?? '');
  const [model, setModel] = useState(voiceStt?.model ?? '');
  const [language, setLanguage] = useState(voiceStt?.language ?? '');
  const [apiKey, setApiKey] = useState('');
  const [clearSecret, setClearSecret] = useState(false);
  const [expanded, setExpanded] = useState(
    () => (voiceStt?.protocol ?? 'auto') !== 'auto' || Boolean(voiceStt?.model || voiceStt?.baseUrl || voiceStt?.providerId),
  );
  const [validationError, setValidationError] = useState('');
  const [savedNotice, setSavedNotice] = useState(false);

  const enabledProviders = providers.filter((p) => p.enabled !== false);
  const showDetails = expanded || protocol !== 'auto';

  function buildValidatedDraft(nextProtocolOverride?: VoiceSttProtocol): {
    voiceStt: VoiceSttConfig;
    voiceSttSecret?: string | null;
  } | null {
    const activeProtocol = nextProtocolOverride ?? protocol;
    const trimmedUrl = baseUrl.trim();
    const trimmedModel = model.trim();
    const trimmedLang = language.trim();
    const linkedProvider = providerId !== CUSTOM_PROVIDER_VALUE ? providerId : undefined;

    const candidate = {
      protocol: activeProtocol,
      ...(linkedProvider ? { providerId: linkedProvider } : {}),
      ...(trimmedUrl ? { baseUrl: trimmedUrl } : {}),
      ...(trimmedModel ? { model: trimmedModel } : {}),
      ...(trimmedLang ? { language: trimmedLang } : {}),
    };
    const parsed = voiceSttConfigSchema.safeParse(candidate);
    if (!parsed.success) {
      setValidationError(t('settings.voiceSttInvalidConfig'));
      return null;
    }

    let secretUpdate: string | null | undefined;
    if (clearSecret) secretUpdate = null;
    else if (apiKey.trim()) secretUpdate = apiKey.trim();

    return {
      voiceStt: parsed.data,
      ...(secretUpdate !== undefined ? { voiceSttSecret: secretUpdate } : {}),
    };
  }

  async function save(event?: FormEvent, nextProtocolOverride?: VoiceSttProtocol) {
    event?.preventDefault();
    setValidationError('');
    setSavedNotice(false);
    const draft = buildValidatedDraft(nextProtocolOverride);
    if (!draft) return;

    try {
      await mutation.mutateAsync({
        voiceStt: draft.voiceStt,
        ...(draft.voiceSttSecret !== undefined ? { voiceSttSecret: draft.voiceSttSecret } : {}),
      });
      setApiKey('');
      setClearSecret(false);
      setSavedNotice(true);
    } catch {
      // Mutation error is rendered below.
    }
  }

  async function runConnectivityTest() {
    setValidationError('');
    const draft = buildValidatedDraft();
    if (!draft) return;
    try {
      await testMutation.mutateAsync(draft);
    } catch {
      // Mutation error is rendered below.
    }
  }

  const testResult = testMutation.data;
  const testTargetLabel = testResult?.protocol
    ? testResult.model
      ? `${testResult.protocol} (${testResult.model})`
      : testResult.protocol
    : protocol;

  return (
    <fieldset className="settings-form-section" disabled={mutation.isPending}>
      <legend>{t('settings.voiceSttTitle')}</legend>
      <p className="settings-section-description m-0">{t('settings.voiceSttHint')}</p>

      <div className="settings-provider-panel">
        <div className="settings-field">
          <div className="settings-web-search-toolbar">
            <div className="settings-web-search-select">
              <label htmlFor={`${id}-protocol`}>{t('settings.voiceSttProtocolLabel')}</label>
              <Select
                value={protocol}
                onValueChange={(value) => {
                  const next = value as VoiceSttProtocol;
                  setProtocol(next);
                  setSavedNotice(false);
                  setValidationError('');
                  testMutation.reset();
                  if (next !== 'auto') setExpanded(true);
                  if (next === 'auto') void save(undefined, next);
                }}
              >
                <SelectTrigger id={`${id}-protocol`} aria-label={t('settings.voiceSttProtocolLabel')}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectGroup>
                    <SelectItem value="auto">{t('settings.voiceSttProtocolAuto')}</SelectItem>
                    <SelectItem value="google-gemini">{t('settings.voiceSttProtocolGemini')}</SelectItem>
                    <SelectItem value="openai-whisper">{t('settings.voiceSttProtocolOpenAi')}</SelectItem>
                  </SelectGroup>
                </SelectContent>
              </Select>
            </div>

            <div className="settings-web-search-actions">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => void runConnectivityTest()}
                disabled={testMutation.isPending || mutation.isPending}
              >
                {testMutation.isPending ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <Wifi className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                {testMutation.isPending ? t('settings.voiceSttTesting') : t('settings.voiceSttTest')}
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                aria-expanded={showDetails}
                onClick={() => setExpanded((prev) => !prev)}
              >
                {showDetails ? (
                  <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                ) : (
                  <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                {showDetails ? t('settings.voiceSttHideDetails') : t('settings.voiceSttShowDetails')}
              </Button>
            </div>
          </div>

          {testResult ? (
            <div
              className={`settings-web-search-status ${testResult.ok ? 'is-ok' : 'is-error'}`}
              role="status"
            >
              {testResult.ok ? (
                <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              ) : (
                <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              )}
              <span>
                {testResult.ok
                  ? t('settings.voiceSttTestOk', {
                      backend: testTargetLabel,
                      ms: testResult.latencyMs,
                    })
                  : t('settings.voiceSttTestFailed', {
                      backend: testTargetLabel,
                      message: testResult.message || t('settings.voiceSttTestUnknownError'),
                    })}
              </span>
            </div>
          ) : null}

          {testMutation.isError ? (
            <p className="settings-error m-0" role="alert">
              {errorMessage(testMutation.error)}
            </p>
          ) : null}
        </div>

        {showDetails ? (
          <form className="settings-web-search-details" onSubmit={(e) => void save(e)}>
            <div className="settings-field">
              <label htmlFor={`${id}-provider`}>{t('settings.voiceSttLinkedProvider')}</label>
              <Select
                value={providerId}
                onValueChange={(value) => {
                  setProviderId(value);
                  setSavedNotice(false);
                }}
              >
                <SelectTrigger id={`${id}-provider`} aria-label={t('settings.voiceSttLinkedProvider')}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectGroup>
                    <SelectItem value={CUSTOM_PROVIDER_VALUE}>
                      {t('settings.voiceSttLinkedProviderNone')}
                    </SelectItem>
                    {enabledProviders.map((item) => (
                      <SelectItem key={item.id} value={item.id}>
                        {item.name} ({item.protocol})
                      </SelectItem>
                    ))}
                  </SelectGroup>
                </SelectContent>
              </Select>
            </div>

            <div className="settings-field">
              <label htmlFor={`${id}-model`}>{t('settings.voiceSttModel')}</label>
              <Input
                id={`${id}-model`}
                value={model}
                onChange={(e) => {
                  setModel(e.target.value);
                  setSavedNotice(false);
                }}
                placeholder={
                  protocol === 'openai-whisper'
                    ? t('settings.voiceSttModelPlaceholderOpenAi')
                    : t('settings.voiceSttModelPlaceholderGemini')
                }
              />
            </div>

            <div className="settings-field">
              <label htmlFor={`${id}-url`}>{t('settings.voiceSttBaseUrl')}</label>
              <Input
                id={`${id}-url`}
                value={baseUrl}
                onChange={(e) => {
                  setBaseUrl(e.target.value);
                  setSavedNotice(false);
                }}
                placeholder={
                  protocol === 'openai-whisper'
                    ? t('settings.voiceSttBaseUrlPlaceholderOpenAi')
                    : t('settings.voiceSttBaseUrlPlaceholderGemini')
                }
              />
              <span className="settings-hint">{t('settings.voiceSttBaseUrlHint')}</span>
            </div>

            <div className="settings-field">
              <div className="settings-provider-secret-header">
                <label htmlFor={`${id}-key`}>{t('settings.voiceSttApiKey')}</label>
                {voiceSttSecret && !clearSecret ? (
                  <Badge variant="secondary">{t('settings.voiceSttSecretStored')}</Badge>
                ) : null}
              </div>
              <div className="settings-provider-secret-row">
                <Input
                  id={`${id}-key`}
                  type="password"
                  autoComplete="new-password"
                  value={apiKey}
                  onChange={(e) => {
                    setApiKey(e.target.value);
                    if (e.target.value) setClearSecret(false);
                    setSavedNotice(false);
                  }}
                  placeholder={t('settings.voiceSttApiKeyPlaceholder')}
                />
                {voiceSttSecret ? (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      setClearSecret((prev) => !prev);
                      setApiKey('');
                      setSavedNotice(false);
                    }}
                  >
                    {clearSecret ? t('settings.voiceSttSecretKeep') : t('settings.voiceSttSecretClear')}
                  </Button>
                ) : null}
              </div>
            </div>

            <div className="settings-field">
              <label htmlFor={`${id}-lang`}>{t('settings.voiceSttLanguage')}</label>
              <Input
                id={`${id}-lang`}
                value={language}
                onChange={(e) => {
                  setLanguage(e.target.value);
                  setSavedNotice(false);
                }}
                placeholder={t('settings.voiceSttLanguagePlaceholder')}
              />
            </div>

            <div className="settings-provider-footer">
              <Button type="submit" size="sm" disabled={mutation.isPending}>
                {mutation.isPending ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                ) : null}
                {t('settings.voiceSttSave')}
              </Button>
              {savedNotice ? (
                <span className="settings-saved-notice" role="status">
                  {t('settings.voiceSttSaved')}
                </span>
              ) : null}
            </div>
          </form>
        ) : null}

        {validationError ? (
          <p className="settings-error m-0" role="alert">
            {validationError}
          </p>
        ) : null}
        {mutation.isError ? (
          <p className="settings-error m-0" role="alert">
            {errorMessage(mutation.error)}
          </p>
        ) : null}
      </div>
    </fieldset>
  );
}
