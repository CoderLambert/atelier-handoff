/**
 * @file 计算 Monaco 内联 Peek 卡片的留白宽度与水平偏移（纯计算，零浏览器依赖）。
 * @implementation 约束 Peek 卡片不铺满编辑器整宽，保留左右呼吸间距并限制最大宽度，确保左侧代码预览宽度紧凑舒适、右侧引用列表有充足阅读空间。
 * @updated 2026-12-23T08:58:00-08:00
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
  ratio: 0.54,
  heightInLines: 14,
} as const;

const PEEK_MAX_CARD_WIDTH = 860;
const PEEK_MIN_CARD_WIDTH = 360;
const PEEK_WIDE_MARGIN = 28;
const PEEK_NARROW_MARGIN = 12;

/**
 * Computes inset card width and horizontal offset for Monaco's ReferenceWidget.
 * Keeps breathing room on both sides and caps total width so the left preview pane
 * stays comfortably readable instead of stretching across the entire viewport.
 */
export function computePeekWidgetGeometry(info: PeekViewportLayoutInput): PeekWidgetGeometry {
  const baseLeft = info.minimapWidth > 0 && info.minimapLeft === 0 ? info.minimapWidth : 0;
  const availWidth = Math.max(0, info.width - info.minimapWidth - info.verticalScrollbarWidth);
  if (availWidth <= PEEK_MIN_CARD_WIDTH) {
    return { width: availWidth, left: baseLeft };
  }

  const margin = availWidth >= 680 ? PEEK_WIDE_MARGIN : PEEK_NARROW_MARGIN;
  const usableWidth = Math.max(PEEK_MIN_CARD_WIDTH, availWidth - margin * 2);
  const cardWidth = Math.min(PEEK_MAX_CARD_WIDTH, usableWidth);

  const alignedLeft = Math.max(margin, Math.min(info.contentLeft - 6, 48));
  const maxLeft = Math.max(margin, availWidth - cardWidth - margin);
  const relativeLeft = Math.min(alignedLeft, maxLeft);

  return {
    width: Math.round(cardWidth),
    left: Math.round(baseLeft + relativeLeft),
  };
}
