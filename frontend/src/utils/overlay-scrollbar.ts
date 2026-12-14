/**
 * @file 全局浮层滚动条控制器。
 * @implementation 捕获可滚动容器的 scroll 事件并按帧合并，渲染紧凑长度的浮层 thumb 与拖拽定位，静止后自动淡出隐藏。
 * @updated 2026-12-13T22:04:00-08:00
 */

export const OVERLAY_SCROLLBAR_MIN_THUMB = 24;
export const OVERLAY_SCROLLBAR_MAX_THUMB = 72;
export const OVERLAY_SCROLLBAR_MAX_RATIO = 0.28;
export const OVERLAY_SCROLLBAR_SCALE = 0.5;
export const OVERLAY_SCROLLBAR_TRACK_INSET = 4;
export const OVERLAY_SCROLLBAR_HIDE_DELAY_MS = 900;
export const OVERLAY_SCROLLBAR_HIT_SIZE = 12;

export interface OverlayThumbMetrics {
  length: number;
  offset: number;
  trackLength: number;
  maxScroll: number;
}

/**
 * 计算紧凑型滚动条 thumb 的长度与相对轨道起点的偏移。
 * 区分容器真实 clientSize（用于 maxScroll 与内容比例）和可见 trackSize（用于轨道渲染长度），保证首尾贴合。
 */
export function computeOverlayThumbMetrics(
  scrollPos: number,
  scrollSize: number,
  clientSize: number,
  trackSize = clientSize,
  trackInset = OVERLAY_SCROLLBAR_TRACK_INSET,
): OverlayThumbMetrics | null {
  const maxScroll = scrollSize - clientSize;
  const trackLength = trackSize - trackInset * 2;
  if (maxScroll <= 1 || trackLength <= OVERLAY_SCROLLBAR_MIN_THUMB) {
    return null;
  }

  const rawThumb = (clientSize / scrollSize) * trackLength;
  const maxThumb = Math.max(
    OVERLAY_SCROLLBAR_MIN_THUMB,
    Math.min(OVERLAY_SCROLLBAR_MAX_THUMB, Math.round(trackLength * OVERLAY_SCROLLBAR_MAX_RATIO)),
  );
  const length = Math.round(
    Math.max(OVERLAY_SCROLLBAR_MIN_THUMB, Math.min(rawThumb * OVERLAY_SCROLLBAR_SCALE, maxThumb)),
  );
  const clampedScroll = Math.max(0, Math.min(maxScroll, scrollPos));
  const travel = Math.max(0, trackLength - length);
  const offset = trackInset + (clampedScroll / maxScroll) * travel;

  return { length, offset, trackLength, maxScroll };
}

type Axis = 'y' | 'x';

interface AxisThumbState {
  axis: Axis;
  el: HTMLDivElement;
  target: HTMLElement | null;
  visible: boolean;
  hovered: boolean;
  dragging: boolean;
  hideTimer: ReturnType<typeof setTimeout> | null;
  metrics: OverlayThumbMetrics | null;
  dragStartPointer: number;
  dragStartScroll: number;
  dragPointerId: number | null;
}

let activeCleanup: (() => void) | null = null;
const SCROLLABLE_OVERFLOW = new Set(['auto', 'scroll', 'overlay']);

function isDocumentScroller(el: HTMLElement): boolean {
  return el === document.documentElement || el === document.body;
}

function resolveScrollTarget(rawTarget: EventTarget | null): HTMLElement | null {
  if (!rawTarget) return null;
  if (rawTarget === document || rawTarget === window) {
    return (document.scrollingElement as HTMLElement | null) ?? document.documentElement;
  }
  if (rawTarget instanceof HTMLElement) {
    if (rawTarget instanceof HTMLInputElement || rawTarget instanceof HTMLSelectElement) {
      return null;
    }
    return rawTarget;
  }
  return null;
}

