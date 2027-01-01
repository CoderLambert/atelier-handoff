/**
 * @file 测量、定位并挂载可见的会话时间线条目。
 * @implementation 尾部窗口直接从末端挂载，分页与跳转继续使用同一滚动视口和稳定条目 key。
 * @updated 2027-01-01T16:44:00+08:00
 */
import {
  useCallback,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from 'react';
import { defaultRangeExtractor, useVirtualizer, type Range } from '@tanstack/react-virtual';
import type { buildVirtualTranscriptRows } from './virtual-rows';
import '../styles/virtual-thread.css';

type TranscriptRows = ReturnType<typeof buildVirtualTranscriptRows>;
type TranscriptRow = TranscriptRows['rows'][number];

export interface TranscriptJump {
  readonly messageId: string;
  readonly align?: 'start' | 'center';
  readonly complete: (message: HTMLElement) => void;
}

const edgeThreshold = 160;
const readingInset = 20;

function includeFocusedRow(range: Range, focused: number | undefined) {
  const visible = defaultRangeExtractor(range);
  if (focused === undefined || visible.includes(focused)) return visible;
  return [...visible, focused].sort((a, b) => a - b);
}

export function VirtualThread({
  viewport,
  projection,
  jump,
  startAtEnd,
  hasOlder,
  hasNewer,
  isFetching,
  onLoadOlder,
  onLoadNewer,
  render,
}: {
  viewport: RefObject<HTMLDivElement | null>;
  projection: TranscriptRows;
  jump: TranscriptJump | undefined;
  startAtEnd: boolean;
  hasOlder: boolean;
  hasNewer: boolean;
  isFetching: boolean;
  onLoadOlder: () => void;
  onLoadNewer: () => void;
  render: (row: TranscriptRow) => ReactNode;
}) {
  // The virtualizer publishes a mutable imperative instance on each range update.
  'use no memo';
  const { rows, messages } = projection;
  const content = useRef<HTMLDivElement>(null);
  const [scrollMargin, setScrollMargin] = useState(20);
  const [focusedKey, setFocusedKey] = useState<string>();
  const completedJump = useRef<TranscriptJump | undefined>(undefined);
  const activeJump = useRef<TranscriptJump | undefined>(undefined);
  const requestedEdge = useRef<{ older?: string; newer?: string }>({});
  const focusedIndex = useMemo(
    () => (focusedKey === undefined ? -1 : rows.findIndex((row) => row.key === focusedKey)),
    [rows, focusedKey],
  );
  const getScrollElement = useCallback(
    () =>
      viewport.current ??
      content.current?.closest<HTMLDivElement>('[data-transcript-viewport]') ??
      null,
    [viewport],
  );
  const estimateSize = useCallback((index: number) => rows[index]?.estimate ?? 60, [rows]);
  const getItemKey = useCallback((index: number) => rows[index]?.key ?? index, [rows]);
  const rangeExtractor = useCallback(
    (range: Range) => includeFocusedRow(range, focusedIndex < 0 ? undefined : focusedIndex),
    [focusedIndex],
  );
  // oxlint-disable-next-line react/incompatible-library -- This component opts out of compiler memoization for the mutable virtualizer.
  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement,
    estimateSize,
    getItemKey,
    anchorTo: 'end',
    // Both the virtual range and the browser clamp this to their last scrollable position.
    initialOffset: startAtEnd
      ? (instance) => instance.getTotalSize() + instance.options.scrollMargin
      : undefined,
    overscan: 5,
    rangeExtractor,
    scrollMargin,
    scrollPaddingStart: readingInset,
    useScrollendEvent: true,
  });

  useLayoutEffect(() => {
    // A disclosure above the reading anchor may resolve after scrolling has stopped.
    virtualizer.shouldAdjustScrollPositionOnItemSizeChange = (item, _delta, instance) =>
      item.end <= (instance.scrollOffset ?? 0) + readingInset + 1;
    return () => {
      virtualizer.shouldAdjustScrollPositionOnItemSizeChange = undefined;
    };
  }, [virtualizer]);

  useLayoutEffect(() => {
    const root = getScrollElement();
    const list = content.current;
    if (!root || !list) return;
    let width = list.clientWidth;
    let frame: number | undefined;
    setScrollMargin(
      Math.round(
        list.getBoundingClientRect().top - root.getBoundingClientRect().top + root.scrollTop,
      ),
    );
    const update = () => {
      const nextWidth = list.clientWidth;
      if (nextWidth === width) return;
      width = nextWidth;
      const offset = root.scrollTop;
      const row = virtualizer.getVirtualItemForOffset(offset + readingInset);
      const pinned = root.scrollHeight - offset - root.clientHeight < 2;
      virtualizer.measure();
      for (const element of list.children) {
        if (element instanceof HTMLDivElement) virtualizer.measureElement(element);
      }
      if (frame !== undefined) cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        if (pinned) virtualizer.scrollToEnd();
        else if (row) {
          const measured = virtualizer.getOffsetForIndex(row.index, 'start');
          if (measured) virtualizer.scrollToOffset(measured[0] + readingInset + offset - row.start);
        }
      });
    };
    const observer = new ResizeObserver(update);
    observer.observe(root);
    observer.observe(list);
    return () => {
      observer.disconnect();
      if (frame !== undefined) cancelAnimationFrame(frame);
    };
  }, [getScrollElement, virtualizer]);

  useLayoutEffect(() => {
    const root = getScrollElement();
    if (!root) return;
    const handleEdge = () => {
      if (isFetching || (jump && completedJump.current !== jump)) return;
      const first = rows[0]?.key;
      const last = rows.at(-1)?.key;
      const nearTop = root.scrollTop < edgeThreshold;
      const nearBottom = root.scrollHeight - root.scrollTop - root.clientHeight < edgeThreshold;
      if (!nearTop) delete requestedEdge.current.older;
      if (!nearBottom) delete requestedEdge.current.newer;
      if (hasOlder && nearTop && first !== requestedEdge.current.older) {
        requestedEdge.current.older = first;
        onLoadOlder();
      } else if (hasNewer && nearBottom && last !== requestedEdge.current.newer) {
        requestedEdge.current.newer = last;
        onLoadNewer();
      }
    };
    const retryAtBoundary = (event: WheelEvent) => {
      if (isFetching || !event.deltaY) return;
      if (event.deltaY < 0 && root.scrollTop <= 1) {
        delete requestedEdge.current.older;
      } else if (event.deltaY > 0 && root.scrollHeight - root.scrollTop - root.clientHeight <= 1) {
        delete requestedEdge.current.newer;
      } else {
        return;
      }
      handleEdge();
    };
    root.addEventListener('scroll', handleEdge, { passive: true });
    root.addEventListener('wheel', retryAtBoundary, { passive: true });
    return () => {
      root.removeEventListener('scroll', handleEdge);
      root.removeEventListener('wheel', retryAtBoundary);
    };
  }, [getScrollElement, rows, hasOlder, hasNewer, isFetching, onLoadOlder, onLoadNewer, jump]);

  useLayoutEffect(() => {
    if (focusedKey !== undefined && focusedIndex < 0 && document.activeElement === document.body) {
      getScrollElement()?.focus({ preventScroll: true });
    }
  }, [focusedKey, focusedIndex, getScrollElement]);

  const virtualItems = virtualizer.getVirtualItems();
  useLayoutEffect(() => {
    if (!jump || completedJump.current === jump) return;
    const index = messages.get(jump.messageId);
    if (index === undefined) return;
    if (activeJump.current !== jump) {
      activeJump.current = jump;
      virtualizer.scrollToIndex(index, { align: jump.align ?? 'start' });
    }
    const row = content.current?.querySelector(`[data-index="${index}"]`);
    const message = row?.querySelector(`[data-message-id="${CSS.escape(jump.messageId)}"]`);
    if (message instanceof HTMLElement) {
      completedJump.current = jump;
      jump.complete(message);
    }
  }, [jump, messages, virtualizer, virtualItems]);

  return (
    <div
      ref={content}
      className="virtual-thread"
      style={{ height: virtualizer.getTotalSize() }}
      onFocusCapture={(event) => {
        if (event.target instanceof HTMLElement) {
          setFocusedKey(
            event.target.closest<HTMLElement>('[data-virtual-key]')?.dataset.virtualKey,
          );
        }
      }}
      onBlurCapture={(event) => {
        if (
          event.relatedTarget instanceof HTMLElement &&
          viewport.current?.contains(event.relatedTarget) &&
          !event.currentTarget.contains(event.relatedTarget)
        ) {
          setFocusedKey(undefined);
        }
      }}
    >
      {virtualItems.map((item) => {
        const row = rows[item.index];
        if (!row) return null;
        return (
          <div
            key={item.key}
            ref={virtualizer.measureElement}
            className="virtual-thread-row"
            data-index={item.index}
            data-virtual-key={row.key}
            style={{ transform: `translateY(${item.start - scrollMargin}px)` }}
          >
            {render(row)}
          </div>
        );
      })}
    </div>
  );
}
