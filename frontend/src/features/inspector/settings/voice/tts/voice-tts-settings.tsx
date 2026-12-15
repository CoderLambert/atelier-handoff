/**
 * @file 渲染语音播报（TTS）设置页：摘要条、朗读与自动播报、内容策略、引擎与连接及粘性保存栏。
 * @implementation 通过 useVoiceTtsSettings 注入草稿、校验与动作，按「高频朗读在前、引擎折叠、保存条按需出现」组织视图。
 * @updated 2026-12-16T12:00:00+08:00
 */
import type { VoiceTtsConfig } from '@shared/types';
import type { VoiceTtsProviderEntry } from '@/api/types';
import { useUiTranslation } from '@/i18n';
import { FeedbackBanner } from '../voice-feedback';
import { TtsEngineCard } from './tts-engine-card';
import { TtsPolicyCard } from './tts-policy-card';
import { TtsReadingCard } from './tts-reading-card';
import { TtsSaveBar } from './tts-save-bar';
import { TtsSummaryBar } from './tts-summary-bar';
import { useVoiceTtsSettings } from './use-voice-tts-settings';

export interface VoiceTtsSettingsProps {
  voiceTts?: VoiceTtsConfig;
  voiceTtsSecret?: boolean;
  ttsProviders: VoiceTtsProviderEntry[];
  onDirtyChange?: (dirty: boolean) => void;
}

export function VoiceTtsSettings({
  voiceTts,
  voiceTtsSecret,
  ttsProviders,
  onDirtyChange,
}: VoiceTtsSettingsProps) {
  const { t } = useUiTranslation('inspector');
  const state = useVoiceTtsSettings({ voiceTts, voiceTtsSecret, ttsProviders, onDirtyChange });
  const showSaveBar =
    state.dirty ||
    state.saving ||
    state.savedNotice ||
    state.saveErrorText !== null ||
    state.externalNotice;

  return (
    <form className="settings-form" onSubmit={state.onSubmit} noValidate>
      {state.externalNotice ? (
        <FeedbackBanner tone="warning">{t('settings.voiceTtsExternalUpdate')}</FeedbackBanner>
      ) : null}

      <TtsSummaryBar
        engineLabel={state.engineLabel}
        voiceLabel={state.currentVoiceLabel}
        autoPlay={state.draft.autoPlay}
        credentialSummary={state.credentialSummary}
        discoveredCount={state.discoveredCount}
        showCatalogAction={state.showCatalogAction}
        previewPending={state.previewPending}
        previewPlaying={state.previewPlaying}
        catalogPending={state.catalogPending}
        previewFeedback={state.previewFeedback}
        catalogFeedback={state.catalogFeedback}
        onPreview={state.onPreview}
        onRefreshCatalog={state.onRefreshCatalog}
      />

      <TtsReadingCard
        idPrefix="voice-tts"
        draft={state.draft}
        voicePresets={state.voicePresets}
        disabled={state.disabled}
        fieldErrors={state.fieldErrors}
        onUpdate={state.updateDraft}
        registerField={state.registerField}
      />

      <TtsPolicyCard
        idPrefix="voice-tts"
        draft={state.draft}
        disabled={state.disabled}
        fieldErrors={state.fieldErrors}
        onUpdate={state.updateDraft}
        registerField={state.registerField}
      />

      <TtsEngineCard
        idPrefix="voice-tts"
        draft={state.draft}
        providers={ttsProviders}
        staleLinkedProvider={state.staleLinkedProvider}
        modelPresets={state.modelPresets}
        hasStoredSecret={state.hasStoredSecret}
        connectionPending={state.connectionPending}
        connectionFeedback={state.connectionFeedback}
        disabled={state.disabled}
        fieldErrors={state.fieldErrors}
        onUpdate={state.updateDraft}
        onChangeEngine={state.handleEngineChange}
        onTestConnection={state.onTestConnection}
        registerField={state.registerField}
      />

      {showSaveBar ? (
        <TtsSaveBar
          dirtyCount={state.dirtyCount}
          saving={state.saving}
          errorText={state.saveErrorText}
          savedNotice={state.savedNotice}
          onRestore={state.handleRestore}
        />
      ) : null}
    </form>
  );
}
