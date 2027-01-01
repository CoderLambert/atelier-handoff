/**
 * @file 在会话消息流中原位渲染 mcp__atelier__render_ui 交互式 UI 卡片。
 * @implementation 委托 useRenderUiCardController 管理状态存储、流式预览与稳定动作代理，本文件专注 ErrorBoundary 异常隔离、生成中骨架态、校验失败降级及可折叠 JSON Spec 检视器视图渲染。
 * @updated 2027-01-01T14:00:00+08:00
 */
import { Component, type ErrorInfo, type MouseEvent, type ReactNode } from 'react';
import { AlertCircle, Check, Code2, Copy, Loader2, Sparkles } from 'lucide-react';
import { JSONUIProvider, Renderer, type StateModel } from '@json-render/react';
import type { ToolCall } from '@shared/types';
import {
  asRenderableSpec,
  type AtelierUiSpec,
  type CreateTicketDraftActionParams,
  type UiPanelActionTarget,
  parseRenderUiTitleFromInput,
} from '@shared/ui-catalog';
import { Button } from '@components/ui/button';
import { transcriptToolBinding } from '@/use-query/sessions/transcript-receipt';
import { cn } from '@components/ui/utils';
import { atelierUiRegistry, UiCardBridgeContext } from './registry';
import {
  cacheGenUiLiveState,
  getCachedGenUiSpec,
  getCachedGenUiState,
} from './render-ui-card-state';
import { useRenderUiCardController } from './use-render-ui-card-controller';

export { getCachedGenUiSpec, getCachedGenUiState };

interface UiCardErrorBoundaryProps {
  fallbackTitle: string;
  fallbackMessage: string;
  children: ReactNode;
}

interface UiCardErrorBoundaryState {
  hasError: boolean;
}

class UiCardErrorBoundary extends Component<UiCardErrorBoundaryProps, UiCardErrorBoundaryState> {
  override state: UiCardErrorBoundaryState = { hasError: false };

  static getDerivedStateFromError(): UiCardErrorBoundaryState {
    return { hasError: true };
  }

  override componentDidCatch(_error: Error, _info: ErrorInfo) {
    // Error is safely isolated to this card; transcript remains usable.
  }

