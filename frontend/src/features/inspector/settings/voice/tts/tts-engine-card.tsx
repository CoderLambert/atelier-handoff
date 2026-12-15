/**
 * @file 提供可折叠的语音播报「引擎与连接」卡片。
 * @implementation 默认收起并显示引擎、凭据与音色目录摘要；展开后提供引擎、模型、凭据来源、独立密钥、接口地址、语言与连接测试，测试结果带配置签名过期提示。
 * @updated 2026-12-16T12:00:00+08:00
 */
import { useEffect, useId, useState } from 'react';
import { ChevronDown, ChevronRight, Loader2, Wifi } from 'lucide-react';
import type { VoiceTtsGatewayMode } from '@shared/types';
import type { VoiceTtsProviderEntry } from '@/api/types';
import { Badge } from '@components/ui/badge';
import { Button } from '@components/ui/button';
import { Field, FieldDescription, FieldError, FieldLabel } from '@components/ui/field';
import { Input } from '@components/ui/input';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@components/ui/select';
import { useUiTranslation } from '@/i18n';
import {
  CUSTOM_TTS_PROVIDER_VALUE,
  filterVoiceTtsProviders,
} from '@features/inspector/settings/voice-tts-options';
import { FeedbackBanner } from '../voice-feedback';
import type { InlineFeedback } from '../types';
import { ttsEngineLabelKey } from './tts-labels';
import type { VoiceTtsDraft, VoiceTtsDraftField } from './tts-draft';

export interface TtsEngineCardProps {
  idPrefix: string;
  draft: VoiceTtsDraft;
  providers: readonly VoiceTtsProviderEntry[];
  staleLinkedProvider: boolean;
  modelPresets: readonly string[];
  hasStoredSecret: boolean;
  connectionPending: boolean;
  connectionFeedback: InlineFeedback | null;
  disabled: boolean;
  fieldErrors: Partial<Record<VoiceTtsDraftField, string>>;
  onUpdate: (patch: Partial<VoiceTtsDraft>) => void;
  onChangeEngine: (engine: VoiceTtsDraft['engine']) => void;
  onTestConnection: () => void;
  registerField: (field: VoiceTtsDraftField) => (element: HTMLElement | null) => void;
}

