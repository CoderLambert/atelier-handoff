/**
 * @file 提供长会话用户提问目录浮层与上一条/下一条快捷跳转控制。
 * @implementation 索引可见提问并按需读取早期目录，支持从菜单和 Alt+↑/↓ 定位页外提问。
 * @updated 2027-01-01T13:39:00+08:00
 */
import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { ArrowDown, ChevronDown, ChevronUp, ListTree } from 'lucide-react';
import type { Message, Permission } from '@shared/types';
import type { useTranscriptQuestions } from '@/use-query/sessions/transcript-context';
import type { TranscriptJump } from './virtual-thread';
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
  onJump?: (request: TranscriptJump) => Promise<boolean>;
  questions?: ReturnType<typeof useTranscriptQuestions>;
  onRequestQuestions?: () => void;
  historyAvailable?: boolean;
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

function findVisibleTurnIndex(container: HTMLElement, indices: ReadonlyMap<string, number>) {
  const viewportRect = container.getBoundingClientRect();
  const threshold = viewportRect.top + Math.min(140, viewportRect.height * 0.25);
  const atBottom = container.scrollHeight - container.scrollTop - container.clientHeight <= 2;
  const nodes = userMessageElements(container);
  let active: number | undefined;
  for (const [id, node] of nodes) {
    const index = indices.get(id);
    if (index === undefined) continue;
    const top = node.getBoundingClientRect().top;
    if (top <= threshold || (atBottom && top < viewportRect.bottom)) {
      active = Math.max(active ?? index, index);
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
  onJump,
  questions,
  onRequestQuestions,
  historyAvailable,
}: TurnNavigatorProps) {
  const { t } = useUiTranslation('chat');
  const [open, setOpen] = useState(false);
  const [activeId, setActiveId] = useState<string>();
  const [unavailable, setUnavailable] = useState(false);
  const jumpSequence = useRef(0);
  const questionItems = questions?.items;
  const firstIndexedId = questionItems?.[0]?.id;
  const awaitingOlder = useRef<
    { anchor: string | undefined; firstIndexedId: string | undefined } | undefined
  >(undefined);
  const canRequestEarlier = Boolean(
    onJump && (questions?.hasOlder || (!firstIndexedId && historyAvailable)),
  );
  const closingForJump = useRef(false);
  const highlightTimer = useRef<number | undefined>(undefined);
  const highlightedNode = useRef<HTMLElement | null>(null);

  const items = useMemo(() => {
    if (!questionItems?.length) return buildTurnOutlineItems(messages);
    const prompts = new Map(
      questionItems.map((item) => [item.id, { ...item, role: 'user' as const }]),
    );
    for (const message of messages) {
      if (message.role === 'user') prompts.set(message.id, { ...message, role: 'user' });
    }
    return buildTurnOutlineItems(
      [...prompts.values()].sort((left, right) => left.createdAt.localeCompare(right.createdAt)),
    );
  }, [messages, questionItems]);
  const indices = useMemo(() => new Map(items.map((item, index) => [item.id, index])), [items]);

  const syncActiveIndex = useCallback(() => {
    const container = viewport.current;
    if (!container || indices.size === 0) return undefined;
    const index = findVisibleTurnIndex(container, indices);
    const id = index === undefined ? undefined : items[index]?.id;
    if (id) setActiveId(id);
    return index;
  }, [viewport, indices, items]);

  const clampedActive = activeId ? (indices.get(activeId) ?? 0) : 0;
  const jumpToIndex = useCallback(
    (index: number) => {
      const container = viewport.current;
      const targetItem = items[index];
      if (!container || !targetItem) return;
      const seq = ++jumpSequence.current;
      const complete = (node: HTMLElement) => {
        if (seq !== jumpSequence.current) return;
        if (highlightedNode.current) delete highlightedNode.current.dataset.jumpTarget;
        if (highlightTimer.current !== undefined) window.clearTimeout(highlightTimer.current);
        node.dataset.jumpTarget = 'true';
        highlightedNode.current = node;
        highlightTimer.current = window.setTimeout(() => {
          if (highlightedNode.current === node) {
            delete node.dataset.jumpTarget;
            highlightedNode.current = null;
          }
        }, 1400);
        if (onJump) {
          node.tabIndex = -1;
          node.focus({ preventScroll: true });
        }
      };

      setUnavailable(false);
      if (onJump) {
        onBeforeJump();
        void onJump({
          messageId: targetItem.id,
          complete: (node) => {
            if (seq !== jumpSequence.current) return;
            setActiveId(targetItem.id);
            setOpen((wasOpen) => {
              if (wasOpen) closingForJump.current = true;
              return false;
            });
            complete(node);
          },
        }).then(
          (found) => {
            if (!found && seq === jumpSequence.current) setUnavailable(true);
          },
          () => {
            if (seq === jumpSequence.current) setUnavailable(true);
          },
        );
        return;
      }

      const node = userMessageElements(container).get(targetItem.id);
      if (!node) return;
      onBeforeJump();
      const targetTop =
        container.scrollTop +
        node.getBoundingClientRect().top -
        container.getBoundingClientRect().top -
        20;
      container.scrollTo({ top: Math.max(0, targetTop), behavior: 'smooth' });
      setActiveId(targetItem.id);
      setOpen((wasOpen) => {
        if (wasOpen) closingForJump.current = true;
        return false;
      });
      complete(node);
    },
    [items, viewport, onBeforeJump, onJump],
  );

  const step = useCallback(
    (direction: -1 | 1) => {
      const current = syncActiveIndex() ?? clampedActive;
      const next = adjacentTurnIndex(current, items.length, direction);
      if (next !== undefined) {
        jumpToIndex(next);
      } else if (direction === -1 && canRequestEarlier) {
        awaitingOlder.current = { anchor: items[current]?.id, firstIndexedId };
        onRequestQuestions?.();
        if (questions?.hasOlder && !questions.isFetching) questions.loadOlder();
      }
    },
    [
      syncActiveIndex,
      clampedActive,
      items,
      jumpToIndex,
      canRequestEarlier,
      firstIndexedId,
      questions,
      onRequestQuestions,
    ],
  );

  useEffect(() => {
    const request = awaitingOlder.current;
    if (!request || !firstIndexedId || firstIndexedId === request.firstIndexedId) return;
    const current = request.anchor ? indices.get(request.anchor) : items.length;
    if (current !== undefined && current > 0) {
      awaitingOlder.current = undefined;
      jumpToIndex(current - 1);
    } else if (questions?.hasOlder && !questions.isFetching) {
      awaitingOlder.current = { ...request, firstIndexedId };
      questions.loadOlder();
    } else if (!questions?.isFetching && !questions?.hasOlder) {
      awaitingOlder.current = undefined;
    }
  }, [indices, items.length, jumpToIndex, questions, firstIndexedId]);

  useEffect(() => {
    const container = viewport.current;
    if (!container || !items.length) return;
    syncActiveIndex();
    container.addEventListener('scroll', syncActiveIndex, { passive: true });
    return () => container.removeEventListener('scroll', syncActiveIndex);
  }, [viewport, syncActiveIndex, items.length]);

  useEffect(() => {
    if (sideChat || (items.length < 2 && !historyAvailable)) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (onJump && event.target instanceof HTMLElement) {
        const region = event.target.closest('[data-transcript-viewport]');
        if (region && region !== viewport.current) return;
      }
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
  }, [sideChat, items.length, step, onJump, viewport, historyAvailable]);

  useEffect(() => {
    return () => {
      jumpSequence.current += 1;
      if (highlightTimer.current !== undefined) window.clearTimeout(highlightTimer.current);
      if (highlightedNode.current) delete highlightedNode.current.dataset.jumpTarget;
    };
  }, []);

  if (items.length < 2 && !historyAvailable) return null;

  const counterText = formatTurnCounter(items.length ? clampedActive + 1 : 0, items.length);

  return (
    <div className="chat-turn-nav-anchor">
      <div className="chat-turn-nav" role="navigation" aria-label={t('conversation.turnNavLabel')}>
        <AppTooltip content={t('conversation.prevPrompt')} side="top">
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            className="chat-turn-nav-step"
            disabled={clampedActive <= 0 && !canRequestEarlier}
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
              onRequestQuestions?.();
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
            {unavailable ? <p role="status">{t('conversation.promptUnavailable')}</p> : null}
            <ol className="chat-turn-nav-list">
              {questions?.hasOlder ? (
                <li>
                  <Button
                    type="button"
                    variant="ghost"
                    size="xs"
                    disabled={questions.isFetching}
                    onClick={questions.loadOlder}
                  >
                    {t('conversation.loadOlderPrompts')}
                  </Button>
                </li>
              ) : null}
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
      {unavailable && !open ? <p role="status">{t('conversation.promptUnavailable')}</p> : null}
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