function getScrollableAxes(el: HTMLElement): { y: boolean; x: boolean } | null {
  if (!el.isConnected || el.hasAttribute('data-scrollbar-hidden')) return null;
  if (el.closest('[data-atelier-scrollbar-layer]')) return null;

  const computed = window.getComputedStyle(el);
  if (
    typeof CSS !== 'undefined' &&
    CSS.supports?.('selector(::-webkit-scrollbar)') &&
    computed.scrollbarWidth === 'none'
  ) {
    return null;
  }
  if (isDocumentScroller(el)) {
    return { y: true, x: true };
  }
  const y = SCROLLABLE_OVERFLOW.has(computed.overflowY);
  const x = SCROLLABLE_OVERFLOW.has(computed.overflowX);
  return y || x ? { y, x } : null;
}

function getViewportBox(el: HTMLElement) {
  if (isDocumentScroller(el)) {
    return { left: 0, top: 0, width: window.innerWidth, height: window.innerHeight };
  }
  const rect = el.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return null;
  const rawLeft = rect.left + el.clientLeft;
  const rawTop = rect.top + el.clientTop;
  const left = Math.max(0, rawLeft);
  const top = Math.max(0, rawTop);
  const right = Math.min(window.innerWidth, rawLeft + el.clientWidth);
  const bottom = Math.min(window.innerHeight, rawTop + el.clientHeight);
  const width = right - left;
  const height = bottom - top;
  return width > 0 && height > 0 ? { left, top, width, height } : null;
}

export interface OverlayScrollbarOptions {
  hideDelayMs?: number;
}

/**
 * 初始化全局浮层滚动条。重复调用会先清理旧实例，保证幂等与 HMR 安全。
 */
