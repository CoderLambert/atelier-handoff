/**
 * @file 专业 PDF 预览工具函数（页码边界、缩放边界、全文检索与目录扁平化）。
 * @implementation 纯函数实现，便于单元测试覆盖 PDF 翻页、跨页搜索片段生成与嵌套书签解析。
 * @updated 2026-12-22T18:55:00-08:00
 */

export const MIN_PDF_ZOOM = 0.5;
export const MAX_PDF_ZOOM = 3;

export interface PdfSearchMatch {
  readonly pageNumber: number;
  readonly matchIndexInPage: number;
  readonly snippet: string;
}

export interface PdfOutlineTreeNode {
  readonly title: string;
  readonly pageNumber: number | null;
  readonly items?: readonly PdfOutlineTreeNode[];
}

export interface FlatPdfOutlineItem {
  readonly title: string;
  readonly pageNumber: number | null;
  readonly depth: number;
}

export function clampPdfPage(page: number, totalPages: number): number {
  const safeTotal = Math.max(1, Math.floor(Number.isFinite(totalPages) ? totalPages : 1));
  if (!Number.isFinite(page)) return 1;
  return Math.min(safeTotal, Math.max(1, Math.floor(page)));
}

export function clampPdfZoom(zoom: number): number {
  if (!Number.isFinite(zoom)) return 1;
  return Math.min(MAX_PDF_ZOOM, Math.max(MIN_PDF_ZOOM, Number(zoom.toFixed(4))));
}

function buildSnippet(text: string, matchIndex: number, queryLength: number): string {
  const radius = 36;
  const start = Math.max(0, matchIndex - radius);
  const end = Math.min(text.length, matchIndex + queryLength + radius);
  const prefix = start > 0 ? '…' : '';
  const suffix = end < text.length ? '…' : '';
  return `${prefix}${text.slice(start, end).replace(/\s+/gu, ' ').trim()}${suffix}`;
}

export function searchPdfPageTexts(
  pageTexts: readonly string[],
  rawQuery: string,
): readonly PdfSearchMatch[] {
  const query = rawQuery.trim().toLowerCase();
  if (!query) return [];
  const matches: PdfSearchMatch[] = [];
  for (let pageIdx = 0; pageIdx < pageTexts.length; pageIdx += 1) {
    const pageText = pageTexts[pageIdx] ?? '';
    const lower = pageText.toLowerCase();
    let searchFrom = 0;
    let matchIndexInPage = 0;
    while (searchFrom < lower.length) {
      const found = lower.indexOf(query, searchFrom);
      if (found === -1) break;
      matches.push({
        pageNumber: pageIdx + 1,
        matchIndexInPage,
        snippet: buildSnippet(pageText, found, query.length),
      });
      matchIndexInPage += 1;
      searchFrom = found + query.length;
    }
  }
  return matches;
}

export function flattenPdfOutline(
  nodes: readonly PdfOutlineTreeNode[],
  depth = 0,
): readonly FlatPdfOutlineItem[] {
  const result: FlatPdfOutlineItem[] = [];
  for (const node of nodes) {
    const title = node.title.trim();
    if (title) {
      result.push({
        title,
        pageNumber: node.pageNumber,
        depth,
      });
    }
    if (node.items && node.items.length > 0) {
      result.push(...flattenPdfOutline(node.items, depth + 1));
    }
  }
  return result;
}
