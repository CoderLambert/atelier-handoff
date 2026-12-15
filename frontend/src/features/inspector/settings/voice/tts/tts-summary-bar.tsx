/**
 * @file 提供语音播报设置顶部的当前配置摘要条、试听与音色目录刷新入口。
 * @implementation 只读展示引擎、音色、自动播报与凭据摘要，提供主试听动作和 OpenAI 兼容目录刷新，并就近展示结果与过期提示。
 * @updated 2026-12-16T12:00:00+08:00
 */
import { Loader2, Play, RefreshCw, Square } from 'lucide-react';
import { Badge } from '@components/ui/badge';
import { Button } from '@components/ui/button';
import { useUiTranslation } from '@/i18n';
import { FeedbackBanner } from '../voice-feedback';
import type { InlineFeedback } from '../types';

export interface TtsSummaryBarProps {
  engineLabel: string;
  voiceLabel: string;
  autoPlay: boolean;
  credentialSummary: string;
  discoveredCount: number;
  showCatalogAction: boolean;
  previewPending: boolean;
  previewPlaying: boolean;
  catalogPending: boolean;
  previewFeedback: InlineFeedback | null;
  catalogFeedback: InlineFeedback | null;
  onPreview: () => void;
  onRefreshCatalog: () => void;
}

export function TtsSummaryBar({
  engineLabel,
  voiceLabel,
  autoPlay,
  credentialSummary,
  discoveredCount,
  showCatalogAction,
  previewPending,
  previewPlaying,
  catalogPending,
  previewFeedback,
  catalogFeedback,
  onPreview,
  onRefreshCatalog,
}: TtsSummaryBarProps) {
  const { t } = useUiTranslation('inspector');
  return (
    <section className="voice-summary-bar" aria-label={t('settings.voiceTtsSummaryLabel')}>
      <div className="voice-summary-meta">
        <Badge variant="outline">{engineLabel}</Badge>
        <Badge variant="secondary">{voiceLabel}</Badge>
        <Badge variant={autoPlay ? 'success' : 'outline'}>
          {autoPlay ? t('settings.voiceTtsSummaryAutoOn') : t('settings.voiceTtsSummaryAutoOff')}
        </Badge>
        <Badge variant="outline">{credentialSummary}</Badge>
        {discoveredCount > 0 ? (
          <Badge variant="outline">
            {t('settings.voiceTtsSummaryDiscovered', { count: discoveredCount })}
          </Badge>
        ) : null}
      </div>
      <div className="voice-summary-actions">
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={onPreview}
          disabled={previewPending}
        >
          {previewPending ? (
            <Loader2 className="animate-spin" data-icon="inline-start" aria-hidden="true" />
          ) : previewPlaying ? (
            <Square data-icon="inline-start" aria-hidden="true" />
          ) : (
            <Play data-icon="inline-start" aria-hidden="true" />
          )}
          {previewPending
            ? t('settings.voiceTtsTesting')
            : previewPlaying
              ? t('settings.voiceTtsTestStop')
              : t('settings.voiceTtsPreview')}
        </Button>
        {showCatalogAction ? (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={onRefreshCatalog}
            disabled={catalogPending || previewPending}
          >
            {catalogPending ? (
              <Loader2 className="animate-spin" data-icon="inline-start" aria-hidden="true" />
            ) : (
              <RefreshCw data-icon="inline-start" aria-hidden="true" />
            )}
            {catalogPending
              ? t('settings.voiceTtsRefreshingCatalog')
              : t('settings.voiceTtsRefreshCatalog')}
          </Button>
        ) : null}
      </div>
      {previewFeedback ? (
        <FeedbackBanner
          tone={previewFeedback.stale ? 'warning' : previewFeedback.tone}
          className="voice-summary-feedback"
        >
          {previewFeedback.stale ? t('settings.voiceResultStale') : previewFeedback.text}
        </FeedbackBanner>
      ) : null}
      {catalogFeedback ? (
        <FeedbackBanner
          tone={catalogFeedback.stale ? 'warning' : catalogFeedback.tone}
          className="voice-summary-feedback"
        >
          {catalogFeedback.stale ? t('settings.voiceTtsStaleCatalog') : catalogFeedback.text}
        </FeedbackBanner>
      ) : null}
    </section>
  );
}
