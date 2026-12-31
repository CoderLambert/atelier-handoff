/**
 * @file 提供长会话用户提问目录浮层与上一条/下一条快捷跳转控制。
 * @implementation 单遍索引当前会话的提问节点，按消息顺序同步滚动计数，支持目录与 Alt+↑/↓ 定位。
 * @updated 2027-01-01T02:37:30+08:00
 */
import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { ArrowDown, ChevronDown, ChevronUp, ListTree } from 'lucide-react';
import type { Message, Permission } from '@shared/types';
import { Button } from '@components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@components/ui/popover';
import { cn } from '@components/ui/utils';
import { useUiTranslation } from '@/i18n';
import { formatMessageTime } from './turn-parts';
import {
  adjacentTurnIndex,
  buildTurnOutlineItems,
  formatTurnCounter,
  formatTurnIndex,
} from './turn-navigator-model';
import { AppTooltip } from '@components/ui/tooltip';

interface TurnNavigatorProps {
  messages: readonly Message[];
  viewport: RefObject<HTMLDivElement | null>;
  timeFormat: Intl.DateTimeFormat;
  sideChat?: boolean;
  onBeforeJump: () => void;
}

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  if (target.closest('[role="dialog"], [role="alertdialog"]')) return true;
  if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) return true;
  return Boolean(target.closest('[contenteditable="true"]'));
}

function userMessageElements(container: HTMLElement) {
  const nodes = new Map<string, HTMLElement>();
  // Only index this viewport, and read its current nodes even after a transcript refresh.
  for (const node of container.getElementsByClassName('user-message')) {
    if (!(node instanceof HTMLElement)) continue;
    const id = node.dataset.messageId;
    if (id && !nodes.has(id)) nodes.set(id, node);
  }
  return nodes;
}

function findVisibleTurnIndex(container: HTMLElement, ids: readonly string[]): number {
  const viewportRect = container.getBoundingClientRect();
  const threshold = viewportRect.top + Math.min(140, viewportRect.height * 0.25);
  const atBottom = container.scrollHeight - container.scrollTop - container.clientHeight <= 2;
  const nodes = userMessageElements(container);
  let active = 0;
  for (let index = 0; index < ids.length; index += 1) {
    const id = ids[index];
    if (!id) continue;
    const node = nodes.get(id);
    if (!node) continue;
    const top = node.getBoundingClientRect().top;
    if (top <= threshold || (atBottom && top < viewportRect.bottom)) {
      active = index;
    } else {
      break;
    }
  }
  return active;
}

