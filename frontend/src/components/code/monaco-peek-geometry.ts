/**
 * @file 计算 Monaco 内联 Peek 卡片的对称留白宽度与水平居中偏移（纯计算，零浏览器依赖）。
 * @implementation 遵循 DESIGN.md Operate 模式：左右保留对称呼吸留白（不贴边铺满），超宽屏上限 1160px，默认 62/38 分栏与 18 行高度，确保代码预览完整可读、右侧引用列表不拥挤且无死空白带。
 * @updated 2026-12-23T09:04:00-08:00
 */

export interface PeekViewportLayoutInput {
  readonly width: number;
  readonly contentLeft: number;
  readonly minimapWidth: number;
  readonly minimapLeft: number;
  readonly verticalScrollbarWidth: number;
}

export interface PeekWidgetGeometry {
  readonly width: number;
  readonly left: number;
}

export const DEFAULT_PEEK_VIEW_LAYOUT = {
  ratio: 0.62,
  heightInLines: 18,
} as const;

const PEEK_MAX_CARD_WIDTH = 1160;
const PEEK_MIN_CARD_WIDTH = 420;
const PEEK_WIDE_MARGIN = 24;
const PEEK_NARROW_MARGIN = 12;

/**
 * Computes symmetrically inset card width and horizontal offset for Monaco's ReferenceWidget.
 * Leaves crisp breathing room on both edges without cramping code preview or leaving a dead
 * whitespace wall on wide desktop editors.
 */
export function computePeekWidgetGeometry(info: PeekViewportLayoutInput): PeekWidgetGeometry {
  const baseLeft = info.minimapWidth > 0 && info.minimapLeft === 0 ? info.minimapWidth : 0;
  const availWidth = Math.max(0, info.width - info.minimapWidth - info.verticalScrollbarWidth);
  if (availWidth <= PEEK_MIN_CARD_WIDTH) {
    return { width: availWidth, left: baseLeft };
  }

  const margin = availWidth >= 720 ? PEEK_WIDE_MARGIN : PEEK_NARROW_MARGIN;
  const usableWidth = Math.max(PEEK_MIN_CARD_WIDTH, availWidth - margin * 2);
  const cardWidth = Math.min(PEEK_MAX_CARD_WIDTH, usableWidth);
  const centeredLeft = Math.max(margin, Math.round((availWidth - cardWidth) / 2));

  return {
    width: Math.round(cardWidth),
    left: Math.round(baseLeft + centeredLeft),
  };
}
