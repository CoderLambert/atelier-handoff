/**
 * @file 组合独立「语音」设置页的语音播报（TTS）、角色音色工作台与语音识别（STT）配置面板。
 * @implementation 复用全局 AppConfig 查询加载配置，上下分层展示 TTS 三卡片表单、双模型角色音色工作台（Qwen3-TTS → IndexTTS）与迁入的 VoiceSttSettingsCard。
 * @updated 2026-12-15T23:45:00+08:00
 */
import { LoaderCircle } from 'lucide-react';
import { Button } from '@components/ui/button';
import { useUiTranslation } from '@/i18n';
import { useAppConfig } from '@/use-query/settings/use-app-config';
import { errorMessage } from '../shared';
import { VoiceSttSettingsCard } from './voice-stt-card';
import { VoiceStudioCard } from './voice-studio-card';
import { VoiceTtsSettingsCard } from './voice-tts-card';

export function VoiceSettingsPanel() {
  const { t } = useUiTranslation('inspector');
  const settings = useAppConfig();

  if (settings.isPending) {
    return (
      <p className="settings-notice" role="status">
        <LoaderCircle className="settings-loading-icon" aria-hidden="true" />
        {t('settings.loading')}
      </p>
    );
  }

  if (settings.error) {
    return (
      <div className="settings-notice settings-notice-error" role="alert">
        <span>{errorMessage(settings.error)}</span>
        <Button variant="outline" size="sm" onClick={() => void settings.refetch()}>
          {t('common.retry')}
        </Button>
      </div>
    );
  }

  if (!settings.data) return null;

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-3">
        <h3 className="m-0 text-sm font-semibold text-foreground">
          {t('settings.voiceTtsSectionTitle')}
        </h3>
        <VoiceTtsSettingsCard
          voiceTts={settings.data.config.voiceTts}
          voiceTtsSecret={settings.data.voiceTtsSecret}
          ttsProviders={settings.data.voiceTtsProviders ?? []}
        />
      </div>

      <div className="flex flex-col gap-3">
        <VoiceStudioCard voiceTts={settings.data.config.voiceTts} />
      </div>

      <div className="flex flex-col gap-3">
        <h3 className="m-0 text-sm font-semibold text-foreground">
          {t('settings.voiceSttSectionTitle')}
        </h3>
        <VoiceSttSettingsCard
          voiceStt={settings.data.config.voiceStt}
          voiceSttSecret={settings.data.voiceSttSecret}
          sttProviders={settings.data.voiceSttProviders ?? []}
        />
      </div>
    </div>
  );
}
