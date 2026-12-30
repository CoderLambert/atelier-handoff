/**
 * @file 渲染语音播报迷你控制条的状态标签、消息摘录与错误/拦截提示。
 * @implementation 错误态用 role="alert" 展示归类后的面向用户原因并把原始技术细节放入 title，其余状态保留摘录并允许截断。
 * @updated 2026-12-29T22:40:00-08:00
 */
import { useUiTranslation } from '@/i18n';
import { TTS_ERROR_MESSAGE_KEY, type TtsErrorDescriptor } from '../tts-error';
import type { TtsMiniBarMode } from './types';
import { AppTooltip } from '@components/ui/tooltip';

export function MiniBarCopy({
  mode,
  excerpt,
  errorDescriptor,
  errorDetail,
}: {
  mode: TtsMiniBarMode;
  excerpt: string;
  errorDescriptor: TtsErrorDescriptor | null;
  errorDetail: string | null;
}) {
  const { t } = useUiTranslation('chat');

  if (mode === 'error') {
    const reasonKey = errorDescriptor
      ? TTS_ERROR_MESSAGE_KEY[errorDescriptor.code]
      : TTS_ERROR_MESSAGE_KEY.unknown;
    return (
      <div className="tts-mini-bar__copy" data-mode="error">
        <AppTooltip content={errorDetail ?? undefined}>
          <p className="tts-mini-bar__error" role="alert">
            <span className="tts-mini-bar__status" data-tone="error">
              {t('voiceTts.statusError')}
            </span>
            <span className="tts-mini-bar__error-reason">{t(reasonKey)}</span>
          </p>
        </AppTooltip>
      </div>
    );
  }

  if (mode === 'blocked') {
    const blockedText = t('voiceTts.autoPlayBlocked');
    return (
      <div className="tts-mini-bar__copy" data-mode="blocked">
        <span className="tts-mini-bar__status" data-tone="blocked">
          {t('voiceTts.statusBlocked')}
        </span>
        <AppTooltip content={blockedText}>
          <p className="tts-mini-bar__notice">{blockedText}</p>
        </AppTooltip>
      </div>
    );
  }

  if (mode === 'loading') {
    return (
      <div className="tts-mini-bar__copy" data-mode="loading">
        <span className="tts-mini-bar__status" data-tone="loading">
          {t('voiceTts.loadingChunk')}
        </span>
        {excerpt ? (
          <AppTooltip content={excerpt}>
            <p className="tts-mini-bar__excerpt">{excerpt}</p>
          </AppTooltip>
        ) : null}
      </div>
    );
  }

  if (mode === 'paused') {
    return (
      <div className="tts-mini-bar__copy" data-mode="paused">
        <span className="tts-mini-bar__status" data-tone="paused">
          {t('voiceTts.statusPaused')}
        </span>
        {excerpt ? (
          <AppTooltip content={excerpt}>
            <p className="tts-mini-bar__excerpt">{excerpt}</p>
          </AppTooltip>
        ) : null}
      </div>
    );
  }

  return (
    <div className="tts-mini-bar__copy" data-mode="playing">
      <span className="tts-mini-bar__status tts-mini-bar__status--narrow-only" data-tone="playing">
        {t('voiceTts.statusPlaying')}
      </span>
      <AppTooltip content={excerpt}>
        <p className="tts-mini-bar__excerpt">{excerpt}</p>
      </AppTooltip>
    </div>
  );
}
