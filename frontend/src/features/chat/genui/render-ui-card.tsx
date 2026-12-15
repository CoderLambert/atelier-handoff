/**
 * @file 在会话消息流中原位渲染 mcp__atelier__render_ui 交互式 UI 卡片。
 * @implementation 封装 JSONUIProvider、ref 代理避免 ActionProvider 陈旧闭包、ErrorBoundary 异常隔离、生成中骨架态、校验失败降级及可折叠 JSON Spec 检视器。
 * @updated 2026-12-14T00:22:00-08:00
 */
import {
  Component,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ErrorInfo,
  type MouseEvent,
  type ReactNode,
} from 'react';
import { AlertCircle, Check, Code2, Copy, Loader2, Sparkles } from 'lucide-react';
import type { ActionHandler } from '@json-render/core';
import { createStateStore, JSONUIProvider, Renderer, type StateModel } from '@json-render/react';
import type { ToolCall } from '@shared/types';
import {
  asRenderableSpec,
  type AtelierUiSpec,
  type CreateTicketDraftActionParams,
  type UiPanelActionTarget,
  parseRenderUiTitleFromInput,
  parseRenderUiToolOutput,
  parseStreamingRenderUiInput,
} from '@shared/ui-catalog';
import { Button } from '@components/ui/button';
import { cn } from '@components/ui/utils';
import { useUiTranslation } from '@/i18n';
import { writeClipboardText } from '@/utils/clipboard';
import {
  createUiActionHandlers,
  DEFAULT_REPLY_COOLDOWN_MS,
  extractUiOnlyStateKeys,
  type UiActionNotice,
} from './actions';
import { atelierUiRegistry, UiCardBridgeContext, type UiFieldValidationEntry } from './registry';

const MAX_CACHED_UI_CARDS = 200;
const genUiSpecCache = new Map<string, { sessionId: string; spec: AtelierUiSpec }>();
const genUiStateCache = new Map<string, StateModel>();

function setBounded<K, V>(map: Map<K, V>, key: K, value: V) {
  if (map.has(key)) map.delete(key);
  map.set(key, value);
  if (map.size > MAX_CACHED_UI_CARDS) {
    const oldest = map.keys().next().value;
    if (oldest !== undefined) map.delete(oldest);
  }
}

export function getCachedGenUiSpec(
  sessionId: string,
  targetToolId?: string,
): AtelierUiSpec | undefined {
  if (targetToolId) {
    const hit = genUiSpecCache.get(targetToolId);
    if (hit && hit.sessionId === sessionId) return hit.spec;
    return undefined;
  }
  const entries = [...genUiSpecCache.values()];
  for (let i = entries.length - 1; i >= 0; i -= 1) {
    if (entries[i]?.sessionId === sessionId) return entries[i]?.spec;
  }
  return undefined;
}

export function getCachedGenUiState(targetToolId?: string): StateModel | undefined {
  return targetToolId ? genUiStateCache.get(targetToolId) : undefined;
}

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