export function TurnNavigator({
  messages,
  viewport,
  timeFormat,
  sideChat,
  onBeforeJump,
}: TurnNavigatorProps) {
  const { t } = useUiTranslation('chat');
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const closingForJump = useRef(false);
  const highlightTimer = useRef<number | undefined>(undefined);
  const highlightedNode = useRef<HTMLElement | null>(null);

  const items = useMemo(() => buildTurnOutlineItems(messages), [messages]);
  const ids = useMemo(() => items.map((item) => item.id), [items]);

  const syncActiveIndex = useCallback(() => {
    const container = viewport.current;
    if (!container || ids.length === 0) return 0;
    const index = findVisibleTurnIndex(container, ids);
    setActiveIndex(index);
    return index;
  }, [viewport, ids]);

  const jumpToIndex = useCallback(
    (index: number) => {
      const container = viewport.current;
      const targetItem = items[index];
      if (!container || !targetItem) return;
      const node = userMessageElements(container).get(targetItem.id);
      if (!node) return;
      onBeforeJump();
      const targetTop =
        container.scrollTop +
        (node.getBoundingClientRect().top - container.getBoundingClientRect().top) -
        20;
      container.scrollTo({ top: Math.max(0, targetTop), behavior: 'smooth' });
      setActiveIndex(index);
      setOpen((wasOpen) => {
        if (wasOpen) closingForJump.current = true;
        return false;
      });

      if (highlightedNode.current) {
        delete highlightedNode.current.dataset.jumpTarget;
      }
      if (highlightTimer.current !== undefined) {
        window.clearTimeout(highlightTimer.current);
      }
      node.dataset.jumpTarget = 'true';
      highlightedNode.current = node;
      highlightTimer.current = window.setTimeout(() => {
        if (highlightedNode.current === node) {
          delete node.dataset.jumpTarget;
          highlightedNode.current = null;
        }
      }, 1400);
    },
    [items, viewport, onBeforeJump],
  );

  const step = useCallback(
    (direction: -1 | 1) => {
      const current = syncActiveIndex();
      const next = adjacentTurnIndex(current, items.length, direction);
      if (next !== undefined) jumpToIndex(next);
    },
    [syncActiveIndex, items.length, jumpToIndex],
  );

  useEffect(() => {
    const container = viewport.current;
    if (!container || items.length < 2) return;
    const onScroll = () => {
      setActiveIndex(findVisibleTurnIndex(container, ids));
    };
    onScroll();
    container.addEventListener('scroll', onScroll, { passive: true });
    return () => container.removeEventListener('scroll', onScroll);
  }, [viewport, ids, items.length]);

  useEffect(() => {
    if (sideChat || items.length < 2) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (
        !event.altKey ||
        event.ctrlKey ||
        event.metaKey ||
        event.shiftKey ||
        isEditableTarget(event.target)
      ) {
        return;
      }
      if (event.key === 'ArrowUp') {
        event.preventDefault();
        step(-1);
      } else if (event.key === 'ArrowDown') {
        event.preventDefault();
        step(1);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [sideChat, items.length, step]);

  useEffect(() => {
    return () => {
      if (highlightTimer.current !== undefined) window.clearTimeout(highlightTimer.current);
      if (highlightedNode.current) delete highlightedNode.current.dataset.jumpTarget;
    };
  }, []);

  if (items.length < 2) return null;

  const clampedActive = Math.min(activeIndex, items.length - 1);
  const counterText = formatTurnCounter(clampedActive + 1, items.length);

  return (
    <div className="chat-turn-nav-anchor">
      <div className="chat-turn-nav" role="navigation" aria-label={t('conversation.turnNavLabel')}>
        <AppTooltip content={t('conversation.prevPrompt')} side="top">
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            className="chat-turn-nav-step"
            disabled={clampedActive <= 0}
            aria-label={t('conversation.prevPrompt')}

            onClick={() => step(-1)}
          >
            <ChevronUp aria-hidden="true" />
          </Button>
        </AppTooltip>
        <Popover
          open={open}
          onOpenChange={(nextOpen) => {
            if (nextOpen) {
              closingForJump.current = false;
              syncActiveIndex();
            }
            setOpen(nextOpen);
          }}
        >
          <AppTooltip content={t('conversation.promptOutline')} side="top">
            <PopoverTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                size="xs"
                className="chat-turn-nav-trigger"
                aria-label={t('conversation.promptOutline')}
              >
                <ListTree className="size-3.5" aria-hidden="true" />
                <span className="chat-turn-nav-count">{counterText}</span>
              </Button>
            </PopoverTrigger>
          </AppTooltip>
          <PopoverContent
            align="end"
            sideOffset={6}
            className="chat-turn-nav-popover"
            onCloseAutoFocus={(event) => {
              if (!closingForJump.current) return;
              event.preventDefault();
              closingForJump.current = false;
            }}
          >
            <div className="chat-turn-nav-header">
              <span>{t('conversation.promptOutline')}</span>
              <span className="chat-turn-nav-shortcut">{t('conversation.turnNavShortcut')}</span>
            </div>
            <ol className="chat-turn-nav-list">
              {items.map((item, index) => (
                <li key={item.id}>
                  <button
                    type="button"
                    className={cn('chat-turn-nav-item', index === clampedActive && 'is-active')}
                    onClick={() => jumpToIndex(index)}
                  >
                    <span className="chat-turn-nav-index">{formatTurnIndex(item.index)}</span>
                    <span className="chat-turn-nav-preview">
                      {item.preview || t('conversation.emptyPromptPreview')}
                    </span>
                    <time className="chat-turn-nav-time" dateTime={item.createdAt}>
                      {formatMessageTime(item.createdAt, timeFormat)}
                    </time>
                  </button>
                </li>
              ))}
            </ol>
          </PopoverContent>
        </Popover>
        <AppTooltip content={t('conversation.nextPrompt')} side="top">
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            className="chat-turn-nav-step"
            disabled={clampedActive >= items.length - 1}
            aria-label={t('conversation.nextPrompt')}

            onClick={() => step(1)}
          >
            <ChevronDown aria-hidden="true" />
          </Button>
        </AppTooltip>
      </div>
    </div>
  );
}

export function ScrollToBottomButton({
  unseen,
  awayFromBottom,
  permissions,
  onClick,
}: {
  unseen: boolean;
  awayFromBottom: boolean;
  permissions: readonly Permission[];
  onClick: () => void;
}) {
  const { t } = useUiTranslation('chat');
  if (!unseen && !awayFromBottom) return null;
  const label = unseen
    ? permissions.some((item) => item.status === 'pending')
      ? t('conversation.pendingApproval')
      : t('conversation.newMessages')
    : t('conversation.scrollToBottom');
  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      className="new-messages"
      data-unseen={unseen || undefined}
      onClick={onClick}
    >
      <ArrowDown data-icon="inline-start" aria-hidden="true" />
      {label}
    </Button>
  );
}
