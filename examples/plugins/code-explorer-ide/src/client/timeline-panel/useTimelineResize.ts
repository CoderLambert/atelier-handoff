/**
 * @file TimelinePanel 面板高度上下拖拽、双击重置与键盘调整 Hook。
 * @implementation 从 TimelinePanel 拆离尺寸调整职责，复用 timeline-utils 的高度边界与本地持久化逻辑。
 * @updated 2026-12-29T23:45:00-08:00
 */
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type RefObject,
} from 'react';
import {
  clampTimelineHeight,
  DEFAULT_TIMELINE_HEIGHT,
  FALLBACK_MAX_TIMELINE_HEIGHT,
  MIN_TIMELINE_HEIGHT,
  readStoredTimelineHeight,
  writeStoredTimelineHeight,
} from '../timeline-utils';

const KEYBOARD_RESIZE_STEP = 24;

export function useTimelineResize(sectionRef: RefObject<HTMLElement | null>) {
  const [bodyHeight, setBodyHeight] = useState<number>(() => readStoredTimelineHeight());
  const [resizing, setResizing] = useState(false);
  const bodyHeightRef = useRef(bodyHeight);
  bodyHeightRef.current = bodyHeight;
  const resizeCleanupRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    return () => {
      resizeCleanupRef.current?.();
      resizeCleanupRef.current = null;
    };
  }, []);

  const computeMaxHeight = useCallback((): number => {
    const parentHeight = sectionRef.current?.parentElement?.clientHeight ?? 0;
    if (parentHeight > 180) {
      return Math.max(MIN_TIMELINE_HEIGHT, Math.floor(parentHeight * 0.72) - 32);
    }
    return FALLBACK_MAX_TIMELINE_HEIGHT;
  }, [sectionRef]);

  const handleResizePointerDown = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      if (event.button !== 0) return;
      event.preventDefault();
      resizeCleanupRef.current?.();

      const startY = event.clientY;
      const startHeight = bodyHeightRef.current;
      const maxHeight = computeMaxHeight();
      let latestHeight = startHeight;
      const prevCursor = typeof document !== 'undefined' ? document.body.style.cursor : '';
      const prevUserSelect = typeof document !== 'undefined' ? document.body.style.userSelect : '';
      if (typeof document !== 'undefined') {
        document.body.style.cursor = 'row-resize';
        document.body.style.userSelect = 'none';
      }
      setResizing(true);

      const handleMove = (moveEvent: PointerEvent) => {
        const deltaY = startY - moveEvent.clientY;
        latestHeight = clampTimelineHeight(startHeight + deltaY, maxHeight);
        setBodyHeight(latestHeight);
      };

      const cleanup = () => {
        window.removeEventListener('pointermove', handleMove);
        window.removeEventListener('pointerup', finish);
        window.removeEventListener('pointercancel', finish);
        if (typeof document !== 'undefined') {
          document.body.style.cursor = prevCursor;
          document.body.style.userSelect = prevUserSelect;
        }
        if (resizeCleanupRef.current === cleanup) {
          resizeCleanupRef.current = null;
        }
      };

      const finish = () => {
        cleanup();
        setResizing(false);
        writeStoredTimelineHeight(latestHeight);
      };

      window.addEventListener('pointermove', handleMove);
      window.addEventListener('pointerup', finish);
      window.addEventListener('pointercancel', finish);
      resizeCleanupRef.current = cleanup;
    },
    [computeMaxHeight],
  );

  const handleResizeDoubleClick = useCallback(() => {
    const next = clampTimelineHeight(DEFAULT_TIMELINE_HEIGHT, computeMaxHeight());
    setBodyHeight(next);
    writeStoredTimelineHeight(next);
  }, [computeMaxHeight]);

  const handleResizeKeyDown = useCallback(
    (event: ReactKeyboardEvent<HTMLDivElement>) => {
      const maxHeight = computeMaxHeight();
      let next: number | null = null;
      if (event.key === 'ArrowUp') {
        next = clampTimelineHeight(bodyHeightRef.current + KEYBOARD_RESIZE_STEP, maxHeight);
      } else if (event.key === 'ArrowDown') {
        next = clampTimelineHeight(bodyHeightRef.current - KEYBOARD_RESIZE_STEP, maxHeight);
      } else if (event.key === 'Home') {
        next = MIN_TIMELINE_HEIGHT;
      } else if (event.key === 'End') {
        next = maxHeight;
      } else if (event.key === 'Enter' || event.key === ' ') {
        next = clampTimelineHeight(DEFAULT_TIMELINE_HEIGHT, maxHeight);
      }
      if (next !== null) {
        event.preventDefault();
        setBodyHeight(next);
        writeStoredTimelineHeight(next);
      }
    },
    [computeMaxHeight],
  );

  return {
    bodyHeight,
    resizing,
    computeMaxHeight,
    handleResizePointerDown,
    handleResizeDoubleClick,
    handleResizeKeyDown,
  };
}
