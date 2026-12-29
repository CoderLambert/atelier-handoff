/**
 * @file 经由 body Portal 渲染的 Activity Rail KeyTips 纯视觉浮动胶囊层。
 * @implementation 绕过侧栏 overflow-x 裁剪，使用 ResizeObserver 与 visualViewport 实时对齐 [data-rail-id] 锚点，钳制视口边界并保持 aria-hidden 无障碍合规。
 * @updated 2026-12-29T06:44:00-08:00
 */
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import type { ResolvedRailKeyTip } from './rail-keytips';

interface PositionedPill {
  readonly tip: ResolvedRailKeyTip;
  readonly top: number;
  readonly left: number;
}

const VIEWPORT_PADDING = 16;

function measureVisiblePills(tips: readonly ResolvedRailKeyTip[]): PositionedPill[] {
  if (typeof document === 'undefined' || typeof window === 'undefined') return [];
  const nav = document.querySelector('.activity-rail-nav');
  const navRect = nav ? nav.getBoundingClientRect() : null;
  const maxTop = Math.max(VIEWPORT_PADDING, window.innerHeight - VIEWPORT_PADDING);
  const result: PositionedPill[] = [];

  for (const tip of tips) {
    if (tip.key === null) continue;
    const anchor = document.querySelector(`[data-rail-id="${CSS.escape(tip.id)}"]`);
    if (!anchor) continue;
    const rect = anchor.getBoundingClientRect();
    if (rect.width === 0 && rect.height === 0) continue;

    // Hide pills scrolled outside the scrollable rail nav viewport.
    if (nav && navRect && nav.contains(anchor)) {
      const midY = rect.top + rect.height / 2;
      if (midY < navRect.top || midY > navRect.bottom) continue;
    }

    const rawTop = rect.top + rect.height / 2;
    result.push({
      tip,
      top: Math.min(maxTop, Math.max(VIEWPORT_PADDING, rawTop)),
      left: rect.right + 8,
    });
  }
  return result;
}

export interface RailKeytipLayerProps {
  readonly visible: boolean;
  readonly tips: readonly ResolvedRailKeyTip[];
}

export function RailKeytipLayer({ visible, tips }: RailKeytipLayerProps) {
  const [pills, setPills] = useState<PositionedPill[]>([]);

  useEffect(() => {
    if (!visible) {
      setPills([]);
      return;
    }
    let frame = 0;
    const sync = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        setPills(measureVisiblePills(tips));
      });
    };

    sync();
    const rail = document.querySelector('.activity-rail');
    const nav = document.querySelector('.activity-rail-nav');
    const observer =
      typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => sync()) : null;
    if (observer) {
      if (rail) observer.observe(rail);
      if (nav) observer.observe(nav);
      observer.observe(document.body);
    }

    nav?.addEventListener('scroll', sync, { passive: true });
    window.addEventListener('resize', sync, { passive: true });
    window.addEventListener('scroll', sync, { passive: true, capture: true });
    const visualViewport = window.visualViewport;
    visualViewport?.addEventListener('resize', sync, { passive: true });

    return () => {
      cancelAnimationFrame(frame);
      observer?.disconnect();
      nav?.removeEventListener('scroll', sync);
      window.removeEventListener('resize', sync);
      window.removeEventListener('scroll', sync, true);
      visualViewport?.removeEventListener('resize', sync);
    };
  }, [visible, tips]);

  if (!visible || typeof document === 'undefined' || pills.length === 0) {
    return null;
  }

  return createPortal(
    <div className="rail-keytip-layer" aria-hidden="true">
      {pills.map(({ tip, top, left }) => (
        <span
          key={tip.id}
          className="rail-keytip-pill"
          style={{ top: `${top}px`, left: `${left}px` }}
        >
          <kbd>{tip.key}</kbd>
          <span>{tip.label}</span>
        </span>
      ))}
    </div>,
    document.body,
  );
}
