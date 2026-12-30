/**
 * @file 为单个 Tier 2 受信宿主插件的 Slot / Surface 渲染提供 React 错误边界隔离。
 * @implementation 捕获单插件渲染抛错并降级为紧凑错误提示卡片，提供重试恢复（重建子树）与一键停用故障插件操作，防止单插件异常拖垮主工作区。
 * @updated 2026-12-29T22:40:00-08:00
 */
import { Component, Fragment, type ErrorInfo, type ReactNode } from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';
import { Button } from '@components/ui/button';
import { useUiTranslation } from '@/i18n';
import { AppTooltip } from '@components/ui/tooltip';

interface PluginErrorFallbackProps {
  readonly pluginId: string;
  readonly compact?: boolean;
  readonly onRetry: () => void;
  readonly onDisablePlugin?: (pluginId: string) => void;
}

function PluginErrorFallback({
  pluginId,
  compact,
  onRetry,
  onDisablePlugin,
}: PluginErrorFallbackProps) {
  const { t } = useUiTranslation('plugins');
  return (
    <div
      role="alert"
      data-plugin-error-boundary={pluginId}
      className={
        compact
          ? 'border-destructive/40 bg-destructive/10 text-destructive inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-xs'
          : 'border-destructive/40 bg-destructive/10 text-destructive flex items-center justify-between gap-2 rounded-lg border px-3 py-2 text-xs'
      }
    >
      <span className="inline-flex items-center gap-1.5">
        <AlertTriangle size={13} aria-hidden="true" />
        <span>{t('slot.renderError', { pluginId })}</span>
      </span>
      <span className="inline-flex shrink-0 items-center gap-1.5">
        <AppTooltip content={t('slot.retryPlugin')}>
          <Button
            type="button"
            size="sm"
            variant="outline"
            data-plugin-error-retry={pluginId}
            aria-label={t('slot.retryPlugin')}
            className={compact ? 'h-5 px-1.5 text-2xs' : 'h-6 px-2 text-2xs'}
            onClick={onRetry}
          >
            <RotateCcw size={11} className={compact ? undefined : 'mr-1'} aria-hidden="true" />
            {compact ? null : t('slot.retryPlugin')}
          </Button>
        </AppTooltip>
        {onDisablePlugin ? (
          <Button
            type="button"
            size="sm"
            variant="outline"
            data-plugin-error-disable={pluginId}
            className="h-6 px-2 text-2xs"
            onClick={() => onDisablePlugin(pluginId)}
          >
            {t('slot.disablePlugin')}
          </Button>
        ) : null}
      </span>
    </div>
  );
}

export interface PluginErrorBoundaryProps {
  readonly pluginId: string;
  readonly compact?: boolean;
  readonly onRetry?: (pluginId: string) => void;
  readonly onDisablePlugin?: (pluginId: string) => void;
  readonly children: ReactNode;
}

interface PluginErrorBoundaryState {
  hasError: boolean;
  retryKey: number;
}

export class PluginErrorBoundary extends Component<
  PluginErrorBoundaryProps,
  PluginErrorBoundaryState
> {
  override state: PluginErrorBoundaryState = { hasError: false, retryKey: 0 };

  static getDerivedStateFromError(): Partial<PluginErrorBoundaryState> {
    return { hasError: true };
  }

  override componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error(
      `[atelier-plugin] Render error in plugin "${this.props.pluginId}":`,
      error,
      info.componentStack,
    );
  }

  override componentDidUpdate(prevProps: PluginErrorBoundaryProps): void {
    if (prevProps.pluginId !== this.props.pluginId && this.state.hasError) {
      this.setState((prev) => ({ hasError: false, retryKey: prev.retryKey + 1 }));
    }
  }

  private readonly handleRetry = () => {
    this.setState((prev) => ({ hasError: false, retryKey: prev.retryKey + 1 }));
    this.props.onRetry?.(this.props.pluginId);
  };

  override render(): ReactNode {
    if (this.state.hasError) {
      return (
        <PluginErrorFallback
          pluginId={this.props.pluginId}
          compact={this.props.compact}
          onRetry={this.handleRetry}
          onDisablePlugin={this.props.onDisablePlugin}
        />
      );
    }
    return <Fragment key={this.state.retryKey}>{this.props.children}</Fragment>;
  }
}
