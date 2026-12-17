/**
 * @file 为单个 Tier 2 受信宿主插件的 Slot / Surface 渲染提供 React 错误边界隔离。
 * @implementation 捕获单插件渲染抛错并降级为紧凑错误提示卡片，提供一键停用故障插件操作，防止单插件异常拖垮主工作区。
 * @updated 2026-12-17T13:20:00+08:00
 */
import { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertTriangle } from 'lucide-react';
import { Button } from '@components/ui/button';
import { useUiTranslation } from '@/i18n';

interface PluginErrorFallbackProps {
  readonly pluginId: string;
  readonly compact?: boolean;
  readonly onDisablePlugin?: (pluginId: string) => void;
}

function PluginErrorFallback({ pluginId, compact, onDisablePlugin }: PluginErrorFallbackProps) {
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
      {onDisablePlugin ? (
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="h-6 px-2 text-[11px]"
          onClick={() => onDisablePlugin(pluginId)}
        >
          {t('slot.disablePlugin')}
        </Button>
      ) : null}
    </div>
  );
}

export interface PluginErrorBoundaryProps {
  readonly pluginId: string;
  readonly compact?: boolean;
  readonly onDisablePlugin?: (pluginId: string) => void;
  readonly children: ReactNode;
}

interface PluginErrorBoundaryState {
  hasError: boolean;
}

export class PluginErrorBoundary extends Component<
  PluginErrorBoundaryProps,
  PluginErrorBoundaryState
> {
  override state: PluginErrorBoundaryState = { hasError: false };

  static getDerivedStateFromError(): PluginErrorBoundaryState {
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
      this.setState({ hasError: false });
    }
  }

  override render(): ReactNode {
    if (this.state.hasError) {
      return (
        <PluginErrorFallback
          pluginId={this.props.pluginId}
          compact={this.props.compact}
          onDisablePlugin={this.props.onDisablePlugin}
        />
      );
    }
    return this.props.children;
  }
}
