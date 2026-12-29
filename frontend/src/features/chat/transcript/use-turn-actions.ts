/**
 * @file 稳定化会话轮次交互回调，避免历史消息因父组件闭包重建而重复渲染。
 * @implementation 通过 ref 在点击时读取最新处理器，同时把回调可用性作为稳定依赖传给 OrderedRun 和 LegacyMessageTurn。
 * @updated 2026-12-10T02:26:00-08:00
 */
import { useLayoutEffect, useMemo, useRef } from 'react';
import type { ChatLinkOpener } from '../chat-web-link-dialog';
import type { MessageDraftAction } from '../messages/actions';
import type { TurnActions } from './turns';

export interface TurnActionSource {
  onRetry: (id: string) => void;
  onTrace: (id: string) => void;
  onOpenSchedule?: (taskId: string) => void;
  onOpenLink?: ChatLinkOpener;
  onEditMessage?: MessageDraftAction;
  onQuoteMessage?: MessageDraftAction;
  onForkMessage?: (messageId: string) => void;
  onStartSideChat?: (messageId: string) => void;
  onRewindMessage?: MessageDraftAction;
  onSendUiReply?: (text: string) => boolean | void;
  onOpenUiFile?: (path: string) => boolean | void;
  onOpenUiPanel?: (target: string, actionId?: string) => boolean | void;
  onCreateTicketDraft?: (draft: {
    title: string;
    description: string;
    priority?: 'low' | 'medium' | 'high';
  }) => boolean | void;
}

export function useTurnActions(
  source: TurnActionSource,
  onPermission: TurnActions['onPermission'],
  onOutput: TurnActions['onOutput'],
  chooseWebLink: NonNullable<TurnActions['onLinkClick']>,
  openUiUrl: NonNullable<TurnActions['onOpenUiUrl']>,
): TurnActions {
  const current = useRef(source);
  useLayoutEffect(() => {
    current.current = source;
  }, [source]);
  const canEdit = Boolean(source.onEditMessage);
  const canQuote = Boolean(source.onQuoteMessage);
  const canFork = Boolean(source.onForkMessage);
  const canStartSideChat = Boolean(source.onStartSideChat);
  const canRewind = Boolean(source.onRewindMessage);
  const canOpenLink = Boolean(source.onOpenLink);
  const canSendUiReply = Boolean(source.onSendUiReply);
  const canOpenUiFileAction = Boolean(source.onOpenUiFile);
  const canOpenUiPanelAction = Boolean(source.onOpenUiPanel);
  const canCreateTicketDraftAction = Boolean(source.onCreateTicketDraft);
  return useMemo<TurnActions>(
    () => ({
      onRetry: (id) => current.current.onRetry(id),
      onTrace: (id) => current.current.onTrace(id),
      onOpenSchedule: (taskId) => current.current.onOpenSchedule?.(taskId),
      onEditMessage: canEdit ? (...args) => current.current.onEditMessage?.(...args) : undefined,
      onQuoteMessage: canQuote ? (...args) => current.current.onQuoteMessage?.(...args) : undefined,
      onStartSideChat: canStartSideChat ? (id) => current.current.onStartSideChat?.(id) : undefined,
      onForkMessage: canFork ? (id) => current.current.onForkMessage?.(id) : undefined,
      onRewindMessage: canRewind
        ? (...args) => current.current.onRewindMessage?.(...args)
        : undefined,
      onLinkClick: canOpenLink ? chooseWebLink : undefined,
      onOpenUiUrl: canOpenLink ? openUiUrl : undefined,
      onSendUiReply: canSendUiReply ? (text) => current.current.onSendUiReply?.(text) : undefined,
      onOpenUiFile: canOpenUiFileAction
        ? (path) => current.current.onOpenUiFile?.(path)
        : undefined,
      onOpenUiPanel: canOpenUiPanelAction
        ? (target, actionId) => current.current.onOpenUiPanel?.(target, actionId)
        : undefined,
      onCreateTicketDraft: canCreateTicketDraftAction
        ? (draft) => current.current.onCreateTicketDraft?.(draft)
        : undefined,
      onPermission,
      onOutput,
    }),
    [
      canEdit,
      canQuote,
      canFork,
      canStartSideChat,
      canRewind,
      canOpenLink,
      canSendUiReply,
      canOpenUiFileAction,
      canOpenUiPanelAction,
      canCreateTicketDraftAction,
      chooseWebLink,
      openUiUrl,
      onPermission,
      onOutput,
    ],
  );
}
