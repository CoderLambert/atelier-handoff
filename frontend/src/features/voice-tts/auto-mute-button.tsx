/**
 * @file 提供会话顶栏的自动播报一键临时静音切换按钮。
 * @implementation 仅在全局配置开启自动语音播报时展示，点击可即时切换临时静音并停止当前自动播报。
 * @updated 2026-12-15T13:10:00+08:00
 */
import { Volume2, VolumeX } from 'lucide-react';
import { Button } from '@components/ui/button';
import { useUiTranslation } from '@/i18n';
import { useAppConfig } from '@/use-query/settings/use-app-config';
import { useVoiceTtsState, voiceTtsPlayer } from './tts-player';

export function AutoTtsMuteToggle() {
  const { t } = useUiTranslation('chat');
  const { data: appConfig } = useAppConfig();
  const state = useVoiceTtsState();

  if (!appConfig?.config.voiceTts?.autoPlay) return null;

  const label = state.muted ? t('voiceTts.autoMuteOn') : t('voiceTts.autoMuteOff');
  return (
    <Button
      type="button"
      variant="ghost"
      size="sm"
      className="topbar-tool-btn"
      data-active={state.muted || undefined}
      aria-label={label}
      aria-pressed={state.muted}
      title={label}
      onClick={() => voiceTtsPlayer.toggleMuted()}
    >
      {state.muted ? (
        <VolumeX data-icon="inline-start" aria-hidden="true" />
      ) : (
        <Volume2 data-icon="inline-start" aria-hidden="true" />
      )}
    </Button>
  );
}
