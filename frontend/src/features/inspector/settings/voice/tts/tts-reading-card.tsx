/**
 * @file 提供播报设置首个卡片：自动播报开关、音色、语速与风格提示词。
 * @implementation 使用 Field 原语统一标签与错误提示，音色下拉支持预设、发现音色与自定义 ID，语速滑杆带 aria-valuetext 与重置动作。
 * @updated 2026-12-16T12:00:00+08:00
 */
import { RotateCcw } from 'lucide-react';
import { VOICE_TTS_MAX_SPEED, VOICE_TTS_MIN_SPEED, type VoiceTtsVoicePreset } from '@shared/types';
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
import { Switch } from '@components/ui/switch';
import { useUiTranslation } from '@/i18n';
import { CUSTOM_TTS_VOICE_VALUE } from '@features/inspector/settings/voice-tts-options';
import type { VoiceTtsDraft, VoiceTtsDraftField } from './tts-draft';

export interface TtsReadingCardProps {
  idPrefix: string;
  draft: VoiceTtsDraft;
  voicePresets: readonly VoiceTtsVoicePreset[];
  disabled: boolean;
  fieldErrors: Partial<Record<VoiceTtsDraftField, string>>;
  onUpdate: (patch: Partial<VoiceTtsDraft>) => void;
  registerField: (field: VoiceTtsDraftField) => (element: HTMLElement | null) => void;
}

function formatSpeed(speed: number): string {
  return speed.toFixed(2).replace(/\.00$/, '');
}

export function TtsReadingCard({
  idPrefix,
  draft,
  voicePresets,
  disabled,
  fieldErrors,
  onUpdate,
  registerField,
}: TtsReadingCardProps) {
  const { t } = useUiTranslation('inspector');
  const speedText = formatSpeed(draft.speed);
  const voiceError = fieldErrors.voice;
  const customVoiceError = fieldErrors.voiceCustom;

  return (
    <fieldset className="settings-form-section" disabled={disabled}>
      <legend>{t('settings.voiceTtsReadingCardTitle')}</legend>
      <p className="settings-section-description m-0">{t('settings.voiceTtsReadingCardHint')}</p>

      <div className="flex items-start justify-between gap-4">
        <div className="flex flex-col gap-0.5">
          <label htmlFor={`${idPrefix}-autoplay`} className="text-sm font-medium text-foreground">
            {t('settings.voiceTtsAutoPlayLabel')}
          </label>
          <span className="text-xs text-muted-foreground">
            {t('settings.voiceTtsAutoPlayDescription')}
          </span>
        </div>
        <Switch
          id={`${idPrefix}-autoplay`}
          checked={draft.autoPlay}
          onCheckedChange={(checked) => onUpdate({ autoPlay: checked })}
        />
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field>
          <FieldLabel htmlFor={`${idPrefix}-voice-preset`}>
            {t('settings.voiceTtsVoiceLabel')}
          </FieldLabel>
          <Select
            value={draft.customVoiceMode ? CUSTOM_TTS_VOICE_VALUE : draft.voice}
            onValueChange={(value) => {
              if (value === CUSTOM_TTS_VOICE_VALUE) {
                onUpdate({ customVoiceMode: true });
              } else {
                onUpdate({ customVoiceMode: false, voice: value });
              }
            }}
          >
            <SelectTrigger
              ref={registerField('voice')}
              id={`${idPrefix}-voice-preset`}
              aria-label={t('settings.voiceTtsVoiceLabel')}
              aria-invalid={Boolean(voiceError)}
              className="w-full min-w-0"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent position="popper" align="start">
              <SelectGroup>
                {voicePresets.map((preset) => (
                  <SelectItem key={preset.id} value={preset.id}>
                    {preset.label}
                  </SelectItem>
                ))}
                <SelectItem value={CUSTOM_TTS_VOICE_VALUE}>
                  {t('settings.voiceTtsVoicePresetCustom')}
                </SelectItem>
              </SelectGroup>
            </SelectContent>
          </Select>
          {voiceError ? <FieldError>{voiceError}</FieldError> : null}
        </Field>

        <Field>
          <FieldLabel htmlFor={`${idPrefix}-style`}>
            {t('settings.voiceTtsStylePromptLabel')}
          </FieldLabel>
          <Input
            ref={registerField('stylePrompt')}
            id={`${idPrefix}-style`}
            className="field settings-input"
            value={draft.stylePrompt}
            aria-invalid={Boolean(fieldErrors.stylePrompt)}
            onChange={(event) => onUpdate({ stylePrompt: event.target.value })}
            placeholder={t('settings.voiceTtsStylePromptPlaceholder')}
          />
          {fieldErrors.stylePrompt ? <FieldError>{fieldErrors.stylePrompt}</FieldError> : null}
        </Field>
      </div>

      {draft.customVoiceMode ? (
        <Field>
          <FieldLabel htmlFor={`${idPrefix}-voice-custom`}>
            {t('settings.voiceTtsVoiceCustomLabel')}
          </FieldLabel>
          <Input
            ref={registerField('voiceCustom')}
            id={`${idPrefix}-voice-custom`}
            className="field settings-input"
            value={draft.voice}
            aria-invalid={Boolean(customVoiceError)}
            onChange={(event) => onUpdate({ voice: event.target.value })}
            placeholder={t('settings.voiceTtsVoiceCustomPlaceholder')}
          />
          {customVoiceError ? <FieldError>{customVoiceError}</FieldError> : null}
        </Field>
      ) : null}

      <Field>
        <div className="flex items-center justify-between gap-2">
          <FieldLabel htmlFor={`${idPrefix}-speed`}>
            {t('settings.voiceTtsSpeedLabel', { speed: speedText })}
          </FieldLabel>
          <Button
            type="button"
            variant="ghost"
            size="xs"
            onClick={() => onUpdate({ speed: 1.0 })}
            disabled={draft.speed === 1.0}
          >
            <RotateCcw data-icon="inline-start" aria-hidden="true" />
            {t('settings.voiceTtsSpeedReset')}
          </Button>
        </div>
        <input
          ref={registerField('speed')}
          id={`${idPrefix}-speed`}
          type="range"
          min={VOICE_TTS_MIN_SPEED}
          max={VOICE_TTS_MAX_SPEED}
          step={0.05}
          value={draft.speed}
          aria-valuetext={t('settings.voiceTtsSpeedAria', { speed: speedText })}
          onChange={(event) => onUpdate({ speed: Number(event.target.value) })}
          className="h-9 w-full accent-primary"
        />
        <FieldDescription>{t('settings.voiceTtsSpeedHint')}</FieldDescription>
        {fieldErrors.speed ? <FieldError>{fieldErrors.speed}</FieldError> : null}
      </Field>
    </fieldset>
  );
}