export function TtsEngineCard({
  idPrefix,
  draft,
  providers,
  staleLinkedProvider,
  modelPresets,
  hasStoredSecret,
  connectionPending,
  connectionFeedback,
  disabled,
  fieldErrors,
  onUpdate,
  onChangeEngine,
  onTestConnection,
  registerField,
}: TtsEngineCardProps) {
  const { t } = useUiTranslation('inspector');
  const contentId = useId();
  const [open, setOpen] = useState(staleLinkedProvider);
  const visibleProviders = filterVoiceTtsProviders(providers, draft.engine);
  const linkedProvider = visibleProviders.find((item) => item.id === draft.providerId);
  const credentialSummary = draft.clearSecret
    ? t('settings.voiceTtsSummaryKeyCleared')
    : draft.apiKey.trim()
      ? t('settings.voiceTtsSummaryKeyNew')
      : hasStoredSecret
        ? t('settings.voiceTtsSummaryKeySaved')
        : linkedProvider
          ? t('settings.voiceTtsSummaryLinked', { provider: linkedProvider.name })
          : t('settings.voiceTtsSummaryKeyUnset');
  const baseUrlPlaceholder =
    draft.engine === 'volcengine-agent-plan'
      ? t('settings.voiceTtsBaseUrlPlaceholderVolcengine')
      : draft.engine === 'openai-compatible'
        ? t('settings.voiceTtsBaseUrlPlaceholderOpenAi')
        : t('settings.voiceTtsBaseUrlPlaceholderGemini');

  useEffect(() => {
    if (staleLinkedProvider) setOpen(true);
  }, [staleLinkedProvider]);

  return (
    <fieldset className="settings-form-section" disabled={disabled}>
      <legend>{t('settings.voiceTtsEngineCardTitle')}</legend>
      <div className="voice-section-header">
        <p className="voice-section-summary m-0">
          {t(ttsEngineLabelKey(draft.engine))} · {credentialSummary}
        </p>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          aria-expanded={open}
          aria-controls={contentId}
          onClick={() => setOpen((prev) => !prev)}
        >
          {open ? (
            <ChevronDown data-icon="inline-start" aria-hidden="true" />
          ) : (
            <ChevronRight data-icon="inline-start" aria-hidden="true" />
          )}
          {open ? t('settings.voiceTtsEngineCollapse') : t('settings.voiceTtsEngineExpand')}
        </Button>
      </div>

      {open ? (
        <div id={contentId} className="voice-disclosure">
          <p className="settings-section-description m-0">{t('settings.voiceTtsEngineCardHint')}</p>

          <div className="grid gap-4 sm:grid-cols-2">
            <Field>
              <FieldLabel htmlFor={`${idPrefix}-engine`}>
                {t('settings.voiceTtsEngineLabel')}
              </FieldLabel>
              <Select
                value={draft.engine}
                onValueChange={(value) => onChangeEngine(value as VoiceTtsDraft['engine'])}
              >
                <SelectTrigger
                  id={`${idPrefix}-engine`}
                  aria-label={t('settings.voiceTtsEngineLabel')}
                  className="w-full min-w-0"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent position="popper" align="start">
                  <SelectGroup>
                    <SelectItem value="google-gemini">
                      {t('settings.voiceTtsEngineGemini')}
                    </SelectItem>
                    <SelectItem value="volcengine-agent-plan">
                      {t('settings.voiceTtsEngineVolcengine')}
                    </SelectItem>
                    <SelectItem value="openai-compatible">
                      {t('settings.voiceTtsEngineOpenAi')}
                    </SelectItem>
                  </SelectGroup>
                </SelectContent>
              </Select>
            </Field>

            <Field>
              <FieldLabel htmlFor={`${idPrefix}-model`}>
                {t('settings.voiceTtsModelLabel')}
              </FieldLabel>
              <Input
                ref={registerField('model')}
                id={`${idPrefix}-model`}
                list={`${idPrefix}-model-presets`}
                className="field settings-input"
                value={draft.model}
                aria-invalid={Boolean(fieldErrors.model)}
                onChange={(event) => onUpdate({ model: event.target.value })}
                placeholder={t('settings.voiceTtsModelCustomPlaceholder')}
              />
              <datalist id={`${idPrefix}-model-presets`}>
                {modelPresets.map((preset) => (
                  <option key={preset} value={preset} />
                ))}
              </datalist>
              {fieldErrors.model ? <FieldError>{fieldErrors.model}</FieldError> : null}
            </Field>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <Field>
              <FieldLabel htmlFor={`${idPrefix}-provider`}>
                {t('settings.voiceTtsCredentialSource')}
              </FieldLabel>
              <Select
                value={draft.providerId}
                onValueChange={(value) => onUpdate({ providerId: value })}
              >
                <SelectTrigger
                  id={`${idPrefix}-provider`}
                  aria-label={t('settings.voiceTtsCredentialSource')}
                  className="w-full min-w-0"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent position="popper" align="start">
                  <SelectGroup>
                    <SelectItem value={CUSTOM_TTS_PROVIDER_VALUE}>
                      {t('settings.voiceTtsLinkedProviderNone')}
                    </SelectItem>
                    {visibleProviders.map((item) => (
                      <SelectItem key={item.id} value={item.id}>
                        {item.name} ({item.id})
                      </SelectItem>
                    ))}
                  </SelectGroup>
                </SelectContent>
              </Select>
              <FieldDescription>{t('settings.voiceTtsLinkedProviderHint')}</FieldDescription>
              {staleLinkedProvider ? (
                <span className="flex items-center gap-1.5 text-xs text-destructive" role="alert">
                  {t('settings.voiceTtsLinkedProviderStale', { provider: draft.providerId })}
                </span>
              ) : null}
            </Field>

            <Field>
              <div className="flex items-center justify-between gap-2">
                <FieldLabel htmlFor={`${idPrefix}-key`}>{t('settings.voiceTtsApiKey')}</FieldLabel>
                {hasStoredSecret && !draft.clearSecret ? (
                  <Badge variant="secondary">{t('settings.voiceSttSecretStored')}</Badge>
                ) : null}
              </div>
              <div className="flex items-center gap-2">
                <Input
                  ref={registerField('apiKey')}
                  id={`${idPrefix}-key`}
                  className="field settings-input flex-1"
                  type="password"
                  autoComplete="new-password"
                  value={draft.apiKey}
                  aria-invalid={Boolean(fieldErrors.apiKey)}
                  onChange={(event) => {
                    const value = event.target.value;
                    onUpdate(value ? { apiKey: value, clearSecret: false } : { apiKey: value });
                  }}
                  placeholder={t('settings.voiceTtsApiKeyPlaceholder')}
                />
                {hasStoredSecret ? (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() =>
                      onUpdate(
                        draft.clearSecret
                          ? { clearSecret: false, apiKey: '' }
                          : { clearSecret: true, apiKey: '' },
                      )
                    }
                  >
                    {draft.clearSecret
                      ? t('settings.voiceSttSecretKeep')
                      : t('settings.voiceSttSecretClear')}
                  </Button>
                ) : null}
              </div>
              {draft.clearSecret ? (
                <FieldDescription>{t('settings.voiceTtsSecretClearingHint')}</FieldDescription>
              ) : null}
            </Field>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <Field>
              <FieldLabel htmlFor={`${idPrefix}-url`}>{t('settings.voiceTtsBaseUrl')}</FieldLabel>
              <Input
                ref={registerField('baseUrl')}
                id={`${idPrefix}-url`}
                className="field settings-input"
                value={draft.baseUrl}
                aria-invalid={Boolean(fieldErrors.baseUrl)}
                onChange={(event) => onUpdate({ baseUrl: event.target.value })}
                placeholder={baseUrlPlaceholder}
              />
              <FieldDescription>{t('settings.voiceTtsBaseUrlHint')}</FieldDescription>
              {fieldErrors.baseUrl ? <FieldError>{fieldErrors.baseUrl}</FieldError> : null}
            </Field>

            {draft.engine === 'volcengine-agent-plan' ? (
              <Field>
                <FieldLabel htmlFor={`${idPrefix}-gateway-mode`}>
                  {t('settings.voiceTtsGatewayModeLabel')}
                </FieldLabel>
                <Select
                  value={draft.gatewayMode}
                  onValueChange={(value) => onUpdate({ gatewayMode: value as VoiceTtsGatewayMode })}
                >
                  <SelectTrigger
                    id={`${idPrefix}-gateway-mode`}
                    aria-label={t('settings.voiceTtsGatewayModeLabel')}
                    className="w-full min-w-0"
                  >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent position="popper" align="start">
                    <SelectGroup>
                      <SelectItem value="plan">{t('settings.voiceTtsGatewayModePlan')}</SelectItem>
                      <SelectItem value="standard">
                        {t('settings.voiceTtsGatewayModeStandard')}
                      </SelectItem>
                    </SelectGroup>
                  </SelectContent>
                </Select>
              </Field>
            ) : (
              <Field>
                <FieldLabel htmlFor={`${idPrefix}-language`}>
                  {t('settings.voiceTtsLanguageLabel')}
                </FieldLabel>
                <Input
                  ref={registerField('language')}
                  id={`${idPrefix}-language`}
                  className="field settings-input"
                  value={draft.language}
                  aria-invalid={Boolean(fieldErrors.language)}
                  onChange={(event) => onUpdate({ language: event.target.value })}
                  placeholder={t('settings.voiceTtsLanguagePlaceholder')}
                />
                {fieldErrors.language ? <FieldError>{fieldErrors.language}</FieldError> : null}
              </Field>
            )}
          </div>

          <div className="flex flex-col gap-2">
            <div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={onTestConnection}
                disabled={connectionPending}
              >
                {connectionPending ? (
                  <Loader2 className="animate-spin" data-icon="inline-start" aria-hidden="true" />
                ) : (
                  <Wifi data-icon="inline-start" aria-hidden="true" />
                )}
                {connectionPending ? t('settings.voiceSttTesting') : t('settings.voiceTtsConnect')}
              </Button>
            </div>
            {connectionFeedback ? (
              <FeedbackBanner tone={connectionFeedback.stale ? 'warning' : connectionFeedback.tone}>
                {connectionFeedback.stale
                  ? t('settings.voiceResultStale')
                  : connectionFeedback.text}
              </FeedbackBanner>
            ) : null}
          </div>
        </div>
      ) : null}
    </fieldset>
  );
}
