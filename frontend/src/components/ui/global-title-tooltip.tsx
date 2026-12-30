/**
 * @file 全局原生 title 提示接管桥，将宿主与插件中遗留的原生 title 统一渲染为 shadcn Tooltip。
 * @implementation 悬停或键盘聚焦带有 title 属性的 HTML 元素时暂存并移除原生 title 以屏蔽系统黑框提示，通过 Radix TooltipContent 渲染主题一致的浮层并在离开、点击、滚动或 Esc 时立即还原。
 * @updated 2026-12-29T21:20:00-08:00
 */
import { useEffect, useRef, useState } from 'react';
import { Tooltip, TooltipContent, TooltipTrigger } from './tooltip';

const STASH_ATTR = 'data-atelier-native-title';
const DEFAULT_OPEN_DELAY_MS = 280;
const SKIP_DELAY_WINDOW_MS = 240;

export interface TooltipAnchorRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

interface ActiveTooltipState {
  text: string;
  rect: TooltipAnchorRect;
}

/**
 * 解析目标节点（或其最近祖先）上可用于提示的 HTML 元素，跳过 iframe 与非 HTML 节点。
 */
export function resolveNativeTitleTarget(rawTarget: EventTarget | null): HTMLElement | null {
  if (!rawTarget || typeof HTMLElement === 'undefined') return null;
  let node: Node | null = rawTarget instanceof Node ? rawTarget : null;
  while (node) {
    if (node instanceof HTMLElement && node.tagName !== 'IFRAME') {
      const title = node.getAttribute('title') ?? node.getAttribute(STASH_ATTR);
      if (title && title.trim().length > 0) {
        return node;
      }
    }
    node = node.parentNode;
  }
  return null;
}

/**
 * 暂存并移除元素原生 title 属性，返回规范化后的提示文本。
 */
export function suppressNativeTitle(el: HTMLElement): string | null {
  const existing = el.getAttribute('title');
  if (existing !== null) {
    const trimmed = existing.trim();
    if (!trimmed) return null;
    el.setAttribute(STASH_ATTR, existing);
    el.removeAttribute('title');
    return trimmed;
  }
  const stashed = el.getAttribute(STASH_ATTR);
  return stashed && stashed.trim().length > 0 ? stashed.trim() : null;
}

/**
 * 还原先前暂存的原生 title 属性，确保不影响基于 [title] 选择器的测试或 DOM 语义。
 */
export function restoreNativeTitle(el: HTMLElement | null): void {
  if (!el) return;
  const stashed = el.getAttribute(STASH_ATTR);
  if (stashed === null) return;
  if (!el.hasAttribute('title')) {
    el.setAttribute('title', stashed);
  }
  el.removeAttribute(STASH_ATTR);
}

function readAnchorRect(el: HTMLElement): TooltipAnchorRect | null {
  if (!el.isConnected) return null;
  const rect = el.getBoundingClientRect();
  if (rect.width <= 0 && rect.height <= 0) return null;
  return { left: rect.left, top: rect.top, width: rect.width, height: rect.height };
}

/**
 * 挂载在根 TooltipProvider 内的全局桥接组件，确保全仓与所有插件都不再弹出原生浏览器黑框提示。
 */
