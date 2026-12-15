/**
 * @file 提供语音识别（STT）显式配置详情区的字段组。
 * @implementation 使用 Field 原语组织关联提供商、模型、接口地址、独立密钥与语言提示，保留历史失效绑定告警与密钥清除说明。
 * @updated 2026-12-16T12:00:00+08:00
 */
import type { VoiceSttProviderEntry } from '@/api/types';
import { Badge } from '@components/ui/badge';
import { Button } from '@components/ui/button';
import { Field, FieldDescription, FieldLabel } from '@components/ui/field';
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
  CUSTOM_STT_PROVIDER_VALUE,
  filterVoiceSttProviders,
} from '@features/inspector/voice-stt-options';
import type { VoiceSttDraft } from './stt-draft';

export interface SttDetailsFieldsProps {
  idPrefix: string;
  detailsId: string;
  draft: VoiceSttDraft;
  providers: readonly VoiceSttProviderEntry[];
  staleProviderId?: string;
  secretStored: boolean;
  onUpdate: (patch: Partial<VoiceSttDraft>) => void;
}

export function SttDetailsFields({
  idPrefix,
  detailsId,
  draft,
  providers,
  staleProviderId,
  secretStored,
  onUpdate,
}: SttDetailsFieldsProps) {
  const { t } = useUiTranslation('inspector');
  const visibleProviders = filterVoiceSttProviders(providers, draft.protocol);

  return (
    <div id={detailsId} className="flex flex-col gap-4 border-t border-border-subtle pt-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <Field>
          <FieldLabel htmlFor={`${idPrefix}-provider`}>
            {t('settings.voiceSttLinkedProvider')}
          </FieldLabel>
          <Select
            value={draft.providerId}
            onValueChange={(value) => onUpdate({ providerId: value })}
          >
            <SelectTrigger
              id={`${idPrefix}-provider`}
              aria-label={t('settings.voiceSttLinkedProvider')}
              className="w-full min-w-0"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent position="popper" align="start">
              <SelectGroup>
                <SelectItem value={CUSTOM_STT_PROVIDER_VALUE}>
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
          <FieldDescription>{t('settings.voiceSttLinkedProviderHint')}</FieldDescription>
          {staleProviderId ? (
            <span className="text-xs text-destructive" role="alert">
              {t('settings.voiceSttLinkedProviderStale', { provider: staleProviderId })}
            </span>
          ) : null}
        </Field>

        <Field>
          <FieldLabel htmlFor={`${idPrefix}-model`}>{t('settings.voiceSttModel')}</FieldLabel>
          <Input
            id={`${idPrefix}-model`}
            className="field settings-input"
            value={draft.model}
            onChange={(event) => onUpdate({ model: event.target.value })}
            placeholder={
              draft.protocol === 'openai-whisper'
                ? t('settings.voiceSttModelPlaceholderOpenAi')
                : t('settings.voiceSttModelPlaceholderGemini')
            }
          />
        </Field>
      </div>

      <Field>
        <FieldLabel htmlFor={`${idPrefix}-url`}>{t('settings.voiceSttBaseUrl')}</FieldLabel>
        <Input
          id={`${idPrefix}-url`}
          className="field settings-input"
          value={draft.baseUrl}
          onChange={(event) => onUpdate({ baseUrl: event.target.value })}
          placeholder={
            draft.protocol === 'openai-whisper'
              ? t('settings.voiceSttBaseUrlPlaceholderOpenAi')
              : t('settings.voiceSttBaseUrlPlaceholderGemini')
          }
        />
        <FieldDescription>{t('settings.voiceSttBaseUrlHint')}</FieldDescription>
      </Field>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field>
          <div className="flex items-center justify-between gap-2">
            <FieldLabel htmlFor={`${idPrefix}-key`}>{t('settings.voiceSttApiKey')}</FieldLabel>
            {secretStored && !draft.clearSecret ? (
              <Badge variant="secondary">{t('settings.voiceSttSecretStored')}</Badge>
            ) : null}
          </div>
          <div className="flex items-center gap-2">
            <Input
              id={`${idPrefix}-key`}
              className="field settings-input flex-1"
              type="password"
              autoComplete="new-password"
              value={draft.apiKey}
              onChange={(event) => {
                const value = event.target.value;
                onUpdate(value ? { apiKey: value, clearSecret: false } : { apiKey: value });
              }}
              placeholder={t('settings.voiceSttApiKeyPlaceholder')}
            />
            {secretStored ? (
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
            <FieldDescription>{t('settings.voiceSttSecretClearingHint')}</FieldDescription>
          ) : null}
        </Field>

        <Field>
          <FieldLabel htmlFor={`${idPrefix}-lang`}>{t('settings.voiceSttLanguage')}</FieldLabel>
          <Input
            id={`${idPrefix}-lang`}
            className="field settings-input"
            value={draft.language}
            onChange={(event) => onUpdate({ language: event.target.value })}
            placeholder={t('settings.voiceSttLanguagePlaceholder')}
          />
        </Field>
      </div>
    </div>
  );
}
