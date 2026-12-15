/**
 * @file 提供可折叠的朗读内容策略卡片：长文本上限、代码块处理与链接清洗。
 * @implementation 默认收起并用摘要行展示当前策略，展开后提供字段编辑；自动播报关闭时给出不生效提示但保留编辑能力。
 * @updated 2026-12-16T12:00:00+08:00
 */
import { useId, useState } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { VOICE_TTS_DEFAULT_AUTO_PLAY_MAX_CHARS, type VoiceTtsCodeBlockMode } from '@shared/types';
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
import type { VoiceTtsDraft, VoiceTtsDraftField } from './tts-draft';

export interface TtsPolicyCardProps {
  idPrefix: string;
  draft: VoiceTtsDraft;
  disabled: boolean;
  fieldErrors: Partial<Record<VoiceTtsDraftField, string>>;
  onUpdate: (patch: Partial<VoiceTtsDraft>) => void;
  registerField: (field: VoiceTtsDraftField) => (element: HTMLElement | null) => void;
}

export function TtsPolicyCard({
  idPrefix,
  draft,
  disabled,
  fieldErrors,
  onUpdate,
  registerField,
}: TtsPolicyCardProps) {
  const { t } = useUiTranslation('inspector');
  const contentId = useId();
  const [open, setOpen] = useState(false);
  const maxCharsText =
    draft.autoPlayMaxChars.trim() || String(VOICE_TTS_DEFAULT_AUTO_PLAY_MAX_CHARS);
  const codeModeLabel = t(
    draft.codeBlockMode === 'announce'
      ? 'settings.voiceTtsCodeBlockAnnounce'
      : 'settings.voiceTtsCodeBlockSkip',
  );
  const linksLabel = draft.stripLinks
    ? t('settings.voiceTtsLinksStripped')
    : t('settings.voiceTtsLinksKept');

  return (
    <fieldset className="settings-form-section" disabled={disabled}>
      <legend>{t('settings.voiceTtsPolicyCardTitle')}</legend>
      <div className="voice-section-header">
        <p className="settings-section-description m-0">
          {t('settings.voiceTtsPolicySummary', {
            chars: maxCharsText,
            codeMode: codeModeLabel,
            links: linksLabel,
          })}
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
          {open ? t('settings.voiceTtsPolicyCollapse') : t('settings.voiceTtsPolicyExpand')}
        </Button>
      </div>

      {!draft.autoPlay ? (
        <p className="voice-section-summary m-0">{t('settings.voiceTtsPolicyInactiveHint')}</p>
      ) : null}

      {open ? (
        <div id={contentId} className="voice-disclosure">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field>
              <FieldLabel htmlFor={`${idPrefix}-max-chars`}>
                {t('settings.voiceTtsAutoPlayMaxCharsLabel')}
              </FieldLabel>
              <Input
                ref={registerField('autoPlayMaxChars')}
                id={`${idPrefix}-max-chars`}
                type="number"
                min={100}
                max={20000}
                step={100}
                className="field settings-input"
                aria-invalid={Boolean(fieldErrors.autoPlayMaxChars)}
                value={draft.autoPlayMaxChars}
                onChange={(event) => onUpdate({ autoPlayMaxChars: event.target.value })}
              />
              <FieldDescription>{t('settings.voiceTtsAutoPlayMaxCharsHint')}</FieldDescription>
              {fieldErrors.autoPlayMaxChars ? (
                <FieldError>{fieldErrors.autoPlayMaxChars}</FieldError>
              ) : null}
            </Field>

            <Field>
              <FieldLabel htmlFor={`${idPrefix}-code-mode`}>
                {t('settings.voiceTtsCodeBlockModeLabel')}
              </FieldLabel>
              <Select
                value={draft.codeBlockMode}
                onValueChange={(value) =>
                  onUpdate({ codeBlockMode: value as VoiceTtsCodeBlockMode })
                }
              >
                <SelectTrigger
                  id={`${idPrefix}-code-mode`}
                  aria-label={t('settings.voiceTtsCodeBlockModeLabel')}
                  className="w-full min-w-0"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent position="popper" align="start">
                  <SelectGroup>
                    <SelectItem value="skip">{t('settings.voiceTtsCodeBlockSkip')}</SelectItem>
                    <SelectItem value="announce">
                      {t('settings.voiceTtsCodeBlockAnnounce')}
                    </SelectItem>
                  </SelectGroup>
                </SelectContent>
              </Select>
            </Field>
          </div>

          <div className="flex items-start justify-between gap-4">
            <div className="flex flex-col gap-0.5">
              <label
                htmlFor={`${idPrefix}-strip-links`}
                className="text-sm font-medium text-foreground"
              >
                {t('settings.voiceTtsStripLinksLabel')}
              </label>
              <span className="text-xs text-muted-foreground">
                {t('settings.voiceTtsStripLinksDescription')}
              </span>
            </div>
            <Switch
              id={`${idPrefix}-strip-links`}
              checked={draft.stripLinks}
              onCheckedChange={(checked) => onUpdate({ stripLinks: checked })}
            />
          </div>
        </div>
      ) : null}
    </fieldset>
  );
}
