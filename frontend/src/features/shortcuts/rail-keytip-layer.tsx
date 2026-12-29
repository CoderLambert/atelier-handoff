/**
 * @file 经由 body Portal 渲染的 Activity Rail KeyTips 浮动胶囊层。
 * @implementation 绕过侧栏 overflow-x 裁剪，实时对齐 [data-rail-id] 锚点，滚动出可视区自动隐藏并支持鼠标点击跳转。
 * @updated 2026-12-29T05:57:00-08:00
 */
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import type { ResolvedRailKeyTip } from './rail-keytips';

interface PositionedPill {
  readonly tip: ResolvedRailKeyTip;
  readonly top: number;
  readonly left: number;
}

function measureVisiblePills(tips: readonly ResolvedRailKeyTip[]): PositionedPill[] {
  if (typeof document === 'undefined') return [];
  const nav = document.querySelector('.activity-rail-nav');
  const navRect = nav ? nav.getBoundingClientRect() : null;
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

    result.push({
      tip,
      top: rect.top + rect.height / 2,
      left: rect.right + 8,
    });
  }
  return result;
}

export interface RailKeytipLayerProps {
  readonly visible: boolean;
  readonly tips: readonly ResolvedRailKeyTip[];
  readonly onSelect: (tip: ResolvedRailKeyTip) => void;
}

export function RailKeytipLayer({ visible, tips, onSelect }: RailKeytipLayerProps) {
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
    const nav = document.querySelector('.activity-rail-nav');
    nav?.addEventListener('scroll', sync, { passive: true });
    window.addEventListener('resize', sync, { passive: true });
    window.addEventListener('scroll', sync, { passive: true, capture: true });

    return () => {
      cancelAnimationFrame(frame);
      nav?.removeEventListener('scroll', sync);
      window.removeEventListener('resize', sync);
      window.removeEventListener('scroll', sync, true);
    };
  }, [visible, tips]);

  if (!visible || typeof document === 'undefined' || pills.length === 0) {
    return null;
  }

  return createPortal(
    <div className="rail-keytip-layer" aria-hidden="true">
      {pills.map(({ tip, top, left }) => (
        <button
          key={tip.id}
          type="button"
          tabIndex={-1}
          className="rail-keytip-pill"
          style={{ top: `${top}px`, left: `${left}px` }}
          onClick={() => onSelect(tip)}
        >
          <kbd>{tip.key}</kbd>
          <span>{tip.label}</span>
        </button>
      ))}
    </div>,
    document.body,
  );
}
