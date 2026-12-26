/**
 * @file 外部插件安装弹窗中的 GitHub URL 导入标签页视图。
 * @implementation 展示 URL 输入框、预览触发按钮、错误提示及单条安全预览卡片。
 * @updated 2026-12-26T06:30:00-08:00
 */
import type { ExternalPluginPreviewResponse } from '@shared/plugins';
import { Button } from '@components/ui/button';
import { Input } from '@components/ui/input';
import { useUiTranslation } from '@/i18n';
import { ExternalPluginPreviewCard } from '../external-plugin-preview-card';

export interface UrlSourceTabProps {
  urlSource: string;
  urlPreview?: ExternalPluginPreviewResponse;
  urlPreviewing: boolean;
  urlErrorText?: string;
  urlTrustedConfirmed: boolean;
  urlInstalling: boolean;
  allowTrustedHostPlugins: boolean;
  onSourceChange(value: string): void;
  onPreview(): void;
  onTrustedConfirmedChange(confirmed: boolean): void;
}

export function UrlSourceTab({
  urlSource,
  urlPreview,
  urlPreviewing,
  urlErrorText,
  urlTrustedConfirmed,
  urlInstalling,
  allowTrustedHostPlugins,
  onSourceChange,
  onPreview,
  onTrustedConfirmedChange,
}: UrlSourceTabProps) {
  const { t } = useUiTranslation('plugins');

  return (
    <div className="space-y-3">
      <div className="space-y-2">
        <label htmlFor="external-plugin-source" className="text-foreground text-xs font-medium">
          {t('external.sourceLabel')}
        </label>
        <div className="flex items-center gap-2">
          <Input
            id="external-plugin-source"
            className="min-w-0 flex-1"
            value={urlSource}
            disabled={urlInstalling}
            placeholder={t('external.sourcePlaceholder')}
            onChange={(event) => onSourceChange(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && urlSource.trim() && !urlInstalling) {
                event.preventDefault();
                onPreview();
              }
            }}
          />
          <Button
            type="button"
            variant="outline"
            className="shrink-0 whitespace-nowrap"
            disabled={urlInstalling || urlPreviewing || !urlSource.trim()}
            onClick={onPreview}
          >
            {urlPreviewing ? t('external.previewing') : t('external.previewButton')}
          </Button>
        </div>
        <p className="text-muted-foreground text-[11px] leading-relaxed">{t('external.urlHint')}</p>
      </div>

      {urlErrorText ? (
        <div className="settings-notice settings-notice-error" role="alert">
          <span>{urlErrorText}</span>
        </div>
      ) : null}

      {urlPreview ? (
        <ExternalPluginPreviewCard
          preview={urlPreview}
          allowTrustedHostPlugins={allowTrustedHostPlugins}
          trustedConfirmed={urlTrustedConfirmed}
          disabled={urlInstalling}
          onTrustedConfirmedChange={onTrustedConfirmedChange}
        />
      ) : null}
    </div>
  );
}