export function initializeOverlayScrollbar(options: OverlayScrollbarOptions = {}): () => void {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return () => {};
  }
  if (activeCleanup) {
    activeCleanup();
    activeCleanup = null;
  }

  const hideDelayMs = options.hideDelayMs ?? OVERLAY_SCROLLBAR_HIDE_DELAY_MS;
  const layer = document.createElement('div');
  layer.className = 'atelier-scrollbar-layer';
  layer.setAttribute('data-atelier-scrollbar-layer', 'true');
  layer.setAttribute('aria-hidden', 'true');

  const createAxisState = (axis: Axis): AxisThumbState => {
    const el = document.createElement('div');
    el.className = `atelier-scrollbar-thumb atelier-scrollbar-thumb-${axis}`;
    el.setAttribute('data-axis', axis);
    el.setAttribute('data-visible', 'false');
    el.setAttribute('data-dragging', 'false');
    layer.appendChild(el);
    return {
      axis,
      el,
      target: null,
      visible: false,
      hovered: false,
      dragging: false,
      hideTimer: null,
      metrics: null,
      dragStartPointer: 0,
      dragStartScroll: 0,
      dragPointerId: null,
    };
  };

  const vertical = createAxisState('y');
  const horizontal = createAxisState('x');
  const axes: AxisThumbState[] = [vertical, horizontal];
  const snapshots = new WeakMap<HTMLElement, { top: number; left: number }>();
  let pendingTarget: HTMLElement | null = null;
  let rafId: number | null = null;

  const mountLayer = () => {
    if (!layer.isConnected && document.body) document.body.appendChild(layer);
  };
  mountLayer();

  const clearHideTimer = (state: AxisThumbState) => {
    if (state.hideTimer !== null) {
      clearTimeout(state.hideTimer);
      state.hideTimer = null;
    }
  };

  const hideAxis = (state: AxisThumbState) => {
    clearHideTimer(state);
    state.visible = false;
    state.hovered = false;
    state.metrics = null;
    if (!state.dragging) state.target = null;
    state.el.setAttribute('data-visible', 'false');
    state.el.setAttribute('data-dragging', 'false');
  };

  const scheduleHide = (state: AxisThumbState) => {
    clearHideTimer(state);
    if (state.hovered || state.dragging) return;
    state.hideTimer = setTimeout(() => {
      state.hideTimer = null;
      if (!state.hovered && !state.dragging) hideAxis(state);
    }, hideDelayMs);
  };

  const renderAxis = (state: AxisThumbState, target: HTMLElement): boolean => {
    if (!target.isConnected) {
      hideAxis(state);
      return false;
    }
    const box = getViewportBox(target);
    if (!box) {
      hideAxis(state);
      return false;
    }

    const isVertical = state.axis === 'y';
    const isDoc = isDocumentScroller(target);
    const scrollPos = isVertical ? target.scrollTop : target.scrollLeft;
    const scrollSize = isVertical ? target.scrollHeight : target.scrollWidth;
    const clientSize = isVertical
      ? isDoc
        ? window.innerHeight
        : target.clientHeight
      : isDoc
        ? window.innerWidth
        : target.clientWidth;
    const trackSize = isVertical ? box.height : box.width;
    const metrics = computeOverlayThumbMetrics(scrollPos, scrollSize, clientSize, trackSize);
    if (!metrics) {
      hideAxis(state);
      return false;
    }

    mountLayer();
    state.target = target;
    state.metrics = metrics;
    state.visible = true;

    if (isVertical) {
      const x = Math.max(0, box.left + box.width - OVERLAY_SCROLLBAR_HIT_SIZE);
      state.el.style.width = `${OVERLAY_SCROLLBAR_HIT_SIZE}px`;
      state.el.style.height = `${metrics.length}px`;
      state.el.style.transform = `translate3d(${x}px, ${box.top + metrics.offset}px, 0)`;
    } else {
      const y = Math.max(0, box.top + box.height - OVERLAY_SCROLLBAR_HIT_SIZE);
      state.el.style.width = `${metrics.length}px`;
      state.el.style.height = `${OVERLAY_SCROLLBAR_HIT_SIZE}px`;
      state.el.style.transform = `translate3d(${box.left + metrics.offset}px, ${y}px, 0)`;
    }

    state.el.setAttribute('data-visible', 'true');
    scheduleHide(state);
    return true;
  };

  const processScroll = (target: HTMLElement) => {
    const allowed = getScrollableAxes(target);
    if (!allowed) return;

    const prev = snapshots.get(target);
    const nextTop = target.scrollTop;
    const nextLeft = target.scrollLeft;
    snapshots.set(target, { top: nextTop, left: nextLeft });

    const topChanged = prev ? Math.abs(nextTop - prev.top) > 0.5 : nextTop > 0;
    const leftChanged = prev ? Math.abs(nextLeft - prev.left) > 0.5 : nextLeft > 0;

    for (const axis of axes) {
      if (axis.target && axis.target !== target && !axis.dragging && !axis.hovered) {
        hideAxis(axis);
      }
    }

    let renderedAny = false;
    if (allowed.y && topChanged) renderedAny = renderAxis(vertical, target) || renderedAny;
    if (allowed.x && leftChanged) renderedAny = renderAxis(horizontal, target) || renderedAny;

    if (!topChanged && !leftChanged) {
      if (allowed.y && target.scrollHeight > target.clientHeight + 1) {
        renderedAny = renderAxis(vertical, target) || renderedAny;
      }
      if (!renderedAny && allowed.x && target.scrollWidth > target.clientWidth + 1) {
        renderAxis(horizontal, target);
      }
    }
  };

  const onScroll = (event: Event) => {
    const target = resolveScrollTarget(event.target);
    if (!target) return;
    pendingTarget = target;
    if (typeof window.requestAnimationFrame !== 'function') {
      pendingTarget = null;
      processScroll(target);
      return;
    }
    if (rafId !== null) return;
    rafId = window.requestAnimationFrame(() => {
      rafId = null;
      const next = pendingTarget;
      pendingTarget = null;
      if (next) processScroll(next);
    });
  };

  const attachThumbInteractions = (state: AxisThumbState) => {
    const onPointerEnter = () => {
      state.hovered = true;
      clearHideTimer(state);
    };

    const onPointerLeave = () => {
      state.hovered = false;
      if (state.visible && !state.dragging) scheduleHide(state);
    };

    const onPointerDown = (event: PointerEvent) => {
      if (event.button !== 0 || !state.target || !state.metrics) return;
      event.preventDefault();
      event.stopPropagation();

      state.dragging = true;
      state.dragPointerId = event.pointerId;
      state.dragStartPointer = state.axis === 'y' ? event.clientY : event.clientX;
      state.dragStartScroll = state.axis === 'y' ? state.target.scrollTop : state.target.scrollLeft;
      state.el.setAttribute('data-dragging', 'true');
      clearHideTimer(state);
      try {
        state.el.setPointerCapture(event.pointerId);
      } catch {
        // 某些测试环境或合成事件不支持 setPointerCapture
      }
    };

    const onPointerMove = (event: PointerEvent) => {
      if (!state.dragging || !state.target || !state.metrics) return;
      const pointer = state.axis === 'y' ? event.clientY : event.clientX;
      const travel = state.metrics.trackLength - state.metrics.length;
      if (travel <= 0) return;

      const delta = pointer - state.dragStartPointer;
      const nextScroll = Math.max(
        0,
        Math.min(
          state.metrics.maxScroll,
          state.dragStartScroll + (delta / travel) * state.metrics.maxScroll,
        ),
      );
      if (state.axis === 'y') state.target.scrollTop = nextScroll;
      else state.target.scrollLeft = nextScroll;
      renderAxis(state, state.target);
    };

    const finishDrag = (event: PointerEvent) => {
      if (!state.dragging) return;
      state.dragging = false;
      state.el.setAttribute('data-dragging', 'false');
      if (state.dragPointerId !== null) {
        try {
          if (state.el.hasPointerCapture?.(state.dragPointerId)) {
            state.el.releasePointerCapture(state.dragPointerId);
          }
        } catch {
          // 忽略释放失败
        }
        state.dragPointerId = null;
      }
      const rect = state.el.getBoundingClientRect();
      state.hovered =
        rect.width > 0 &&
        rect.height > 0 &&
        event.clientX >= rect.left &&
        event.clientX <= rect.right &&
        event.clientY >= rect.top &&
        event.clientY <= rect.bottom;
      if (!state.hovered) scheduleHide(state);
    };

    state.el.addEventListener('pointerenter', onPointerEnter);
    state.el.addEventListener('pointerleave', onPointerLeave);
    state.el.addEventListener('pointerdown', onPointerDown);
    state.el.addEventListener('pointermove', onPointerMove);
    state.el.addEventListener('pointerup', finishDrag);
    state.el.addEventListener('pointercancel', finishDrag);

    return () => {
      state.el.removeEventListener('pointerenter', onPointerEnter);
      state.el.removeEventListener('pointerleave', onPointerLeave);
      state.el.removeEventListener('pointerdown', onPointerDown);
      state.el.removeEventListener('pointermove', onPointerMove);
      state.el.removeEventListener('pointerup', finishDrag);
      state.el.removeEventListener('pointercancel', finishDrag);
    };
  };

  const detachVertical = attachThumbInteractions(vertical);
  const detachHorizontal = attachThumbInteractions(horizontal);

  const onResize = () => {
    for (const axis of axes) {
      if (!axis.dragging) hideAxis(axis);
    }
  };

  document.addEventListener('scroll', onScroll, { capture: true, passive: true });
  window.addEventListener('resize', onResize, { passive: true });

  const cleanup = () => {
    if (rafId !== null && typeof window.cancelAnimationFrame === 'function') {
      window.cancelAnimationFrame(rafId);
      rafId = null;
    }
    pendingTarget = null;
    document.removeEventListener('scroll', onScroll, { capture: true });
    window.removeEventListener('resize', onResize);
    detachVertical();
    detachHorizontal();
    for (const axis of axes) clearHideTimer(axis);
    layer.remove();
    if (activeCleanup === cleanup) activeCleanup = null;
  };

  activeCleanup = cleanup;
  return cleanup;
}
