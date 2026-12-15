/**
 * @file 渲染角色音色工作台：双模型状态栏、预设列表与三步式创建编辑区。
 * @implementation 通过 useVoiceStudio 注入状态与动作，宽内容区采用双栏布局，并挂载删除确认与草稿冲突确认对话框。
 * @updated 2026-12-16T12:00:00+08:00
 */
import { Loader2, RefreshCw } from 'lucide-react';
import type { VoiceTtsConfig } from '@shared/types';
import { Badge } from '@components/ui/badge';
import { Button } from '@components/ui/button';
import { useUiTranslation } from '@/i18n';
import { FeedbackBanner } from '../voice-feedback';
import { StudioActivateConflictDialog, StudioDeleteDialog } from './studio-dialogs';
import { StudioEditor } from './studio-editor';
import { StudioPresetList } from './studio-preset-list';
import { useVoiceStudio } from './use-voice-studio';

export interface VoiceStudioPanelProps {
  voiceTts?: VoiceTtsConfig;
  ttsHasUnsavedDraft?: boolean;
}

export function VoiceStudioPanel({ voiceTts, ttsHasUnsavedDraft }: VoiceStudioPanelProps) {
  const { t } = useUiTranslation('inspector');
  const state = useVoiceStudio({ voiceTts, ttsHasUnsavedDraft });

  return (
    <fieldset className="settings-form-section">
      <legend>{t('settings.voiceStudioSectionTitle')}</legend>
      <p className="settings-section-description m-0">{t('settings.voiceStudioHint')}</p>

      <div className="voice-readonly-row">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <Badge variant={state.qwenOnline ? 'secondary' : 'outline'}>
            {t('settings.voiceStudioQwenBadge', {
              status: state.qwenOnline
                ? t('settings.voiceStudioBackendOnline')
                : t('settings.voiceStudioBackendOffline'),
            })}
          </Badge>
          <Badge variant={state.indexTtsOnline ? 'secondary' : 'outline'}>
            {t('settings.voiceStudioIndexTtsBadge', {
              status: state.indexTtsOnline
                ? t('settings.voiceStudioBackendOnline')
                : t('settings.voiceStudioBackendOffline'),
            })}
          </Badge>
          {state.discovery?.gpu?.memory_used_mib && state.discovery.gpu.memory_total_mib ? (
            <span className="text-muted-foreground">
              {t('settings.voiceStudioVramBadge', {
                used: state.discovery.gpu.memory_used_mib,
                total: state.discovery.gpu.memory_total_mib,
              })}
            </span>
          ) : null}
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={state.refreshStatus}
          disabled={state.statusPending}
        >
          {state.statusPending ? (
            <Loader2 className="animate-spin" data-icon="inline-start" aria-hidden="true" />
          ) : (
            <RefreshCw data-icon="inline-start" aria-hidden="true" />
          )}
          {t('settings.voiceStudioRefreshStatus')}
        </Button>
      </div>

      {state.statusError ? (
        <FeedbackBanner tone="error">{state.statusError}</FeedbackBanner>
      ) : state.discovery && !state.discovery.ok ? (
        <FeedbackBanner tone="error">
          {state.discovery.message || t('common.requestFailed')}
        </FeedbackBanner>
      ) : null}

      <div className="voice-studio-layout">
        <StudioPresetList
          presets={state.indexTtsPresets}
          activeVoice={state.activeChatVoice}
          playingKey={state.playingKey}
          audioBusy={state.audioBusy}
          testBusy={state.testBusy}
          activateBusy={state.activateBusy}
          feedback={state.listFeedback}
          onListenPrompt={state.onListenPrompt}
          onTestIndexTts={state.onTestIndexTts}
          onUsePreset={state.onUsePreset}
          onRequestDelete={state.onRequestDelete}
        />

        <StudioEditor idPrefix="voice-studio" {...state.editor} />
      </div>

      <StudioDeleteDialog {...state.deleteDialog} />

      <StudioActivateConflictDialog {...state.activationDialog} />
    </fieldset>
  );
}