function mergePatchedInitialState(
  nextSpecState: Record<string, unknown> | undefined,
  inheritedLiveState: StateModel | undefined,
  baseSpecState: Record<string, unknown> | undefined,
): StateModel {
  const next = nextSpecState ? { ...nextSpecState } : {};
  if (!inheritedLiveState) return next;
  const merged: StateModel = { ...next };
  for (const [key, liveVal] of Object.entries(inheritedLiveState)) {
    const inNext = Object.hasOwn(next, key);
    const inBase = baseSpecState ? Object.hasOwn(baseSpecState, key) : false;
    const patchedChanged =
      inNext && (!inBase || JSON.stringify(next[key]) !== JSON.stringify(baseSpecState?.[key]));
    if (!patchedChanged) {
      merged[key] = liveVal;
    }
  }
  return merged;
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
  const { t } = useUiTranslation('chat');
  const [showSpec, setShowSpec] = useState(false);
  const [copiedSpec, setCopiedSpec] = useState(false);
  const [showValidationErrors, setShowValidationErrors] = useState(false);
  const [notice, setNotice] = useState<UiActionNotice | null>(null);
  const noticeTimer = useRef<number | null>(null);
  const copySpecTimer = useRef<number | null>(null);
  const replyLockedUntilRef = useRef(0);
  const fieldValidatorsRef = useRef(new Map<string, () => UiFieldValidationEntry>());

  useEffect(() => {
    replyLockedUntilRef.current = 0;
    setShowValidationErrors(false);
  }, [tool.id]);

  const registerFieldValidator = useCallback(
    (fieldId: string, validator: () => UiFieldValidationEntry) => {
      fieldValidatorsRef.current.set(fieldId, validator);
      return () => {
        fieldValidatorsRef.current.delete(fieldId);
      };
    },
    [],
  );

  const validateForm = useCallback(() => {
    const missingLabels: string[] = [];
    let valid = true;
    for (const check of fieldValidatorsRef.current.values()) {
      const res = check();
      if (!res.valid) {
        valid = false;
        if (res.label.trim()) missingLabels.push(res.label.trim());
      }
    }
    setShowValidationErrors(!valid);
    return { valid, missingLabels };
  }, []);

  const pushNotice = useCallback((next: UiActionNotice) => {
    setNotice(next);
    if (noticeTimer.current !== null && typeof window !== 'undefined') {
      window.clearTimeout(noticeTimer.current);
    }
    if (typeof window !== 'undefined') {
      noticeTimer.current = window.setTimeout(() => {
        setNotice(null);
        noticeTimer.current = null;
      }, 2800);
    }
  }, []);

  useEffect(
    () => () => {
      if (noticeTimer.current !== null && typeof window !== 'undefined') {
        window.clearTimeout(noticeTimer.current);
      }
      if (copySpecTimer.current !== null && typeof window !== 'undefined') {
        window.clearTimeout(copySpecTimer.current);
      }
    },
    [],
  );

  const parsed = useMemo(
    () => (tool.status === 'succeeded' ? parseRenderUiToolOutput(tool.output) : null),
    [tool.output, tool.status],
  );

  const prevSpecStateRef = useRef<{
    toolId: string;
    state: Record<string, unknown>;
  } | null>(null);
  const stateStore = useMemo(() => {
    const nextSpecState = parsed?.ok ? parsed.data.spec.state : undefined;
    const targetToolId = parsed?.ok ? parsed.data.targetToolId : undefined;
    const inherited = targetToolId
      ? (getLiveCardState?.(targetToolId) ?? getCachedGenUiState(targetToolId))
      : undefined;
    const baseSpec = targetToolId
      ? (resolveBaseSpec?.(targetToolId) ?? getCachedGenUiSpec(tool.sessionId, targetToolId))
      : undefined;
    const initial = mergePatchedInitialState(nextSpecState, inherited, baseSpec?.state);
    prevSpecStateRef.current = parsed?.ok
      ? { toolId: tool.id, state: nextSpecState ? { ...nextSpecState } : {} }
      : null;
    return createStateStore(initial);
    // Create store once per tool.id so incremental spec updates preserve unaffected user inputs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tool.id]);

  useEffect(() => {
    if (!parsed?.ok) return;
    const nextSpecState = parsed.data.spec.state ?? {};
    const prev = prevSpecStateRef.current;
    if (!prev || prev.toolId !== tool.id) {
      const inherited = parsed.data.targetToolId
        ? (getLiveCardState?.(parsed.data.targetToolId) ??
          getCachedGenUiState(parsed.data.targetToolId))
        : undefined;
      const baseSpec = parsed.data.targetToolId
        ? (resolveBaseSpec?.(parsed.data.targetToolId) ??
          getCachedGenUiSpec(tool.sessionId, parsed.data.targetToolId))
        : undefined;
      const merged = mergePatchedInitialState(nextSpecState, inherited, baseSpec?.state);
      for (const [key, value] of Object.entries(merged)) {
        stateStore.set(`/${key}`, value);
      }
      prevSpecStateRef.current = { toolId: tool.id, state: { ...nextSpecState } };
      return;
    }
    for (const [key, nextVal] of Object.entries(nextSpecState)) {
      const prevHad = Object.hasOwn(prev.state, key);
      const changedBySpec = !prevHad || JSON.stringify(prev.state[key]) !== JSON.stringify(nextVal);
      if (changedBySpec) {
        stateStore.set(`/${key}`, nextVal);
      }
    }
    prevSpecStateRef.current = { toolId: tool.id, state: { ...nextSpecState } };
  }, [getLiveCardState, parsed, resolveBaseSpec, stateStore, tool.id]);

  useEffect(() => {
    if (!parsed?.ok) return;
    setBounded(genUiSpecCache, tool.id, { sessionId: tool.sessionId, spec: parsed.data.spec });
    const snapshot = stateStore.getSnapshot();
    setBounded(genUiStateCache, tool.id, snapshot);
    onCardStateChange?.(tool.id, snapshot);
  }, [onCardStateChange, parsed, stateStore, tool.id, tool.sessionId]);

  const uiOnlyStateKeys = useMemo(
    () => (parsed?.ok ? extractUiOnlyStateKeys(parsed.data.spec) : undefined),
    [parsed],
  );

  const latestHandlers = useMemo(
    () =>
      createUiActionHandlers({
        disabled,
        canOpenFile,
        canOpenPanel,
        canCreateTicketDraft,
        getState: () => stateStore.getSnapshot(),
        uiOnlyStateKeys,
        validateForm,
        replyCooldownMs: DEFAULT_REPLY_COOLDOWN_MS,
        isReplyLocked: () => Date.now() < replyLockedUntilRef.current,
        onReplyDispatched: () => {
          replyLockedUntilRef.current = Date.now() + DEFAULT_REPLY_COOLDOWN_MS;
          setShowValidationErrors(false);
        },
        onSendReply: onSendUiReply,
        onOpenUrl: onOpenUiUrl,
        onOpenFile: onOpenUiFile,
        onOpenPanel: onOpenUiPanel,
        onCreateTicketDraft,
        onCopyText: async (text) => {
          try {
            await writeClipboardText(text);
            return true;
          } catch {
            return false;
          }
        },
        onNotify: pushNotice,
        labels: {
          replySent: t('genui.notice.replySent'),
          replyUnavailable: t('genui.notice.replyUnavailable'),
          replyDuplicate: t('genui.notice.replyDuplicate'),
          formatRequiredMissing: (fields) =>
            fields.length > 0
              ? t('genui.notice.requiredMissing', {
                  fields: fields.join(t('genui.listSeparator')),
                })
              : t('genui.notice.requiredMissingGeneric'),
          copied: t('genui.notice.copied'),
          copyFailed: t('genui.notice.copyFailed'),
          invalidUrl: t('genui.notice.invalidUrl'),
          urlOpened: t('genui.notice.urlOpened'),
          filePathCopied: t('genui.notice.filePathCopied'),
          fileUnavailable: t('genui.notice.fileUnavailable'),
          invalidFilePath: t('genui.notice.invalidFilePath'),
          panelOpened: t('genui.notice.panelOpened'),
          panelUnavailable: t('genui.notice.panelUnavailable'),
          invalidPanelAction: t('genui.notice.invalidPanelAction'),
          ticketDraftPrepared: t('genui.notice.ticketDraftPrepared'),
          ticketDraftUnavailable: t('genui.notice.ticketDraftUnavailable'),
          invalidTicketDraft: t('genui.notice.invalidTicketDraft'),
        },
      }),
    [
      canCreateTicketDraft,
      canOpenFile,
      canOpenPanel,
      disabled,
      onCreateTicketDraft,
      onOpenUiFile,
      onOpenUiPanel,
      onOpenUiUrl,
      onSendUiReply,
      pushNotice,
      stateStore,
      t,
      uiOnlyStateKeys,
      validateForm,
    ],
  );

  // @json-render/react ActionProvider snapshots `handlers` into useState on mount.
  // Delegate through a ref so disabled/locale/callback updates always take effect.
  const latestHandlersRef = useRef(latestHandlers);
  latestHandlersRef.current = latestHandlers;
  const stableHandlers = useMemo<Record<string, ActionHandler>>(
    () => ({
      validateForm: (params) => latestHandlersRef.current.validateForm?.(params),
      send_reply: (params) => latestHandlersRef.current.send_reply?.(params),
      copy_text: (params) => latestHandlersRef.current.copy_text?.(params),
      open_url: (params) => latestHandlersRef.current.open_url?.(params),
      open_file: (params) => latestHandlersRef.current.open_file?.(params),
      open_panel: (params) => latestHandlersRef.current.open_panel?.(params),
      create_ticket_draft: (params) => latestHandlersRef.current.create_ticket_draft?.(params),
    }),
    [],
  );

  const bridgeValue = useMemo(
    () => ({
      onLinkClick,
      showValidationErrors,
      registerFieldValidator,
    }),
    [onLinkClick, registerFieldValidator, showValidationErrors],
  );

  const isLoading = tool.status === 'running' || tool.status === 'awaiting_permission';
  const resolveStreamingBase = useCallback(
    (targetToolId?: string) =>
      resolveBaseSpec?.(targetToolId) ?? getCachedGenUiSpec(tool.sessionId, targetToolId),
    [resolveBaseSpec, tool.sessionId],
  );
  const streamingPreview = useMemo(
    () =>
      isLoading ? parseStreamingRenderUiInput(tool.inputSummary, resolveStreamingBase) : undefined,
    [isLoading, resolveStreamingBase, tool.inputSummary],
  );
  const streamingStateKey = streamingPreview?.spec?.state
    ? JSON.stringify(streamingPreview.spec.state)
    : '';
  const streamingStateStore = useMemo(() => {
    const initial: StateModel = streamingPreview?.spec?.state
      ? { ...streamingPreview.spec.state }
      : {};
    return createStateStore(initial);
    // Recreate preview store when streaming tool id or streamed state snapshot changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tool.id, streamingStateKey]);
  const streamingBridgeValue = useMemo(
    () => ({
      onLinkClick,
      showValidationErrors: false,
      registerFieldValidator: () => () => {},
    }),
    [onLinkClick],
  );
  const noopHandlers = useMemo<Record<string, ActionHandler>>(() => ({}), []);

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
              setBounded(genUiStateCache, tool.id, snapshot);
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
              onClick={() => {
                void writeClipboardText(formattedSpec).then(
                  () => {
                    setCopiedSpec(true);
                    if (copySpecTimer.current !== null && typeof window !== 'undefined') {
                      window.clearTimeout(copySpecTimer.current);
                    }
                    if (typeof window !== 'undefined') {
                      copySpecTimer.current = window.setTimeout(() => {
                        setCopiedSpec(false);
                        copySpecTimer.current = null;
                      }, 1600);
                    }
                  },
                  () => undefined,
                );
              }}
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