  override render() {
    if (this.state.hasError) {
      return (
        <div className="genui-alert genui-alert-danger" role="alert">
          <AlertCircle className="genui-alert-icon" aria-hidden="true" />
          <div className="genui-alert-body">
            <div className="genui-alert-title">{this.props.fallbackTitle}</div>
            <p className="genui-alert-message">{this.props.fallbackMessage}</p>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

export interface RenderUiCardProps {
  tool: ToolCall;
  disabled?: boolean;
  canOpenFile?: boolean;
  canOpenPanel?: boolean;
  canCreateTicketDraft?: boolean;
  resolveBaseSpec?: (targetToolId?: string) => AtelierUiSpec | undefined;
  getLiveCardState?: (targetToolId?: string) => StateModel | undefined;
  onCardStateChange?: (toolId: string, state: StateModel) => void;
  onOutput: (tool: ToolCall) => void;
  onLinkClick?: (url: string, event: MouseEvent<HTMLAnchorElement>) => void;
  onSendUiReply?: (text: string) => boolean | void;
  onOpenUiFile?: (path: string) => boolean | void;
  onOpenUiUrl?: (url: string) => void;
  onOpenUiPanel?: (target: UiPanelActionTarget, actionId?: string) => boolean | void;
  onCreateTicketDraft?: (draft: CreateTicketDraftActionParams) => boolean | void;
}

export function RenderUiCard({
  tool,
  disabled = false,
  canOpenFile = true,
  canOpenPanel = true,
  canCreateTicketDraft = true,
  resolveBaseSpec,
  getLiveCardState,
  onCardStateChange,
  onOutput,
  onLinkClick,
  onSendUiReply,
  onOpenUiFile,
  onOpenUiUrl,
  onOpenUiPanel,
  onCreateTicketDraft,
}: RenderUiCardProps) {
  const {
    t,
    showSpec,
    setShowSpec,
    copiedSpec,
    copyFormattedSpec,
    notice,
    parsed,
    stateStore,
    stableHandlers,
    bridgeValue,
    isLoading,
    streamingPreview,
    streamingStateStore,
    streamingBridgeValue,
    noopHandlers,
  } = useRenderUiCardController({
    tool,
    disabled,
    canOpenFile,
    canOpenPanel,
    canCreateTicketDraft,
    resolveBaseSpec,
    getLiveCardState,
    onCardStateChange,
    onLinkClick,
    onSendUiReply,
    onOpenUiFile,
    onOpenUiUrl,
    onOpenUiPanel,
    onCreateTicketDraft,
  });

  if (isLoading) {
    const pendingTitle = streamingPreview?.title ?? parseRenderUiTitleFromInput(tool.inputSummary);
    if (streamingPreview?.spec) {
      return (
        <section
          className="genui-frame is-loading is-streaming"
          data-transcript-kind="ui"
          data-transcript-order={tool.transcriptOrder}
          data-run-id={tool.runId}
          data-tool-id={tool.id}
          data-genui-streaming="true"
          aria-busy="true"
        >
          <div className="genui-chrome">
            <span className="genui-chrome-badge">
              <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
              <span>
                {pendingTitle ? `${t('genui.rendering')} · ${pendingTitle}` : t('genui.rendering')}
              </span>
              <span className="genui-chrome-meta">
                · {t('genui.elementCount', { count: streamingPreview.elementCount })}
              </span>
            </span>
          </div>
          <div className="genui-surface genui-surface-streaming" inert>
            <UiCardErrorBoundary
              key={`streaming:${tool.id}`}
              fallbackTitle={t('genui.errorTitle')}
              fallbackMessage={t('genui.renderCrash')}
            >
              <UiCardBridgeContext.Provider value={streamingBridgeValue}>
                <JSONUIProvider
                  registry={atelierUiRegistry}
                  store={streamingStateStore}
                  handlers={noopHandlers}
                >
                  <Renderer
                    spec={asRenderableSpec(streamingPreview.spec)}
                    registry={atelierUiRegistry}
                    loading={true}
                  />
                </JSONUIProvider>
              </UiCardBridgeContext.Provider>
            </UiCardErrorBoundary>
          </div>
          <div className="genui-streaming-tail" aria-hidden="true">
            <div className="genui-streaming-bar" />
          </div>
        </section>
      );
    }

    return (
      <section
        className="genui-frame is-loading"
        data-transcript-kind="ui"
        data-transcript-order={tool.transcriptOrder}
        data-run-id={tool.runId}
        data-tool-id={tool.id}
        aria-busy="true"
      >
        <div className="genui-chrome">
          <span className="genui-chrome-badge">
            <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
            <span>
              {pendingTitle ? `${t('genui.rendering')} · ${pendingTitle}` : t('genui.rendering')}
            </span>
          </span>
        </div>
        <div className="genui-skeleton" aria-hidden="true">
          <div className="genui-skeleton-line w-1/3" />
          <div className="genui-skeleton-grid">
            <div className="genui-skeleton-box" />
            <div className="genui-skeleton-box" />
            <div className="genui-skeleton-box" />
          </div>
          <div className="genui-skeleton-line w-full" />
        </div>
      </section>
    );
  }

  if (tool.status !== 'succeeded' || !parsed || !parsed.ok) {
    const errorMessage =
      tool.status !== 'succeeded'
        ? tool.output.trim() || t('genui.failedFallback')
        : parsed && !parsed.ok
          ? parsed.error
          : t('genui.failedFallback');
    return (
      <section
        className="genui-frame is-error"
        data-transcript-kind="ui"
        data-transcript-order={tool.transcriptOrder}
        data-run-id={tool.runId}
        data-tool-id={tool.id}
      >
        <div className="genui-alert genui-alert-danger" role="alert">
          <AlertCircle className="genui-alert-icon" aria-hidden="true" />
          <div className="genui-alert-body">
            <div className="genui-alert-title">{t('genui.errorTitle')}</div>
            <p className="genui-alert-message">{errorMessage}</p>
          </div>
          <Button type="button" variant="ghost" size="xs" onClick={() => onOutput(tool)}>
            {t('genui.viewOutput')}
          </Button>
        </div>
      </section>
    );
  }

  const { data } = parsed;
  const formattedSpec = showSpec ? JSON.stringify(data.spec, null, 2) : '';

  return (
    <section
      className="genui-frame"
      data-transcript-kind="ui"
      data-transcript-order={tool.transcriptOrder}
      data-run-id={tool.runId}
      data-tool-id={tool.id}
      aria-label={data.title ?? t('genui.cardLabel')}
    >
      <div className="genui-chrome">
        <span className="genui-chrome-badge">
          <Sparkles className="size-3.5" aria-hidden="true" />
          <span>{data.title ?? t('genui.cardLabel')}</span>
          <span className="genui-chrome-meta">
            · {t('genui.elementCount', { count: data.elementCount })}
          </span>
          {data.patchCount ? (
            <span className="genui-chrome-meta">
              · {t('genui.patchedCount', { count: data.patchCount })}
            </span>
          ) : null}
        </span>
        <div className="genui-chrome-actions">
          <Button
            type="button"
            variant="ghost"
            size="xs"
            data-preserve-scroll
            aria-expanded={showSpec}
            onClick={() => setShowSpec((prev) => !prev)}
          >
            <Code2 className="size-3.5" aria-hidden="true" />
            <span>{showSpec ? t('genui.hideSpec') : t('genui.inspectSpec')}</span>
          </Button>
        </div>
      </div>

      <UiCardErrorBoundary
        key={`final:${tool.id}`}
        fallbackTitle={t('genui.errorTitle')}
        fallbackMessage={t('genui.renderCrash')}
      >
        <UiCardBridgeContext.Provider value={bridgeValue}>
          <JSONUIProvider
            registry={atelierUiRegistry}
            store={stateStore}
            handlers={stableHandlers}
            onStateChange={() => {
              const snapshot = stateStore.getSnapshot();
              if (!transcriptToolBinding(tool)) cacheGenUiLiveState(tool.id, snapshot);
              onCardStateChange?.(tool.id, snapshot);
            }}
          >
            <div className="genui-surface">
              <Renderer spec={asRenderableSpec(data.spec)} registry={atelierUiRegistry} />
            </div>
          </JSONUIProvider>
        </UiCardBridgeContext.Provider>
      </UiCardErrorBoundary>

      {notice ? (
        <div
          className={cn('genui-toast', `genui-toast-${notice.tone}`)}
          role="status"
          aria-live="polite"
        >
          {notice.message}
        </div>
      ) : null}

      {showSpec ? (
        <div className="genui-spec-drawer">
          <div className="genui-spec-drawer-head">
            <span>{t('genui.specTitle')}</span>
            <Button
              type="button"
              variant="ghost"
              size="xs"
              onClick={() => copyFormattedSpec(formattedSpec)}
            >
              {copiedSpec ? (
                <Check className="size-3.5" aria-hidden="true" />
              ) : (
                <Copy className="size-3.5" aria-hidden="true" />
              )}
              <span>{copiedSpec ? t('genui.copiedSpec') : t('genui.copySpec')}</span>
            </Button>
          </div>
          <pre className="genui-spec-pre">
            <code>{formattedSpec}</code>
          </pre>
        </div>
      ) : null}
    </section>
  );
}
