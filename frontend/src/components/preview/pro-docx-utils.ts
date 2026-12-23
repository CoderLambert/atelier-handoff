/**
 * @file 专业 DOCX 预览的纯函数工具（缩放裁剪、基于 DOM 节点的目录提取与锚点分配、纯文本字数统计）。
 * @implementation 不使用正则改写 HTML，直接基于 DOMPurify 输出的 DOM 节点提取 h1-h3 目录并统计中英文字数。
 * @updated 2026-12-22T20:10:00-08:00
 */
import { documentPreviewBytes } from '@shared/sessions/document-attachments';

export const DOCX_MAX_PREVIEW_BYTES = documentPreviewBytes;
export const DOCX_MIN_ZOOM = 0.75;
export const DOCX_MAX_ZOOM = 1.75;

export interface DocxOutlineItem {
  readonly id: string;
  readonly title: string;
  readonly level: 1 | 2 | 3;
}

export interface DocxHeadingNodeLike {
  readonly tagName: string;
  readonly textContent: string | null;
  setAttribute(name: string, value: string): void;
}

export function clampDocxZoom(zoom: number): number {
  if (!Number.isFinite(zoom)) return 1;
  return Math.min(DOCX_MAX_ZOOM, Math.max(DOCX_MIN_ZOOM, Math.round(zoom * 100) / 100));
}

function parseHeadingLevel(tagName: string): 1 | 2 | 3 | null {
  const upper = tagName.toUpperCase();
  if (upper === 'H1') return 1;
  if (upper === 'H2') return 2;
  if (upper === 'H3') return 3;
  return null;
}

/**
 * 遍历 DOMPurify 清洗后 DOM 中的 h1-h3 节点，分配稳定锚点 id 并提取目录列表。
 */
export function extractDocxOutlineFromNodes(
  nodes: Iterable<DocxHeadingNodeLike>,
): readonly DocxOutlineItem[] {
  const headings: DocxOutlineItem[] = [];
  let index = 0;
  for (const node of nodes) {
    const level = parseHeadingLevel(node.tagName);
    if (!level) continue;
    const title = (node.textContent ?? '').replace(/\s+/gu, ' ').trim();
    if (!title) continue;
    const id = `atelier-docx-h-${index}`;
    index += 1;
    node.setAttribute('id', id);
    headings.push({ id, title, level });
  }
  return headings;
}

/**
 * 统计纯文本中英文混合文档的词/字数（中文等 CJK 按单字计，拉丁/数字按词计）。
 */
export function countDocxWords(plainText: string): number {
  const trimmed = plainText.trim();
  if (!trimmed) return 0;
  const cjkMatches = trimmed.match(/[\u4e00-\u9fff\u3400-\u4dbf\u3040-\u30ff\uac00-\ud7af]/gu);
  const cjkCount = cjkMatches ? cjkMatches.length : 0;
  const withoutCjk = trimmed.replace(
    /[\u4e00-\u9fff\u3400-\u4dbf\u3040-\u30ff\uac00-\ud7af]/gu,
    ' ',
  );
  const latinWords = withoutCjk
    .split(/[^a-zA-Z0-9_'-]+/u)
    .map((part) => part.trim())
    .filter((part) => part.length > 0);
  return cjkCount + latinWords.length;
}
