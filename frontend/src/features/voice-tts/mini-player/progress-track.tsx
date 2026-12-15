/**
 * @file 渲染语音播报迷你控制条底部 2px 进度轨道及其无障碍语义。
 * @implementation 多段时以 1 起始的 aria-valuemin/aria-valuenow 报段进度，单段只以 aria-valuetext 报阶段状态，避免加载中误报 100%。
 * @updated 2026-12-16T01:15:00+08:00
 */
import { useUiTranslation } from '@/i18n';
import type { TtsMiniBarMode } from './types';

export function TtsProgressTrack({
  mode,
  currentChunkIndex,
  totalChunks,
}: {
  mode: TtsMiniBarMode;
  currentChunkIndex: number;
  totalChunks: number;
}) {
  const { t } = useUiTranslation('chat');
  const isMultiChunk = totalChunks > 1;
  const total = Math.max(1, totalChunks);
  const clampedIndex = Math.min(Math.max(0, currentChunkIndex), total - 1);
  const currentChunk = clampedIndex + 1;
  const completedPct = (clampedIndex / total) * 100;
  const activePct = (1 / total) * 100;
  const valueText = isMultiChunk
    ? t('voiceTts.progressChunkValueText', { current: currentChunk, total })
    : mode === 'loading'
      ? t('voiceTts.loadingChunk')
      : mode === 'paused'
        ? t('voiceTts.statusPaused')
        : mode === 'blocked'
          ? t('voiceTts.statusBlocked')
          : mode === 'error'
            ? t('voiceTts.statusError')
            : t('voiceTts.statusPlaying');

  return (
    <div
      className="tts-mini-bar__progress"
      role="progressbar"
      aria-label={t('voiceTts.progressLabel')}
      aria-valuemin={isMultiChunk ? 1 : undefined}
      aria-valuemax={isMultiChunk ? total : undefined}
      aria-valuenow={isMultiChunk ? currentChunk : undefined}
      aria-valuetext={valueText}
      data-status={mode}
    >
      <span
        className="tts-mini-bar__progress-played"
        style={{ width: `${completedPct}%` }}
        aria-hidden="true"
      />
      <span
        className="tts-mini-bar__progress-active"
        style={{ insetInlineStart: `${completedPct}%`, width: `${activePct}%` }}
        aria-hidden="true"
      />
    </div>
  );
}
