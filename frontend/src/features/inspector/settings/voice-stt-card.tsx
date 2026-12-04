/**
 * @file 提供设置页「模型与网关」下的通用语音识别（STT）配置卡片。
 * @implementation 支持自动、Google Gemini 与 OpenAI 兼容 Whisper 协议切换，采用单行工具栏与分组双列呼吸感表单布局；提供商下拉只展示服务端确认具备语音转写协议的已启用项，聊天类提供商（Anthropic/DeepSeek 等）不会出现，并对历史失效绑定给出显式告警。
 * @updated 2026-12-03T23:50:00+08:00
 */
import { useId, useState, type FormEvent } from 'react';
import { AlertCircle, Check, ChevronDown, ChevronRight, Loader2, Wifi } from 'lucide-react';
import { voiceSttConfigSchema, type VoiceSttConfig, type VoiceSttProtocol } from '@shared/types';
import type { VoiceSttProviderEntry } from '@/api/types';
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
import { errorMessage } from '../shared';
import {
  CUSTOM_STT_PROVIDER_VALUE,
  filterVoiceSttProviders,
  isStaleVoiceSttProvider,
} from '../voice-stt-options';

const CUSTOM_PROVIDER_VALUE = CUSTOM_STT_PROVIDER_VALUE;

export function VoiceSttSettingsCard({
  voiceStt,
  voiceSttSecret,
  sttProviders,
}: {
  voiceStt?: VoiceSttConfig;
  voiceSttSecret?: boolean;
  sttProviders: VoiceSttProviderEntry[];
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
    () =>
      (voiceStt?.protocol ?? 'auto') !== 'auto' ||
      Boolean(voiceStt?.model || voiceStt?.baseUrl || voiceStt?.providerId),
  );
  const [validationError, setValidationError] = useState('');
  const [savedNotice, setSavedNotice] = useState(false);

  const visibleProviders = filterVoiceSttProviders(sttProviders, protocol);
  const staleLinkedProvider = isStaleVoiceSttProvider(voiceStt?.providerId, sttProviders);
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

      <form className="mt-3 flex flex-col gap-4" onSubmit={(e) => void save(e)} noValidate>
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="min-w-[240px] flex-1">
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
              <SelectTrigger
                id={`${id}-protocol`}
                aria-label={t('settings.voiceSttProtocolLabel')}
                className="w-full min-w-0"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent position="popper" align="start">
                <SelectGroup>
                  <SelectItem value="auto">{t('settings.voiceSttProtocolAuto')}</SelectItem>
                  <SelectItem value="google-gemini">
                    {t('settings.voiceSttProtocolGemini')}
                  </SelectItem>
                  <SelectItem value="openai-whisper">
                    {t('settings.voiceSttProtocolOpenAi')}
                  </SelectItem>
                </SelectGroup>
              </SelectContent>
            </Select>
          </div>

          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void runConnectivityTest()}
            disabled={testMutation.isPending || mutation.isPending}
          >
            {testMutation.isPending ? (
              <Loader2 className="animate-spin" data-icon="inline-start" aria-hidden="true" />
            ) : (
              <Wifi data-icon="inline-start" aria-hidden="true" />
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
              <ChevronDown data-icon="inline-start" aria-hidden="true" />
            ) : (
              <ChevronRight data-icon="inline-start" aria-hidden="true" />
            )}
            {showDetails ? t('settings.voiceSttHideDetails') : t('settings.voiceSttShowDetails')}
          </Button>
        </div>

        {testResult ? (
          <div
            className={
              testResult.ok
                ? 'flex items-center gap-2 rounded-md border border-border bg-background/60 px-3 py-2 text-xs text-foreground'
                : 'flex items-center gap-2 rounded-md border border-destructive/40 bg-destructive/5 px-3 py-2 text-xs text-destructive'
            }
            role={testResult.ok ? 'status' : 'alert'}
            aria-live="polite"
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
        ) : testMutation.isError ? (
          <p className="settings-error m-0" role="alert">
            {errorMessage(testMutation.error)}
          </p>
        ) : null}

        {showDetails ? (
          <div className="flex flex-col gap-4 rounded-lg border border-border/70 bg-muted/20 p-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="flex flex-col gap-1.5">
                <label htmlFor={`${id}-provider`} className="text-xs font-medium text-foreground">
                  {t('settings.voiceSttLinkedProvider')}
                </label>
                <Select
                  value={providerId}
                  onValueChange={(value) => {
                    setProviderId(value);
                    setSavedNotice(false);
                  }}
                >
                  <SelectTrigger
                    id={`${id}-provider`}
                    aria-label={t('settings.voiceSttLinkedProvider')}
                    className="w-full min-w-0"
                  >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent position="popper" align="start">
                    <SelectGroup>
                      <SelectItem value={CUSTOM_PROVIDER_VALUE}>
                        {t('settings.voiceSttLinkedProviderNone')}
                      </SelectItem>
                      {visibleProviders.map((item) => (
                        <SelectItem key={item.id} value={item.id}>
                          {item.name} ({item.protocol})
                        </SelectItem>
                      ))}
                    </SelectGroup>
                  </SelectContent>
                </Select>
                <span className="text-xs text-muted-foreground">
                  {t('settings.voiceSttLinkedProviderHint')}
                </span>
                {staleLinkedProvider ? (
                  <span className="flex items-center gap-1.5 text-xs text-destructive" role="alert">
                    <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    {t('settings.voiceSttLinkedProviderStale', {
                      provider: voiceStt?.providerId ?? '',
                    })}
                  </span>
                ) : null}
              </div>

              <div className="flex flex-col gap-1.5">
                <label htmlFor={`${id}-model`} className="text-xs font-medium text-foreground">
                  {t('settings.voiceSttModel')}
                </label>
                <Input
                  id={`${id}-model`}
                  className="field settings-input"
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
            </div>

            <div className="flex flex-col gap-1.5">
              <label htmlFor={`${id}-url`} className="text-xs font-medium text-foreground">
                {t('settings.voiceSttBaseUrl')}
              </label>
              <Input
                id={`${id}-url`}
                className="field settings-input"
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
              <span className="text-xs text-muted-foreground">
                {t('settings.voiceSttBaseUrlHint')}
              </span>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="flex flex-col gap-1.5">
                <div className="flex items-center justify-between gap-2">
                  <label htmlFor={`${id}-key`} className="text-xs font-medium text-foreground">
                    {t('settings.voiceSttApiKey')}
                  </label>
                  {voiceSttSecret && !clearSecret ? (
                    <Badge variant="secondary">{t('settings.voiceSttSecretStored')}</Badge>
                  ) : null}
                </div>
                <div className="flex items-center gap-2">
                  <Input
                    id={`${id}-key`}
                    className="field settings-input flex-1"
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
                      {clearSecret
                        ? t('settings.voiceSttSecretKeep')
                        : t('settings.voiceSttSecretClear')}
                    </Button>
                  ) : null}
                </div>
              </div>

              <div className="flex flex-col gap-1.5">
                <label htmlFor={`${id}-lang`} className="text-xs font-medium text-foreground">
                  {t('settings.voiceSttLanguage')}
                </label>
                <Input
                  id={`${id}-lang`}
                  className="field settings-input"
                  value={language}
                  onChange={(e) => {
                    setLanguage(e.target.value);
                    setSavedNotice(false);
                  }}
                  placeholder={t('settings.voiceSttLanguagePlaceholder')}
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border/60 pt-3">
              <div className="min-w-0 flex-1 text-xs" aria-live="polite">
                {savedNotice ? (
                  <span className="inline-flex items-center gap-1.5 text-foreground" role="status">
                    <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    {t('settings.voiceSttSaved')}
                  </span>
                ) : null}
              </div>
              <Button type="submit" size="sm" disabled={mutation.isPending}>
                {mutation.isPending ? (
                  <Loader2 className="animate-spin" data-icon="inline-start" aria-hidden="true" />
                ) : null}
                {t('settings.voiceSttSave')}
              </Button>
            </div>
          </div>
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
      </form>
    </fieldset>
  );
}
