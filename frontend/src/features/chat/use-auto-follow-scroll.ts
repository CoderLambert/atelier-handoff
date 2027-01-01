/**
 * @file 管理对话滚动跟随、离底回底提示与新消息状态。
 * @implementation 结合方向与距底距离跟随流式内容，历史窗口主动回到底部时先刷新会话尾部。
 * @updated 2027-01-01T13:39:00+08:00
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type MouseEvent } from 'react';
import type { Message } from '@shared/types';
import type { Snapshot } from '@/api/types';

export interface ScrollMetrics {
  readonly scrollTop: number;
  readonly scrollHeight: number;
  readonly clientHeight: number;
}

export const NEAR_BOTTOM_THRESHOLD = 100;
export const AWAY_FROM_BOTTOM_THRESHOLD = 200;

export function distanceFromBottom({
  scrollTop,
  scrollHeight,
  clientHeight,
}: ScrollMetrics): number {
  return Math.max(0, scrollHeight - scrollTop - clientHeight);
}

export function resolveFollowStateOnScroll(
  wasNearBottom: boolean,
  previousScrollTop: number,
  metrics: ScrollMetrics,
): { nearBottom: boolean; awayFromBottom: boolean } {
  const distance = distanceFromBottom(metrics);
  const scrolledUp = metrics.scrollTop < previousScrollTop - 1;
  if (distance < NEAR_BOTTOM_THRESHOLD) {
    if (!wasNearBottom && scrolledUp) {
      return { nearBottom: false, awayFromBottom: false };
    }
    return { nearBottom: true, awayFromBottom: false };
  }
  // Stay locked when content grows downward faster than follow() runs without user scrolling up.
  if (wasNearBottom && !scrolledUp) {
    return { nearBottom: true, awayFromBottom: false };
  }
  return {
    nearBottom: false,
    awayFromBottom: distance >= AWAY_FROM_BOTTOM_THRESHOLD,
  };
}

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

const rememberedPositions = new Map<string, number>();
const rememberedPositionLimit = 64;

export function useAutoFollowScroll({
  messages,
  runs,
  tools,
  subagents,
  artifacts,
  permissions,
  scrollToBottomRequest = 0,
  positionKey,
  windowed = false,
  refreshTail,
}: Pick<Snapshot, 'messages' | 'runs' | 'tools' | 'subagents' | 'artifacts' | 'permissions'> & {
  scrollToBottomRequest?: number;
  positionKey: string;
  windowed?: boolean;
  refreshTail?: () => Promise<void>;
}) {
  const viewport = useRef<HTMLDivElement>(null);
  const thread = useRef<HTMLDivElement>(null);
  const nearBottom = useRef(true);
  const returningToTail = useRef(false);
  const lastScrollTop = useRef(0);
  const lastScrollRequest = useRef(scrollToBottomRequest);
  const lastUserMessage = useRef({
    count: messages.length,
    lastUserId: latestUserMessageId(messages),
  });
  const [unseen, setUnseen] = useState(false);
  const [awayFromBottom, setAwayFromBottom] = useState(false);

  const follow = useCallback(() => {
    const element = viewport.current;
    if (!element) return;
    element.scrollTop = element.scrollHeight;
    lastScrollTop.current = element.scrollTop;
  }, []);

  const scrollToBottom = useCallback(() => {
    if (refreshTail) {
      returningToTail.current = true;
      void refreshTail();
    } else {
      nearBottom.current = true;
      follow();
    }
    setUnseen(false);
    setAwayFromBottom(false);
  }, [follow, refreshTail]);

  const pauseFollow = useCallback(() => {
    returningToTail.current = false;
    nearBottom.current = false;
    const element = viewport.current;
    if (!element) return;
    lastScrollTop.current = element.scrollTop;
    setAwayFromBottom(distanceFromBottom(element) >= AWAY_FROM_BOTTOM_THRESHOLD);
  }, []);

  const handleScroll = useCallback(() => {
    const element = viewport.current;
    if (!element) return;
    if (refreshTail) {
      nearBottom.current = false;
      lastScrollTop.current = element.scrollTop;
      return;
    }
    const next = resolveFollowStateOnScroll(nearBottom.current, lastScrollTop.current, element);
    lastScrollTop.current = element.scrollTop;
    nearBottom.current = next.nearBottom;
    setAwayFromBottom(next.awayFromBottom);
    if (next.nearBottom) setUnseen(false);
  }, [refreshTail]);

  const handleClickCapture = useCallback((event: MouseEvent<HTMLDivElement>) => {
    if (event.target instanceof Element && event.target.closest('[data-preserve-scroll]')) {
      nearBottom.current = false;
    }
  }, []);

  useLayoutEffect(() => {
    const element = viewport.current;
    if (!element) return;
    const savedTop = windowed ? undefined : rememberedPositions.get(positionKey);
    nearBottom.current = savedTop === undefined;
    if (savedTop !== undefined) {
      element.scrollTop = savedTop;
      lastScrollTop.current = element.scrollTop;
    }
    return () => {
      rememberedPositions.delete(positionKey);
      if (windowed || nearBottom.current) return;
      rememberedPositions.set(positionKey, lastScrollTop.current);
      if (rememberedPositions.size > rememberedPositionLimit) {
        const oldest = rememberedPositions.keys().next().value;
        if (oldest !== undefined) rememberedPositions.delete(oldest);
      }
    };
  }, [positionKey, windowed]);

  useLayoutEffect(() => {
    const nextUserMessage = {
      count: messages.length,
      lastUserId: latestUserMessageId(messages),
    };
    const requested = scrollToBottomRequest !== lastScrollRequest.current;
    const appendedUser =
      !windowed && hasAppendedUserMessage(lastUserMessage.current, nextUserMessage);
    lastScrollRequest.current = scrollToBottomRequest;
    lastUserMessage.current = nextUserMessage;

    if (!viewport.current) return;
    if (requested || appendedUser) {
      scrollToBottom();
      return;
    }
    if (!refreshTail && (nearBottom.current || returningToTail.current)) {
      returningToTail.current = false;
      nearBottom.current = true;
      follow();
      setAwayFromBottom(false);
    } else {
      if (!refreshTail) setUnseen(true);
      setAwayFromBottom(distanceFromBottom(viewport.current) >= AWAY_FROM_BOTTOM_THRESHOLD);
    }
  }, [
    messages,
    runs,
    tools,
    subagents,
    artifacts,
    permissions,
    scrollToBottomRequest,
    follow,
    scrollToBottom,
    refreshTail,
    windowed,
  ]);

  useEffect(() => {
    const element = viewport.current;
    const content = thread.current;
    if (!element || !content || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => {
      if (!refreshTail && nearBottom.current) {
        follow();
        setAwayFromBottom(false);
      } else {
        setAwayFromBottom(distanceFromBottom(element) >= AWAY_FROM_BOTTOM_THRESHOLD);
      }
    });
    observer.observe(content);
    observer.observe(element);
    return () => observer.disconnect();
  }, [follow, refreshTail]);

  return {
    viewport,
    thread,
    unseen,
    awayFromBottom,
    scrollToBottom,
    pauseFollow,
    handleScroll,
    handleClickCapture,
  };
}
