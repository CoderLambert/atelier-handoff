/**
 * @file 提供助手消息操作栏的语音朗读切换按钮。
 * @implementation 订阅全局 TTS 播放器状态，分别展示空闲（Volume2）、合成中可取消（LoaderCircle）与播报中（Square 高亮）三态。
 * @updated 2026-12-29T22:40:00-08:00
 */
import { LoaderCircle, Square, Volume2 } from 'lucide-react';
import { Button } from '@components/ui/button';
import { useUiTranslation } from '@/i18n';
import { useAppConfig } from '@/use-query/settings/use-app-config';
import { useVoiceTtsState, voiceTtsPlayer } from './tts-player';
import { AppTooltip } from '@components/ui/tooltip';

export function ReadAloudButton({
  messageId,
  sessionId,
  text,
}: {
  messageId: string;
  sessionId?: string;
  text: string;
}) {
  const { t } = useUiTranslation('chat');
  const { data: appConfig } = useAppConfig();
  const state = useVoiceTtsState();

  const isCurrent = state.messageId === messageId;
  const isLoading = isCurrent && state.status === 'loading';
  const isActive = isCurrent && (state.status === 'playing' || state.status === 'paused');

  const label = isLoading
    ? t('voiceTts.synthesizing')
    : isActive
      ? t('voiceTts.stopPlayback')
      : t('voiceTts.readAloud');

  return (
    <AppTooltip content={label}>
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        className={isActive ? 'text-primary' : undefined}
        data-active={isActive || isLoading || undefined}
        aria-label={label}
        aria-pressed={isActive || isLoading}
        onClick={() =>
          void voiceTtsPlayer.toggleMessage({
            messageId,
            sessionId,
            rawText: text,
            config: appConfig?.config.voiceTts,
            codeBlockAnnouncement: t('voiceTts.codeBlockAnnouncement'),
          })
        }
      >
        {isLoading ? (
          <LoaderCircle
            className="tts-mini-bar-spinner"
            data-icon="inline-start"
            aria-hidden="true"
          />
        ) : isActive ? (
          <Square className="size-3.5 fill-current" data-icon="inline-start" aria-hidden="true" />
        ) : (
          <Volume2 data-icon="inline-start" aria-hidden="true" />
        )}
      </Button>
    </AppTooltip>
  );
}
