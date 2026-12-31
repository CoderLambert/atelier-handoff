/**
 * @file 管理对话滚动跟随、离底回底提示与新消息状态。
 * @implementation 结合滚动方向与距底距离避免流式内容撑高时误脱钩；支持离底常驻回底按钮、标记展开暂停跟随、发送消息后强制回底，并在渲染进程内恢复各会话位置。
 * @updated 2027-01-01T02:14:35+08:00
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
}: Pick<Snapshot, 'messages' | 'runs' | 'tools' | 'subagents' | 'artifacts' | 'permissions'> & {
  scrollToBottomRequest?: number;
  positionKey: string;
}) {
  const viewport = useRef<HTMLDivElement>(null);
  const thread = useRef<HTMLDivElement>(null);
  const nearBottom = useRef(true);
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
    nearBottom.current = true;
    follow();
    setUnseen(false);
    setAwayFromBottom(false);
  }, [follow]);

  const pauseFollow = useCallback(() => {
    nearBottom.current = false;
    const element = viewport.current;
    if (!element) return;
    lastScrollTop.current = element.scrollTop;
    setAwayFromBottom(distanceFromBottom(element) >= AWAY_FROM_BOTTOM_THRESHOLD);
  }, []);

  const handleScroll = useCallback(() => {
    const element = viewport.current;
    if (!element) return;
    const next = resolveFollowStateOnScroll(nearBottom.current, lastScrollTop.current, element);
    lastScrollTop.current = element.scrollTop;
    nearBottom.current = next.nearBottom;
    setAwayFromBottom(next.awayFromBottom);
    if (next.nearBottom) setUnseen(false);
  }, []);

  const handleClickCapture = useCallback((event: MouseEvent<HTMLDivElement>) => {
    if (event.target instanceof Element && event.target.closest('[data-preserve-scroll]')) {
      nearBottom.current = false;
    }
  }, []);

  useLayoutEffect(() => {
    const element = viewport.current;
    if (!element) return;
    const savedTop = rememberedPositions.get(positionKey);
    nearBottom.current = savedTop === undefined;
    if (savedTop !== undefined) {
      element.scrollTop = savedTop;
      lastScrollTop.current = element.scrollTop;
    }
    return () => {
      rememberedPositions.delete(positionKey);
      if (nearBottom.current) return;
      rememberedPositions.set(positionKey, lastScrollTop.current);
      if (rememberedPositions.size > rememberedPositionLimit) {
        const oldest = rememberedPositions.keys().next().value;
        if (oldest !== undefined) rememberedPositions.delete(oldest);
      }
    };
  }, [positionKey]);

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
      setAwayFromBottom(false);
      follow();
      return;
    }
    if (nearBottom.current) {
      follow();
      setAwayFromBottom(false);
    } else {
      setUnseen(true);
      setAwayFromBottom(distanceFromBottom(viewport.current) >= AWAY_FROM_BOTTOM_THRESHOLD);
    }
  }, [messages, runs, tools, subagents, artifacts, permissions, scrollToBottomRequest, follow]);

  useEffect(() => {
    const element = viewport.current;
    const content = thread.current;
    if (!element || !content || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => {
      if (nearBottom.current) {
        follow();
        setAwayFromBottom(false);
      } else {
        setAwayFromBottom(distanceFromBottom(element) >= AWAY_FROM_BOTTOM_THRESHOLD);
      }
    });
    observer.observe(content);
    observer.observe(element);
    return () => observer.disconnect();
  }, [follow]);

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
