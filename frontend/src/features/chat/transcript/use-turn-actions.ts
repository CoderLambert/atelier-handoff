/**
 * @file 稳定化会话轮次交互回调，避免历史消息因父组件闭包重建而重复渲染。
 * @implementation 通过 ref 在点击时读取最新处理器，同时把回调可用性作为稳定依赖传给 OrderedRun 和 LegacyMessageTurn。
 * @updated 2027-01-01T18:28:00+08:00
 */
import { useLayoutEffect, useMemo, useRef } from 'react';
import type { ChatLinkOpener } from '../chat-web-link-dialog';
import { parseChatMarkdownLinkTarget, type ChatFileLinkLocation } from './markdown-link-target';
import type { MessageDraftAction } from '../messages/actions';
import type { TurnActions } from './turns';

export interface TurnActionSource {
  projectPath?: string;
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
  onOpenUiFile?: (path: string, location?: ChatFileLinkLocation) => boolean | void;
  onInvalidFileLink?: (rawHref: string) => void;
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
  const canInvalidFileLink = Boolean(source.onInvalidFileLink);
  const canHandleLink = canOpenLink || canOpenUiFileAction || canInvalidFileLink;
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
      onLinkClick: canHandleLink
        ? (url, event) => {
            const target = parseChatMarkdownLinkTarget(url, current.current.projectPath);
            if (target.kind === 'web') {
              if (current.current.onOpenLink) chooseWebLink(target.url, event);
              return;
            }
            if (target.kind === 'file') {
              current.current.onOpenUiFile?.(target.path, {
                ...(target.line !== undefined ? { line: target.line } : {}),
                ...(target.column !== undefined ? { column: target.column } : {}),
              });
              return;
            }
            current.current.onInvalidFileLink?.(url);
          }
        : undefined,
      onOpenUiUrl: canOpenLink ? openUiUrl : undefined,
      onSendUiReply: canSendUiReply ? (text) => current.current.onSendUiReply?.(text) : undefined,
      onOpenUiFile: canOpenUiFileAction
        ? (path, location) => current.current.onOpenUiFile?.(path, location)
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
      canHandleLink,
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
