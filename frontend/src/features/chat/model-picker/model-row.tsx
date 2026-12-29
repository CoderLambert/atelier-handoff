/**
 * @file 渲染模型选择器中的单个三列对齐模型行。
 * @implementation 采用「模型名与极简能力图标 / 输入输出单价 / 上下文窗口」三列等宽栅格，选中态使用 bg-selected 与左侧主色细条，避免多行徽章折行噪音。
 * @updated 2026-12-29T01:26:00-08:00
 */
import { AudioLines, FileText, Image, Sparkles } from 'lucide-react';
import { cn } from '@components/ui/utils';
import {
  deriveModelRowMetrics,
  resolveModelSubtitleProvider,
  resolveUpstreamModelId,
  type CatalogModelEntry,
} from './model';

export interface ModelRowLabels {
  readonly reasoning: string;
  readonly vision: string;
  readonly pdf: string;
  readonly media: string;
  readonly unpriced: string;
  readonly pricingTooltip: (rate: string, cacheRead?: string) => string;
  readonly usedCount: (count: number) => string;
}

export function ModelRow({
  optionId,
  entry,
  isSelected,
  isHighlighted,
  disabled,
  showProviderPrefix,
  usageCount,
  labels,
  onSelect,
  onHighlight,
}: {
  optionId: string;
  entry: CatalogModelEntry;
  isSelected: boolean;
  isHighlighted: boolean;
  disabled: boolean;
  showProviderPrefix: boolean;
  usageCount: number;
  labels: ModelRowLabels;
  onSelect: () => void;
  onHighlight: () => void;
}) {
  const upstreamId = resolveUpstreamModelId(entry);
  const providerLabel = resolveModelSubtitleProvider(entry);
  const subtitle = showProviderPrefix ? `${providerLabel}/${upstreamId}` : upstreamId;
  const metrics = deriveModelRowMetrics(entry);

  return (
    <button
      id={optionId}
      type="button"
      role="option"
      aria-selected={isSelected}
      disabled={disabled}
      onClick={onSelect}
      onMouseEnter={onHighlight}
      onFocus={onHighlight}
      title={entry.id}
      className={cn(
        'relative grid w-full grid-cols-[minmax(0,1fr)_6.5rem_3.25rem] items-center gap-2 rounded-md px-2 py-2 text-left transition-colors',
        isSelected
          ? 'bg-selected text-selected-foreground'
          : isHighlighted
            ? 'bg-accent text-accent-foreground'
            : 'text-foreground hover:bg-accent/70',
        disabled && 'cursor-not-allowed opacity-50',
      )}
    >
      {isSelected ? (
        <span
          className="absolute top-2 bottom-2 left-0 w-0.5 rounded-full bg-primary"
          aria-hidden="true"
        />
      ) : null}

      <div className="flex min-w-0 flex-col gap-0.5 pl-1">
        <div className="flex min-w-0 items-center gap-1.5">
          <span className={cn('truncate text-sm', isSelected ? 'font-semibold' : 'font-medium')}>
            {entry.displayName || upstreamId}
          </span>
          {usageCount > 0 ? (
            <span
              className="shrink-0 text-2xs font-medium text-primary tabular-nums"
              title={labels.usedCount(usageCount)}
            >
              ×{usageCount}
            </span>
          ) : null}
        </div>
        <div className="flex min-w-0 items-center gap-1.5 text-2xs text-muted-foreground">
          <span className="truncate font-mono opacity-85">{subtitle}</span>
          {metrics.reasoning || metrics.image || metrics.pdf || metrics.media ? (
            <span className="inline-flex shrink-0 items-center gap-1" aria-hidden="true">
              {metrics.reasoning ? (
                <Sparkles className="size-3 text-primary/85" aria-hidden="true" />
              ) : null}
              {metrics.image ? <Image className="size-3 opacity-75" aria-hidden="true" /> : null}
              {metrics.pdf ? <FileText className="size-3 opacity-75" aria-hidden="true" /> : null}
              {metrics.media ? (
                <AudioLines className="size-3 opacity-75" aria-hidden="true" />
              ) : null}
            </span>
          ) : null}
        </div>
      </div>

      <span
        className={cn(
          'truncate text-right text-xs tabular-nums',
          metrics.pricingLabel ? 'font-medium text-foreground' : 'text-muted-foreground/55',
        )}
        title={
          metrics.pricingLabel
            ? labels.pricingTooltip(metrics.pricingLabel, metrics.cacheReadLabel)
            : labels.unpriced
        }
      >
        {metrics.pricingLabel ?? '—'}
      </span>

      <span className="truncate text-right text-2xs text-muted-foreground tabular-nums">
        {metrics.contextLabel ?? '—'}
      </span>
    </button>
  );
}
