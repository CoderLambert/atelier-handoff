/**
 * @file 提供音色工作台右栏的三步式角色音色创建与保存编辑区。
 * @implementation 按「描述音色 → 生成并试听 → 保存为预设」线性组织字段，高级参数默认折叠，生成结果固定在主操作下方，保存按钮在不可用时给出明确原因。
 * @updated 2026-12-16T12:00:00+08:00
 */
import { useId, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  Download,
  Loader2,
  Play,
  Save,
  Sparkles,
  Square,
  Volume2,
} from 'lucide-react';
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
import { Textarea } from '@components/ui/textarea';
import { useUiTranslation } from '@/i18n';
import { FeedbackBanner } from '../voice-feedback';
import type { VoiceFeedback } from '../types';
import { STUDIO_LANGUAGES, STUDIO_TEMPLATES, type StudioLanguage } from './studio-templates';

export interface StudioEditorProps {
  idPrefix: string;
  selectedTemplate: string;
  instructions: string;
  text: string;
  language: StudioLanguage;
  seedInput: string;
  generatedAudioBase64: string;
  generatedLatencyMs: number | null;
  presetName: string;
  emoMode: '0' | '3';
  emoText: string;
  playingGenerated: boolean;
  generating: boolean;
  saving: boolean;
  feedback: VoiceFeedback | null;
  onTemplateChange: (templateId: string) => void;
  onInstructionsChange: (value: string) => void;
  onTextChange: (value: string) => void;
  onLanguageChange: (value: StudioLanguage) => void;
  onSeedChange: (value: string) => void;
  onGenerate: () => void;
  onToggleGenerated: () => void;
  onDownload: () => void;
  onPresetNameChange: (value: string) => void;
  onEmoModeChange: (value: '0' | '3') => void;
  onEmoTextChange: (value: string) => void;
  onSavePreset: () => void;
  onSaveAndUse: () => void;
}

