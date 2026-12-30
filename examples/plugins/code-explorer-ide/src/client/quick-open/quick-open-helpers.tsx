/**
 * @file QuickOpenPalette 的符号徽标映射、可见性判断与高亮片段渲染辅助函数。
 * @implementation 从 QuickOpenPalette 拆离纯辅助函数与常量，保持主弹窗组件职责清晰。
 * @updated 2026-12-29T23:45:00-08:00
 */
import type { OutlineSymbolKind } from '../outline-utils';
import { splitHighlightSegments } from '../quick-open-utils';

export interface WorkspaceIndexCacheEntry {
  readonly files: readonly string[];
  readonly truncated: boolean;
}

export const SYMBOL_KIND_BADGE: Record<OutlineSymbolKind, string> = {
  function: 'fn',
  class: 'cls',
  interface: 'iface',
  type: 'type',
  enum: 'enum',
  method: 'mtd',
  const: 'const',
  heading: 'H',
  property: 'prop',
};

export function isWorkbenchVisibleInDom(): boolean {
  if (typeof document === 'undefined') return false;
  return Boolean(
    document.querySelector('[data-workbench-shell="true"][data-workbench-visible="true"]'),
  );
}

export function renderHighlighted(text: string, indices: readonly number[]) {
  const segments = splitHighlightSegments(text, indices);
  return segments.map((seg, i) =>
    seg.hit ? (
      <mark key={i} className="ce-qo-hit">
        {seg.text}
      </mark>
    ) : (
      <span key={i}>{seg.text}</span>
    ),
  );
}
