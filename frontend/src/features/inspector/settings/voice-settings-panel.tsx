/**
 * @file 组合独立「语音」设置页的子视图切换与配置加载壳层。
 * @implementation 复用全局 AppConfig 查询加载配置，以标签页承载播报设置、音色工作台与语音识别三个子视图，保持已访问子视图挂载以保留未保存草稿。
 * @updated 2026-12-16T12:00:00+08:00
 */
import { useEffect, useState } from 'react';
import { LoaderCircle } from 'lucide-react';
import { Button } from '@components/ui/button';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@components/ui/tabs';
import { useUiTranslation } from '@/i18n';
import { useAppConfig } from '@/use-query/settings/use-app-config';
import { errorMessage } from '../shared';
import { VoiceSttSettings } from './voice/stt/voice-stt-settings';
import { VoiceStudioPanel } from './voice/studio/voice-studio-panel';
import { VoiceTtsSettings } from './voice/tts/voice-tts-settings';
import { stopVoicePreview } from './voice/voice-preview';
import type { VoiceSettingsView } from './voice/types';
import './voice/voice.css';

export function VoiceSettingsPanel() {
  const { t } = useUiTranslation('inspector');
  const settings = useAppConfig();
  const [view, setView] = useState<VoiceSettingsView>('tts');
  const [ttsHasUnsavedDraft, setTtsHasUnsavedDraft] = useState(false);

  useEffect(() => () => stopVoicePreview(), []);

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

  function handleViewChange(value: string) {
    if (value === 'tts' || value === 'studio' || value === 'stt') setView(value);
  }

  return (
    <div className="voice-settings">
      <Tabs
        value={view}
        onValueChange={handleViewChange}
        variant="underline"
        className="voice-settings-tabs"
      >
        <TabsList
          className="voice-settings-tabs-list"
          aria-label={t('settings.voiceSettingsViews')}
        >
          <TabsTrigger value="tts">
            {t('settings.voiceTabTts')}
            {ttsHasUnsavedDraft ? (
              <span
                aria-hidden="true"
                className="inline-block size-1.5 shrink-0 rounded-full bg-primary"
              />
            ) : null}
          </TabsTrigger>
          <TabsTrigger value="studio">{t('settings.voiceTabStudio')}</TabsTrigger>
          <TabsTrigger value="stt">{t('settings.voiceTabStt')}</TabsTrigger>
        </TabsList>

        <TabsContent value="tts" keepMounted className="voice-settings-tab-panel">
          <VoiceTtsSettings
            voiceTts={settings.data.config.voiceTts}
            voiceTtsSecret={settings.data.voiceTtsSecret}
            ttsProviders={settings.data.voiceTtsProviders ?? []}
            onDirtyChange={setTtsHasUnsavedDraft}
          />
        </TabsContent>

        <TabsContent value="studio" keepMounted className="voice-settings-tab-panel">
          <VoiceStudioPanel
            voiceTts={settings.data.config.voiceTts}
            ttsHasUnsavedDraft={ttsHasUnsavedDraft}
          />
        </TabsContent>

        <TabsContent value="stt" keepMounted className="voice-settings-tab-panel">
          <VoiceSttSettings
            voiceStt={settings.data.config.voiceStt}
            voiceSttSecret={settings.data.voiceSttSecret}
            sttProviders={settings.data.voiceSttProviders ?? []}
          />
        </TabsContent>
      </Tabs>
    </div>
  );
}