export function StudioEditor({
  idPrefix,
  selectedTemplate,
  instructions,
  text,
  language,
  seedInput,
  generatedAudioBase64,
  generatedLatencyMs,
  presetName,
  emoMode,
  emoText,
  playingGenerated,
  generating,
  saving,
  feedback,
  onTemplateChange,
  onInstructionsChange,
  onTextChange,
  onLanguageChange,
  onSeedChange,
  onGenerate,
  onToggleGenerated,
  onDownload,
  onPresetNameChange,
  onEmoModeChange,
  onEmoTextChange,
  onSavePreset,
  onSaveAndUse,
}: StudioEditorProps) {
  const { t } = useUiTranslation('inspector');
  const advancedId = useId();
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const hasAudio = Boolean(generatedAudioBase64);
  const hasName = Boolean(presetName.trim());
  const saveDisabled = !hasAudio || !hasName || saving;

  return (
    <section className="voice-studio-step" aria-labelledby={`${idPrefix}-create-heading`}>
      <h4 id={`${idPrefix}-create-heading`} className="voice-studio-step-title">
        {t('settings.voiceStudioCreateTitle')}
      </h4>

      <div className="voice-studio-step">
        <h5 className="voice-studio-step-title">{t('settings.voiceStudioStepDescribe')}</h5>
        <Field>
          <FieldLabel htmlFor={`${idPrefix}-tpl`}>
            {t('settings.voiceStudioTemplateLabel')}
          </FieldLabel>
          <Select value={selectedTemplate} onValueChange={onTemplateChange}>
            <SelectTrigger id={`${idPrefix}-tpl`} className="w-full min-w-0">
              <SelectValue placeholder={t('settings.voiceStudioTemplatePlaceholder')} />
            </SelectTrigger>
            <SelectContent position="popper" align="start">
              <SelectGroup>
                {STUDIO_TEMPLATES.map((template) => (
                  <SelectItem key={template.id} value={template.id}>
                    {t(template.labelKey)}
                  </SelectItem>
                ))}
              </SelectGroup>
            </SelectContent>
          </Select>
        </Field>

        <Field>
          <FieldLabel htmlFor={`${idPrefix}-instruct`}>
            {t('settings.voiceStudioInstructLabel')}
          </FieldLabel>
          <Textarea
            id={`${idPrefix}-instruct`}
            rows={2}
            value={instructions}
            onChange={(event) => onInstructionsChange(event.target.value)}
            placeholder={t('settings.voiceStudioInstructPlaceholder')}
          />
        </Field>

        <Field>
          <FieldLabel htmlFor={`${idPrefix}-text`}>{t('settings.voiceStudioTextLabel')}</FieldLabel>
          <Textarea
            id={`${idPrefix}-text`}
            rows={2}
            value={text}
            onChange={(event) => onTextChange(event.target.value)}
            placeholder={t('settings.voiceStudioTextPlaceholder')}
          />
        </Field>

        <div>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            aria-expanded={advancedOpen}
            aria-controls={advancedId}
            onClick={() => setAdvancedOpen((prev) => !prev)}
          >
            {advancedOpen ? (
              <ChevronDown data-icon="inline-start" aria-hidden="true" />
            ) : (
              <ChevronRight data-icon="inline-start" aria-hidden="true" />
            )}
            {t('settings.voiceStudioAdvancedToggle')}
          </Button>
          {advancedOpen ? (
            <div id={advancedId} className="mt-2 grid gap-4 sm:grid-cols-2">
              <Field>
                <FieldLabel htmlFor={`${idPrefix}-lang`}>
                  {t('settings.voiceStudioLanguageLabel')}
                </FieldLabel>
                <Select
                  value={language}
                  onValueChange={(value) => onLanguageChange(value as StudioLanguage)}
                >
                  <SelectTrigger id={`${idPrefix}-lang`} className="w-full min-w-0">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent position="popper" align="start">
                    <SelectGroup>
                      {STUDIO_LANGUAGES.map((item) => (
                        <SelectItem key={item.value} value={item.value}>
                          {t(item.labelKey)}
                        </SelectItem>
                      ))}
                    </SelectGroup>
                  </SelectContent>
                </Select>
              </Field>
              <Field>
                <FieldLabel htmlFor={`${idPrefix}-seed`}>
                  {t('settings.voiceStudioSeedLabel')}
                </FieldLabel>
                <Input
                  id={`${idPrefix}-seed`}
                  className="field settings-input"
                  value={seedInput}
                  onChange={(event) => onSeedChange(event.target.value)}
                />
              </Field>
            </div>
          ) : null}
        </div>
      </div>

      <div className="voice-studio-step">
        <h5 className="voice-studio-step-title">{t('settings.voiceStudioStepGenerate')}</h5>
        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" size="sm" onClick={onGenerate} disabled={generating}>
            {generating ? (
              <Loader2 className="animate-spin" data-icon="inline-start" aria-hidden="true" />
            ) : (
              <Sparkles data-icon="inline-start" aria-hidden="true" />
            )}
            {generating ? t('settings.voiceStudioGenerating') : t('settings.voiceStudioGenerate')}
          </Button>
          {hasAudio ? (
            <>
              <Button type="button" variant="outline" size="sm" onClick={onToggleGenerated}>
                {playingGenerated ? (
                  <Square data-icon="inline-start" aria-hidden="true" />
                ) : (
                  <Play data-icon="inline-start" aria-hidden="true" />
                )}
                {playingGenerated ? t('settings.voiceStudioStop') : t('settings.voiceStudioPlay')}
              </Button>
              <Button type="button" variant="outline" size="sm" onClick={onDownload}>
                <Download data-icon="inline-start" aria-hidden="true" />
                {t('settings.voiceStudioDownload')}
              </Button>
              {generatedLatencyMs !== null ? (
                <span className="text-xs text-muted-foreground">
                  {t('settings.voiceStudioLatencyMs', { ms: generatedLatencyMs })}
                </span>
              ) : null}
            </>
          ) : (
            <span className="text-xs text-muted-foreground">
              {t('settings.voiceStudioGenerateHint')}
            </span>
          )}
        </div>
      </div>

      <div className="voice-studio-step">
        <h5 className="voice-studio-step-title">{t('settings.voiceStudioStepSave')}</h5>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field>
            <FieldLabel htmlFor={`${idPrefix}-preset-name`}>
              {t('settings.voiceStudioPresetNameLabel')}
            </FieldLabel>
            <Input
              id={`${idPrefix}-preset-name`}
              className="field settings-input"
              value={presetName}
              onChange={(event) => onPresetNameChange(event.target.value)}
              placeholder={t('settings.voiceStudioPresetNamePlaceholder')}
            />
          </Field>
          <Field>
            <FieldLabel htmlFor={`${idPrefix}-emo-mode`}>
              {t('settings.voiceStudioEmoModeLabel')}
            </FieldLabel>
            <Select value={emoMode} onValueChange={(value) => onEmoModeChange(value as '0' | '3')}>
              <SelectTrigger id={`${idPrefix}-emo-mode`} className="w-full min-w-0">
                <SelectValue />
              </SelectTrigger>
              <SelectContent position="popper" align="start">
                <SelectGroup>
                  <SelectItem value="0">{t('settings.voiceStudioEmoModeSpeaker')}</SelectItem>
                  <SelectItem value="3">{t('settings.voiceStudioEmoModeText')}</SelectItem>
                </SelectGroup>
              </SelectContent>
            </Select>
          </Field>
        </div>

        <Field>
          <FieldLabel htmlFor={`${idPrefix}-emo-text`}>
            {t('settings.voiceStudioEmoTextLabel')}
          </FieldLabel>
          <Input
            id={`${idPrefix}-emo-text`}
            className="field settings-input"
            value={emoText}
            onChange={(event) => onEmoTextChange(event.target.value)}
            placeholder={t('settings.voiceStudioEmoTextPlaceholder')}
            disabled={emoMode !== '3'}
          />
        </Field>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={onSavePreset}
            disabled={saveDisabled}
          >
            {saving ? (
              <Loader2 className="animate-spin" data-icon="inline-start" aria-hidden="true" />
            ) : (
              <Save data-icon="inline-start" aria-hidden="true" />
            )}
            {saving ? t('settings.voiceStudioSaving') : t('settings.voiceStudioSavePreset')}
          </Button>
          <Button type="button" size="sm" onClick={onSaveAndUse} disabled={saveDisabled}>
            {saving ? (
              <Loader2 className="animate-spin" data-icon="inline-start" aria-hidden="true" />
            ) : (
              <Volume2 data-icon="inline-start" aria-hidden="true" />
            )}
            {t('settings.voiceStudioSaveAndUse')}
          </Button>
        </div>
        {!hasAudio ? (
          <FieldDescription>{t('settings.voiceStudioSaveHintNoAudio')}</FieldDescription>
        ) : !hasName ? (
          <FieldDescription>{t('settings.voiceStudioSaveHintNoName')}</FieldDescription>
        ) : null}
      </div>

      {feedback ? (
        <FeedbackBanner tone={feedback.ok ? 'success' : 'error'}>{feedback.text}</FeedbackBanner>
      ) : null}
    </section>
  );
}
