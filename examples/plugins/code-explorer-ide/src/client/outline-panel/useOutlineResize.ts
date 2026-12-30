/**
 * @file OutlinePanel 垂直拖拽调整高度与键盘调节高度的 Hook。
 * @implementation 从 OutlinePanel.tsx 拆分高度持久化、指针拖拽监听清理与键盘步进逻辑。
 * @updated 2026-12-29T23:44:00-08:00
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
  DEFAULT_OUTLINE_HEIGHT,
  FALLBACK_MAX_OUTLINE_HEIGHT,
  KEYBOARD_RESIZE_STEP,
  MIN_OUTLINE_HEIGHT,
  clampOutlineHeight,
  readStoredOutlineHeight,
  writeStoredOutlineHeight,
} from '../outline-utils';

export function useOutlineResize(sectionRef: RefObject<HTMLElement | null>) {
  const [bodyHeight, setBodyHeight] = useState<number>(() => readStoredOutlineHeight());
  const [resizing, setResizing] = useState(false);
  const bodyHeightRef = useRef(bodyHeight);
  const resizeCleanupRef = useRef<(() => void) | null>(null);
  bodyHeightRef.current = bodyHeight;

  useEffect(() => {
    return () => {
      resizeCleanupRef.current?.();
      resizeCleanupRef.current = null;
    };
  }, []);

  const computeMaxHeight = useCallback((): number => {
    const parentHeight = sectionRef.current?.parentElement?.clientHeight ?? 0;
    if (parentHeight > 180) {
      return Math.max(MIN_OUTLINE_HEIGHT, Math.floor(parentHeight * 0.72) - 32);
    }
    return FALLBACK_MAX_OUTLINE_HEIGHT;
  }, [sectionRef]);

  const handleResizePointerDown = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      if (event.button !== 0) return;
      event.preventDefault();
      event.stopPropagation();
      const startY = event.clientY;
      const startHeight = bodyHeightRef.current;
      const maxHeight = computeMaxHeight();
      setResizing(true);
      const prevCursor = document.body.style.cursor;
      const prevUserSelect = document.body.style.userSelect;
      document.body.style.cursor = 'row-resize';
      document.body.style.userSelect = 'none';
      let latestHeight = startHeight;
      const onPointerMove = (moveEvent: PointerEvent) => {
        const deltaY = startY - moveEvent.clientY;
        latestHeight = clampOutlineHeight(startHeight + deltaY, maxHeight);
        setBodyHeight(latestHeight);
      };
      const cleanup = () => {
        window.removeEventListener('pointermove', onPointerMove);
        window.removeEventListener('pointerup', finishResize);
        window.removeEventListener('pointercancel', finishResize);
        document.body.style.cursor = prevCursor;
        document.body.style.userSelect = prevUserSelect;
        if (resizeCleanupRef.current === cleanup) {
          resizeCleanupRef.current = null;
        }
      };
      const finishResize = () => {
        cleanup();
        setResizing(false);
        writeStoredOutlineHeight(latestHeight);
      };
      resizeCleanupRef.current?.();
      resizeCleanupRef.current = cleanup;
      window.addEventListener('pointermove', onPointerMove);
      window.addEventListener('pointerup', finishResize);
      window.addEventListener('pointercancel', finishResize);
    },
    [computeMaxHeight],
  );

  const handleResizeDoubleClick = useCallback(() => {
    const next = clampOutlineHeight(DEFAULT_OUTLINE_HEIGHT, computeMaxHeight());
    setBodyHeight(next);
    writeStoredOutlineHeight(next);
  }, [computeMaxHeight]);

  const handleResizeKeyDown = useCallback(
    (event: ReactKeyboardEvent<HTMLDivElement>) => {
      const maxHeight = computeMaxHeight();
      let next: number | null = null;
      if (event.key === 'ArrowUp') {
        next = clampOutlineHeight(bodyHeightRef.current + KEYBOARD_RESIZE_STEP, maxHeight);
      } else if (event.key === 'ArrowDown') {
        next = clampOutlineHeight(bodyHeightRef.current - KEYBOARD_RESIZE_STEP, maxHeight);
      } else if (event.key === 'Home') {
        next = MIN_OUTLINE_HEIGHT;
      } else if (event.key === 'End') {
        next = maxHeight;
      } else if (event.key === 'Enter' || event.key === ' ') {
        next = clampOutlineHeight(DEFAULT_OUTLINE_HEIGHT, maxHeight);
      }
      if (next !== null) {
        event.preventDefault();
        setBodyHeight(next);
        writeStoredOutlineHeight(next);
      }
    },
    [computeMaxHeight],
  );

  return {
    bodyHeight,
    resizing,
    handleResizePointerDown,
    handleResizeDoubleClick,
    handleResizeKeyDown,
  };
}