export function GlobalTitleTooltipBridge() {
  const [active, setActive] = useState<ActiveTooltipState | null>(null);
  const currentTargetRef = useRef<HTMLElement | null>(null);
  const openTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastClosedAtRef = useRef<number>(0);

  useEffect(() => {
    if (typeof document === 'undefined' || typeof window === 'undefined') return;

    const clearOpenTimer = () => {
      if (openTimerRef.current !== null) {
        clearTimeout(openTimerRef.current);
        openTimerRef.current = null;
      }
    };

    const dismiss = (markClosedTimestamp: boolean) => {
      clearOpenTimer();
      restoreNativeTitle(currentTargetRef.current);
      currentTargetRef.current = null;
      setActive((prev) => {
        if (prev && markClosedTimestamp) {
          lastClosedAtRef.current = Date.now();
        }
        return null;
      });
    };

    const activate = (target: HTMLElement, immediate: boolean) => {
      if (currentTargetRef.current === target) return;
      dismiss(true);

      const text = suppressNativeTitle(target);
      if (!text) return;
      currentTargetRef.current = target;

      const showNow = () => {
        if (currentTargetRef.current !== target) return;
        const rect = readAnchorRect(target);
        if (!rect) {
          dismiss(false);
          return;
        }
        setActive({ text, rect });
      };

      const withinSkipWindow = Date.now() - lastClosedAtRef.current <= SKIP_DELAY_WINDOW_MS;
      if (immediate || withinSkipWindow) {
        showNow();
      } else {
        openTimerRef.current = setTimeout(showNow, DEFAULT_OPEN_DELAY_MS);
      }
    };

    const onPointerOver = (event: PointerEvent) => {
      if (event.pointerType === 'touch') return;
      const target = resolveNativeTitleTarget(event.target);
      if (!target) {
        if (currentTargetRef.current) dismiss(true);
        return;
      }
      activate(target, false);
    };

    const onPointerOut = (event: PointerEvent) => {
      const current = currentTargetRef.current;
      if (!current) return;
      const related = event.relatedTarget instanceof Node ? event.relatedTarget : null;
      if (related && current.contains(related)) return;
      const nextTarget = resolveNativeTitleTarget(related);
      if (nextTarget && nextTarget === current) return;
      dismiss(true);
    };

    const onFocusIn = (event: FocusEvent) => {
      const target = resolveNativeTitleTarget(event.target);
      if (!target) return;
      if (target.matches(':focus-visible')) {
        activate(target, false);
      }
    };

    const onFocusOut = () => {
      if (currentTargetRef.current) dismiss(false);
    };

    const onImmediateDismiss = () => {
      if (currentTargetRef.current) dismiss(false);
    };

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && currentTargetRef.current) {
        dismiss(false);
      }
    };

    document.addEventListener('pointerover', onPointerOver, { passive: true });
    document.addEventListener('pointerout', onPointerOut, { passive: true });
    document.addEventListener('pointerdown', onImmediateDismiss, { capture: true, passive: true });
    document.addEventListener('focusin', onFocusIn);
    document.addEventListener('focusout', onFocusOut);
    document.addEventListener('scroll', onImmediateDismiss, { capture: true, passive: true });
    document.addEventListener('keydown', onKeyDown, { capture: true });
    window.addEventListener('blur', onImmediateDismiss);
    window.addEventListener('resize', onImmediateDismiss, { passive: true });

    return () => {
      clearOpenTimer();
      restoreNativeTitle(currentTargetRef.current);
      currentTargetRef.current = null;
      document.removeEventListener('pointerover', onPointerOver);
      document.removeEventListener('pointerout', onPointerOut);
      document.removeEventListener('pointerdown', onImmediateDismiss, { capture: true });
      document.removeEventListener('focusin', onFocusIn);
      document.removeEventListener('focusout', onFocusOut);
      document.removeEventListener('scroll', onImmediateDismiss, { capture: true });
      document.removeEventListener('keydown', onKeyDown, { capture: true });
      window.removeEventListener('blur', onImmediateDismiss);
      window.removeEventListener('resize', onImmediateDismiss);
    };
  }, []);

  if (!active) return null;

  return (
    <Tooltip open>
      <TooltipTrigger asChild>
        <span
          aria-hidden="true"
          style={{
            position: 'fixed',
            left: active.rect.left,
            top: active.rect.top,
            width: active.rect.width,
            height: active.rect.height,
            pointerEvents: 'none',
          }}
        />
      </TooltipTrigger>
      <TooltipContent side="top" sideOffset={6} collisionPadding={12}>
        {active.text}
      </TooltipContent>
    </Tooltip>
  );
}
