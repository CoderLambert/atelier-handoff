/**
 * @file 提供 RenderUiCard 的增量补丁状态同步、流式预览解析与稳定动作代理控制器 Hook。
 * @implementation 将状态存储、字段校验注册与 ref 代理闭包从 render-ui-card.tsx 视图组件中抽离。
 * @updated 2027-01-01T14:00:00+08:00
 */
import { useCallback, useEffect, useMemo, useRef, useState, type MouseEvent } from 'react';
import type { ActionHandler } from '@json-render/core';
import { createStateStore, type StateModel } from '@json-render/react';
import type { ToolCall } from '@shared/types';
import {
  type AtelierUiSpec,
  type CreateTicketDraftActionParams,
  type UiPanelActionTarget,
  parseRenderUiToolOutput,
  parseStreamingRenderUiInput,
} from '@shared/ui-catalog';
import { useUiTranslation } from '@/i18n';
import { writeClipboardText } from '@/utils/clipboard';
import { transcriptToolBinding } from '@/use-query/sessions/transcript-receipt';
import {
  createUiActionHandlers,
  DEFAULT_REPLY_COOLDOWN_MS,
  extractUiOnlyStateKeys,
  type UiActionNotice,
} from './actions';
import type { UiFieldValidationEntry } from './registry';
import {
  cacheGenUiLiveState,
  cacheGenUiSpec,
  getCachedGenUiSpec,
  resolveMergedCardState,
} from './render-ui-card-state';

export interface RenderUiCardControllerInput {
  tool: ToolCall;
  disabled: boolean;
  canOpenFile: boolean;
  canOpenPanel: boolean;
  canCreateTicketDraft: boolean;
  resolveBaseSpec?: (targetToolId?: string) => AtelierUiSpec | undefined;
  getLiveCardState?: (targetToolId?: string) => StateModel | undefined;
  onCardStateChange?: (toolId: string, state: StateModel) => void;
  onLinkClick?: (url: string, event: MouseEvent<HTMLAnchorElement>) => void;
  onSendUiReply?: (text: string) => boolean | void;
  onOpenUiFile?: (path: string) => boolean | void;
  onOpenUiUrl?: (url: string) => void;
  onOpenUiPanel?: (target: UiPanelActionTarget, actionId?: string) => boolean | void;
  onCreateTicketDraft?: (draft: CreateTicketDraftActionParams) => boolean | void;
}

export function useRenderUiCardController({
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
}: RenderUiCardControllerInput) {
  const { t } = useUiTranslation('chat');
  const scoped = Boolean(transcriptToolBinding(tool));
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
    if (noticeTimer.current !== null && typeof window !== 'undefined')
      window.clearTimeout(noticeTimer.current);
    if (typeof window !== 'undefined') {
      noticeTimer.current = window.setTimeout(() => {
        setNotice(null);
        noticeTimer.current = null;
      }, 2800);
    }
  }, []);

  const copyFormattedSpec = useCallback((formattedSpec: string) => {
    void writeClipboardText(formattedSpec).then(
      () => {
        setCopiedSpec(true);
        if (copySpecTimer.current !== null && typeof window !== 'undefined')
          window.clearTimeout(copySpecTimer.current);
        if (typeof window !== 'undefined') {
          copySpecTimer.current = window.setTimeout(() => {
            setCopiedSpec(false);
            copySpecTimer.current = null;
          }, 1600);
        }
      },
      () => undefined,
    );
  }, []);

  useEffect(
    () => () => {
      if (typeof window === 'undefined') return;
      if (noticeTimer.current !== null) window.clearTimeout(noticeTimer.current);
      if (copySpecTimer.current !== null) window.clearTimeout(copySpecTimer.current);
    },
    [],
  );

  const parsed = useMemo(
    () => (tool.status === 'succeeded' ? parseRenderUiToolOutput(tool.output) : null),
    [tool.output, tool.status],
  );

  const prevSpecStateRef = useRef<{ toolId: string; state: Record<string, unknown> } | null>(null);
  const stateStore = useMemo(() => {
    const nextSpecState = parsed?.ok ? parsed.data.spec.state : undefined;
    const targetToolId = parsed?.ok ? parsed.data.targetToolId : undefined;
    const initial = scoped
      ? nextSpecState
      : resolveMergedCardState(
          tool.sessionId,
          targetToolId,
          nextSpecState,
          getLiveCardState,
          resolveBaseSpec,
        );
    prevSpecStateRef.current = parsed?.ok
      ? { toolId: tool.id, state: nextSpecState ? { ...nextSpecState } : {} }
      : null;
    return createStateStore(initial ?? {});
    // Create store once per tool.id so incremental spec updates preserve unaffected user inputs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tool.id]);

  useEffect(() => {
    if (!parsed?.ok) return;
    const nextSpecState = parsed.data.spec.state ?? {};
    const prev = prevSpecStateRef.current;
    if (!prev || prev.toolId !== tool.id) {
      const merged = scoped
        ? nextSpecState
        : resolveMergedCardState(
            tool.sessionId,
            parsed.data.targetToolId,
            nextSpecState,
            getLiveCardState,
            resolveBaseSpec,
          );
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
  }, [getLiveCardState, parsed, resolveBaseSpec, scoped, stateStore, tool.id, tool.sessionId]);

  useEffect(() => {
    if (!parsed?.ok) return;
    const snapshot = stateStore.getSnapshot();
    if (!scoped) {
      cacheGenUiSpec(tool.id, tool.sessionId, parsed.data.spec);
      cacheGenUiLiveState(tool.id, snapshot);
    }
    onCardStateChange?.(tool.id, snapshot);
  }, [onCardStateChange, parsed, scoped, stateStore, tool.id, tool.sessionId]);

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
    () => ({ onLinkClick, showValidationErrors, registerFieldValidator }),
    [onLinkClick, registerFieldValidator, showValidationErrors],
  );

  const isLoading = tool.status === 'running' || tool.status === 'awaiting_permission';
  const resolveStreamingBase = useCallback(
    (targetToolId?: string) =>
      scoped
        ? undefined
        : (resolveBaseSpec?.(targetToolId) ?? getCachedGenUiSpec(tool.sessionId, targetToolId)),
    [resolveBaseSpec, scoped, tool.sessionId],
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
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tool.id, streamingStateKey]);
  const streamingBridgeValue = useMemo(
    () => ({ onLinkClick, showValidationErrors: false, registerFieldValidator: () => () => {} }),
    [onLinkClick],
  );
  const noopHandlers = useMemo<Record<string, ActionHandler>>(() => ({}), []);

  return {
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
  };
}
