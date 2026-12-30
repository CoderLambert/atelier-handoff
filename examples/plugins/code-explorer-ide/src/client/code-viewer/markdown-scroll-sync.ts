/**
 * @file 提供 Markdown 分屏预览双向滚动同步的锚点提取、线性插值与回声抑制纯函数。
 * @implementation 基于 [data-source-line] 锚点执行双向线性插值，并通过 120ms 来源锁抑制程序化滚动引起的反向震荡。
 * @updated 2026-12-30T08:25:00-08:00
 */

export interface SourceLineAnchor {
  readonly line: number;
  readonly offsetTop: number;
}

export type ScrollSyncSource = 'editor' | 'preview';

export interface ScrollSyncLock {
  readonly source: ScrollSyncSource;
  readonly until: number;
}

export const SCROLL_SYNC_LOCK_MS = 120;

export function shouldIgnoreScrollEcho(
  lock: ScrollSyncLock | null,
  currentSource: ScrollSyncSource,
  nowMs: number,
): boolean {
  if (!lock) return false;
  return lock.source !== currentSource && nowMs <= lock.until;
}

export function interpolatePreviewScrollTop(
  editorTopLine: number,
  anchors: readonly SourceLineAnchor[],
  maxScrollTop: number,
): number | null {
  if (anchors.length === 0) return null;
  const clampedMax = Math.max(0, maxScrollTop);
  const first = anchors[0];
  const last = anchors[anchors.length - 1];
  if (!first || !last) return null;

  if (editorTopLine <= first.line) {
    return Math.min(clampedMax, Math.max(0, first.offsetTop));
  }
  if (editorTopLine >= last.line) {
    return Math.min(clampedMax, Math.max(0, last.offsetTop));
  }

  for (let i = 0; i < anchors.length - 1; i += 1) {
    const start = anchors[i];
    const end = anchors[i + 1];
    if (!start || !end) continue;
    if (editorTopLine >= start.line && editorTopLine <= end.line) {
      const span = end.line - start.line;
      const ratio = span > 0 ? (editorTopLine - start.line) / span : 0;
      const rawOffset = start.offsetTop + ratio * (end.offsetTop - start.offsetTop);
      return Math.min(clampedMax, Math.max(0, Math.round(rawOffset)));
    }
  }
  return Math.min(clampedMax, Math.max(0, last.offsetTop));
}

export function interpolateEditorTopLine(
  previewScrollTop: number,
  anchors: readonly SourceLineAnchor[],
  totalLines: number,
): number | null {
  if (anchors.length === 0) return null;
  const maxLine = Math.max(1, totalLines);
  const first = anchors[0];
  const last = anchors[anchors.length - 1];
  if (!first || !last) return null;

  if (previewScrollTop <= first.offsetTop) {
    return Math.min(maxLine, Math.max(1, Math.round(first.line)));
  }
  if (previewScrollTop >= last.offsetTop) {
    return Math.min(maxLine, Math.max(1, Math.round(last.line)));
  }

  for (let i = 0; i < anchors.length - 1; i += 1) {
    const start = anchors[i];
    const end = anchors[i + 1];
    if (!start || !end) continue;
    if (previewScrollTop >= start.offsetTop && previewScrollTop <= end.offsetTop) {
      const span = end.offsetTop - start.offsetTop;
      const ratio = span > 0 ? (previewScrollTop - start.offsetTop) / span : 0;
      const rawLine = start.line + ratio * (end.line - start.line);
      return Math.min(maxLine, Math.max(1, Math.round(rawLine)));
    }
  }
  return Math.min(maxLine, Math.max(1, Math.round(last.line)));
}

export function collectSourceLineAnchors(container: HTMLElement): readonly SourceLineAnchor[] {
  const containerRect = container.getBoundingClientRect();
  const nodes = container.querySelectorAll<HTMLElement>('[data-source-line]');
  const anchors: SourceLineAnchor[] = [];
  for (const node of nodes) {
    const rawLine = node.getAttribute('data-source-line');
    if (!rawLine) continue;
    const line = Number.parseInt(rawLine, 10);
    if (!Number.isFinite(line) || line < 1) continue;
    const offsetTop = node.getBoundingClientRect().top - containerRect.top + container.scrollTop;
    const prev = anchors[anchors.length - 1];
    if (prev && prev.line === line) continue;
    if (prev && line < prev.line) continue;
    anchors.push({ line, offsetTop: Math.max(0, offsetTop) });
  }
  return anchors;
}
