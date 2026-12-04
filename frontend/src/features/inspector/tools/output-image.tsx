/**
 * @file 展示会话和轨迹中的 Read 图片回执。
 * @implementation 按工具 ID 加载已保存图片，约束显示尺寸并提供加载失败重试。
 * @updated 2026-11-29T04:17:00+08:00
 */
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { useUiTranslation } from '@/i18n';
import { toolOutputImageUrl } from '@/use-query/tools/use-tool-output';

export function ToolOutputImage({ toolId }: { toolId: string }) {
  const { t } = useUiTranslation('inspector');
  const [state, setState] = useState<'loading' | 'loaded' | 'failed'>('loading');
  return (
    <div className="grid min-w-0 gap-2">
      {state === 'loading' ? (
        <p className="tool-detail__notice" role="status">
          {t('tool.imageLoading')}
        </p>
      ) : null}
      {state === 'failed' ? (
        <div className="flex flex-wrap items-center gap-2">
          <p className="tool-detail__notice" role="status">
            {t('tool.imageUnavailable')}
          </p>
          <Button type="button" variant="outline" size="sm" onClick={() => setState('loading')}>
            {t('tool.retryImage')}
          </Button>
        </div>
      ) : (
        <img
          src={toolOutputImageUrl(toolId)}
          alt={t('tool.imageOutput')}
          loading="lazy"
          decoding="async"
          onLoad={() => setState('loaded')}
          onError={() => setState('failed')}
          className="block max-h-[65dvh] max-w-full rounded-md border border-border object-contain"
        />
      )}
    </div>
  );
}
