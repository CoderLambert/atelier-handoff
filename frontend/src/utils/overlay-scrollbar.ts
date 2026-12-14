/**
 * @file 全局浮层滚动条控制器。
 * @implementation 捕获任意可滚动容器的 scroll 事件，在滚动时渲染紧凑长度的浮层 thumb 并支持拖拽定位，静止后自动淡出隐藏。
 * @updated 2026-12-13T21:35:00-08:00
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
 * 在保持最小可点击长度的前提下，将过长的原生比例压缩并封顶，同时保证首尾严格贴合轨道两端。
 */
export function computeOverlayThumbMetrics(
  scrollPos: number,
  scrollSize: number,
  clientSize: number,
  trackInset = OVERLAY_SCROLLBAR_TRACK_INSET,
): OverlayThumbMetrics | null {
  const maxScroll = scrollSize - clientSize;
  const trackLength = clientSize - trackInset * 2;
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
  const offset = trackInset + (maxScroll > 0 ? (clampedScroll / maxScroll) * travel : 0);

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

interface ScrollSnapshot {
  top: number;
  left: number;
}

let activeCleanup: (() => void) | null = null;

function isDocumentScroller(el: HTMLElement): boolean {
  return el === document.documentElement || el === document.body;
}

function resolveScrollTarget(rawTarget: EventTarget | null): HTMLElement | null {
  if (!rawTarget) return null;
  if (rawTarget === document || rawTarget === window) {
    return (document.scrollingElement as HTMLElement | null) ?? document.documentElement;
  }
  if (rawTarget instanceof HTMLElement) {
    if (rawTarget instanceof HTMLSelectElement) return null;
    return rawTarget;
  }
  return null;
}

function shouldSkipContainer(el: HTMLElement): boolean {
  if (!el.isConnected) return true;
  if (el.hasAttribute('data-scrollbar-hidden')) return true;
  if (el.closest('[data-atelier-scrollbar-layer]')) return true;
  if (typeof CSS !== 'undefined' && CSS.supports?.('selector(::-webkit-scrollbar)')) {
    const computed = window.getComputedStyle(el);
    if (computed.scrollbarWidth === 'none') return true;
  }
  return false;
}

function getViewportBox(el: HTMLElement): {
  left: number;
  top: number;
  width: number;
  height: number;
} | null {
  if (isDocumentScroller(el)) {
    return {
      left: 0,
      top: 0,
      width: window.innerWidth,
      height: window.innerHeight,
    };
  }
  const rect = el.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return null;
  const rawLeft = rect.left + el.clientLeft;
  const rawTop = rect.top + el.clientTop;
  const rawRight = rawLeft + el.clientWidth;
  const rawBottom = rawTop + el.clientHeight;

  const left = Math.max(0, rawLeft);
  const top = Math.max(0, rawTop);
  const right = Math.min(window.innerWidth, rawRight);
  const bottom = Math.min(window.innerHeight, rawBottom);
  const width = right - left;
  const height = bottom - top;
  if (width <= 0 || height <= 0) return null;
  return { left, top, width, height };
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
  const snapshots = new WeakMap<HTMLElement, ScrollSnapshot>();

  const mountLayer = () => {
    if (!layer.isConnected && document.body) {
      document.body.appendChild(layer);
    }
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
    state.metrics = null;
    if (!state.dragging) {
      state.target = null;
    }
    state.el.setAttribute('data-visible', 'false');
    state.el.setAttribute('data-dragging', 'false');
  };

  const scheduleHide = (state: AxisThumbState) => {
    clearHideTimer(state);
    if (state.hovered || state.dragging) return;
    state.hideTimer = setTimeout(() => {
      state.hideTimer = null;
      if (!state.hovered && !state.dragging) {
        hideAxis(state);
      }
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
    const scrollPos = isVertical ? target.scrollTop : target.scrollLeft;
    const scrollSize = isVertical ? target.scrollHeight : target.scrollWidth;
    const clientSize = isVertical ? box.height : box.width;
    const metrics = computeOverlayThumbMetrics(scrollPos, scrollSize, clientSize);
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
      const y = box.top + metrics.offset;
      state.el.style.width = `${OVERLAY_SCROLLBAR_HIT_SIZE}px`;
      state.el.style.height = `${metrics.length}px`;
      state.el.style.transform = `translate3d(${x}px, ${y}px, 0)`;
    } else {
      const x = box.left + metrics.offset;
      const y = Math.max(0, box.top + box.height - OVERLAY_SCROLLBAR_HIT_SIZE);
      state.el.style.width = `${metrics.length}px`;
      state.el.style.height = `${OVERLAY_SCROLLBAR_HIT_SIZE}px`;
      state.el.style.transform = `translate3d(${x}px, ${y}px, 0)`;
    }

    state.el.setAttribute('data-visible', 'true');
    scheduleHide(state);
    return true;
  };

  const onScroll = (event: Event) => {
    const target = resolveScrollTarget(event.target);
    if (!target || shouldSkipContainer(target)) return;

    const prev = snapshots.get(target);
    const nextTop = target.scrollTop;
    const nextLeft = target.scrollLeft;
    snapshots.set(target, { top: nextTop, left: nextLeft });

    const topChanged = prev ? Math.abs(nextTop - prev.top) > 0.5 : nextTop > 0;
    const leftChanged = prev ? Math.abs(nextLeft - prev.left) > 0.5 : nextLeft > 0;

    // 切换到其他滚动容器时，立即收起旧容器未在交互中的浮层滚动条，避免坐标残留。
    for (const axis of axes) {
      if (axis.target && axis.target !== target && !axis.dragging && !axis.hovered) {
        hideAxis(axis);
      }
    }

    let renderedAny = false;
    if (topChanged) {
      renderedAny = renderAxis(vertical, target) || renderedAny;
    }
    if (leftChanged) {
      renderedAny = renderAxis(horizontal, target) || renderedAny;
    }

    // 首次从 0 位置触发（例如程序滚动回顶部）时，回退到实际存在溢出的方向。
    if (!topChanged && !leftChanged) {
      if (target.scrollHeight > target.clientHeight + 1) {
        renderedAny = renderAxis(vertical, target) || renderedAny;
      }
      if (!renderedAny && target.scrollWidth > target.clientWidth + 1) {
        renderAxis(horizontal, target);
      }
    }
  };

  const attachThumbInteractions = (state: AxisThumbState) => {
    const onPointerEnter = () => {
      state.hovered = true;
      clearHideTimer(state);
    };

    const onPointerLeave = () => {
      state.hovered = false;
      if (state.visible && !state.dragging) {
        scheduleHide(state);
      }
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
        // 某些测试环境或合成事件可能不支持 setPointerCapture
      }
    };

    const onPointerMove = (event: PointerEvent) => {
      if (!state.dragging || !state.target || !state.metrics) return;
      const pointer = state.axis === 'y' ? event.clientY : event.clientX;
      const delta = pointer - state.dragStartPointer;
      const travel = state.metrics.trackLength - state.metrics.length;
      if (travel <= 0) return;

      const scrollDelta = (delta / travel) * state.metrics.maxScroll;
      const nextScroll = Math.max(
        0,
        Math.min(state.metrics.maxScroll, state.dragStartScroll + scrollDelta),
      );
      if (state.axis === 'y') {
        state.target.scrollTop = nextScroll;
      } else {
        state.target.scrollLeft = nextScroll;
      }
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
      if (!state.hovered && event.type !== 'pointermove') {
        scheduleHide(state);
      }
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
      if (!axis.dragging) {
        hideAxis(axis);
      }
    }
  };

  document.addEventListener('scroll', onScroll, { capture: true, passive: true });
  window.addEventListener('resize', onResize, { passive: true });

  const cleanup = () => {
    document.removeEventListener('scroll', onScroll, { capture: true });
    window.removeEventListener('resize', onResize);
    detachVertical();
    detachHorizontal();
    for (const axis of axes) {
      clearHideTimer(axis);
    }
    layer.remove();
    if (activeCleanup === cleanup) {
      activeCleanup = null;
    }
  };

  activeCleanup = cleanup;
  return cleanup;
}
