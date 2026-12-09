/**
 * @file 管理对话滚动跟随和新消息提示。
 * @implementation 观察实际视口和消息高度，标记过的展开交互会暂停自动跟随；用户发送新消息或显式触发回底时会重新锁定到底部。
 * @updated 2026-12-09T11:55:00+08:00
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type MouseEvent } from 'react';
import type { Message } from '@shared/types';
import type { Snapshot } from '@/api/types';

export function latestUserMessageId(messages: readonly Message[]): string | undefined {
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    if (messages[index]?.role === 'user') return messages[index]?.id;
  }
  return undefined;
}

export function hasAppendedUserMessage(
  previous: { count: number; lastUserId: string | undefined },
  next: { count: number; lastUserId: string | undefined },
): boolean {
  return Boolean(
    next.lastUserId && next.lastUserId !== previous.lastUserId && next.count > previous.count,
  );
}

export function useAutoFollowScroll({
  messages,
  runs,
  tools,
  subagents,
  artifacts,
  permissions,
  scrollToBottomRequest = 0,
}: Pick<Snapshot, 'messages' | 'runs' | 'tools' | 'subagents' | 'artifacts' | 'permissions'> & {
  scrollToBottomRequest?: number;
}) {
  const viewport = useRef<HTMLDivElement>(null);
  const thread = useRef<HTMLDivElement>(null);
  const nearBottom = useRef(true);
  const lastScrollRequest = useRef(scrollToBottomRequest);
  const lastUserMessage = useRef({
    count: messages.length,
    lastUserId: latestUserMessageId(messages),
  });
  const [unseen, setUnseen] = useState(false);

  const follow = useCallback(() => {
    const element = viewport.current;
    if (element) element.scrollTop = element.scrollHeight;
  }, []);

  const scrollToBottom = useCallback(() => {
    nearBottom.current = true;
    follow();
    setUnseen(false);
  }, [follow]);

  const handleScroll = useCallback(() => {
    const element = viewport.current;
    if (!element) return;
    nearBottom.current = element.scrollHeight - element.scrollTop - element.clientHeight < 100;
    if (nearBottom.current) setUnseen(false);
  }, []);

  const handleClickCapture = useCallback((event: MouseEvent<HTMLDivElement>) => {
    if (event.target instanceof Element && event.target.closest('[data-preserve-scroll]')) {
      nearBottom.current = false;
    }
  }, []);

  useLayoutEffect(() => {
    const nextUserMessage = {
      count: messages.length,
      lastUserId: latestUserMessageId(messages),
    };
    const requested = scrollToBottomRequest !== lastScrollRequest.current;
    const appendedUser = hasAppendedUserMessage(lastUserMessage.current, nextUserMessage);
    lastScrollRequest.current = scrollToBottomRequest;
    lastUserMessage.current = nextUserMessage;

    if (!viewport.current) return;
    if (requested || appendedUser) {
      nearBottom.current = true;
      setUnseen(false);
      follow();
      return;
    }
    if (nearBottom.current) follow();
    else setUnseen(true);
  }, [messages, runs, tools, subagents, artifacts, permissions, scrollToBottomRequest, follow]);

  useEffect(() => {
    const element = viewport.current;
    const content = thread.current;
    if (!element || !content || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => {
      if (nearBottom.current) follow();
    });
    observer.observe(content);
    observer.observe(element);
    return () => observer.disconnect();
  }, [follow]);

  return { viewport, thread, unseen, scrollToBottom, handleScroll, handleClickCapture };
}
