/**
 * @file 计算 Monaco 内联 Peek 卡片的对称留白宽度、水平居中偏移与补全详情默认展开种子（纯计算，零浏览器依赖）。
 * @implementation 遵循 DESIGN.md Operate 模式：左右保留对称呼吸留白（不贴边铺满），超宽屏上限 1160px，默认 62/38 分栏与 18 行高度，并提供 expandSuggestionDocs 首次默认展开种子函数以尊重用户手动切换。
 * @updated 2026-12-29T21:22:00-08:00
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

export interface MonacoStorageServiceLike {
  get(key: string, scope: number, fallbackValue?: string): string | undefined;
  store(key: string, value: string, scope: number, target: number): void;
}

export const EXPAND_SUGGESTION_DOCS_STORAGE_KEY = 'expandSuggestionDocs';

export const DEFAULT_PEEK_VIEW_LAYOUT = {
  ratio: 0.62,
  heightInLines: 18,
} as const;

const PEEK_MAX_CARD_WIDTH = 1160;
const PEEK_MIN_CARD_WIDTH = 420;
const PEEK_WIDE_MARGIN = 24;
const PEEK_NARROW_MARGIN = 12;

/**
 * Seeds Monaco's `expandSuggestionDocs` storage preference to `'true'` only when unset,
 * so snippet code previews and official-doc explanations appear automatically on selection
 * while still honoring the user's explicit Ctrl+Space toggle.
 */
export function seedExpandSuggestionDocsDefault(storage: MonacoStorageServiceLike): void {
  const existing = storage.get(EXPAND_SUGGESTION_DOCS_STORAGE_KEY, 0);
  if (existing === undefined) {
    storage.store(EXPAND_SUGGESTION_DOCS_STORAGE_KEY, 'true', 0, 0);
  }
}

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
