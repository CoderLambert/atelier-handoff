/**
 * @file OOXML PPTX 幻灯片 EMU 坐标、形状样式、内嵌图片与表格解析器。
 * @implementation 解析 ppt/presentation.xml 画布尺寸、slideN.xml 形状/图片/表格/组合形状坐标与样式，以及 .rels 关系表，为前端 16:9 定位画布提供轻量级渲染数据。
 * @updated 2026-12-23T00:15:00-08:00
 */
import { posix } from 'node:path';
import {
  normalizeSafeArchiveEntryPath,
  type PptxSlideElement,
  type PptxTextParagraph,
} from './archive-common.js';

export const DEFAULT_SLIDE_WIDTH_EMU = 12_192_000; // 16:9 widescreen (13.333 in)
export const DEFAULT_SLIDE_HEIGHT_EMU = 6_858_000; // 16:9 widescreen (7.5 in)

interface GroupTransform {
  readonly offX: number; readonly offY: number; readonly extX: number; readonly extY: number;
  readonly chOffX: number; readonly chOffY: number; readonly chExtX: number; readonly chExtY: number;
}

export function decodeXmlEntities(input: string): string {
  return input
    .replace(/&amp;/gu, '&')
    .replace(/&lt;/gu, '<')
    .replace(/&gt;/gu, '>')
    .replace(/&quot;/gu, '"')
    .replace(/&apos;/gu, "'")
    .replace(/&#x([0-9a-fA-F]+);/gu, (_, h: string) => { const c = Number.parseInt(h, 16); return c > 0 && c <= 0x10ffff ? String.fromCodePoint(c) : ''; })
    .replace(/&#(\d+);/gu, (_, d: string) => { const c = Number.parseInt(d, 10); return c > 0 && c <= 0x10ffff ? String.fromCodePoint(c) : ''; });
}

export function parsePresentationSlideSize(presXml: string): { width: number; height: number } {
  const match = /<p:sldSz\b([^>]*?)\/?>/u.exec(presXml);
  const attrs = match?.[1] ?? '';
  const cx = Number.parseInt(readAttr(attrs, 'cx') ?? '', 10);
  const cy = Number.parseInt(readAttr(attrs, 'cy') ?? '', 10);
  return cx > 0 && cy > 0 ? { width: cx, height: cy } : { width: DEFAULT_SLIDE_WIDTH_EMU, height: DEFAULT_SLIDE_HEIGHT_EMU };
}

export function extractTopLevelElements(
  xml: string,
  tagName: string,
): { readonly blocks: string[]; readonly stripped: string } {
  const blocks: string[] = [];
  const strippedParts: string[] = [];
  const tokenRe = new RegExp(`<(\\/?)${tagName}\\b[^>]*?(/?)>`, 'gu');
  let depth = 0;
  let blockStart = -1;
  let lastStrippedPos = 0;

  for (const match of xml.matchAll(tokenRe)) {
    const idx = match.index ?? 0;
    const isClosing = match[1] === '/';
    const isSelfClosing = match[2] === '/';
    const tokenEnd = idx + match[0].length;

    if (!isClosing && !isSelfClosing) {
      if (depth === 0) { strippedParts.push(xml.slice(lastStrippedPos, idx)); blockStart = idx; }
      depth += 1;
    } else if (isClosing && depth > 0) {
      depth -= 1;
      if (depth === 0 && blockStart !== -1) { blocks.push(xml.slice(blockStart, tokenEnd)); lastStrippedPos = tokenEnd; blockStart = -1; }
    }
  }
  strippedParts.push(xml.slice(lastStrippedPos));
  return { blocks, stripped: strippedParts.join('') };
}

function readAttr(attrs: string, name: string): string | null {
  const re = new RegExp(`\\b${name}=(?:"([^"]+)"|'([^']+)')`, 'u');
  const m = re.exec(attrs);
  return m?.[1] ?? m?.[2] ?? null;
}

function extractHexColor(xml: string): string | undefined {
  const m = /<a:srgbClr\b[^>]*\bval=(?:"([0-9a-fA-F]{6})"|'([0-9a-fA-F]{6})')/u.exec(xml);
  const hex = m?.[1] ?? m?.[2];
  return hex ? `#${hex.toUpperCase()}` : undefined;
}

function parseXfrmBox(
  xml: string,
  slideW: number,
  slideH: number,
  group?: GroupTransform,
): { x: number; y: number; w: number; h: number } | null {
  const xfrmMatch = /<(?:a|p):xfrm\b[^>]*>([\s\S]*?)<\/(?:a|p):xfrm>/u.exec(xml);
  if (!xfrmMatch?.[1]) return null;
  const body = xfrmMatch[1];
  const offMatch = /<a:off\b([^>]*?)\/?>/u.exec(body);
  const extMatch = /<a:ext\b([^>]*?)\/?>/u.exec(body);
  if (!offMatch?.[1] || !extMatch?.[1]) return null;

  let x = Number.parseInt(readAttr(offMatch[1], 'x') ?? '', 10);
  let y = Number.parseInt(readAttr(offMatch[1], 'y') ?? '', 10);
  let cx = Number.parseInt(readAttr(extMatch[1], 'cx') ?? '', 10);
  let cy = Number.parseInt(readAttr(extMatch[1], 'cy') ?? '', 10);
  if (![x, y, cx, cy].every(Number.isFinite) || cx <= 0 || cy <= 0) return null;

  if (group && group.chExtX > 0 && group.chExtY > 0) {
    const scaleX = group.extX / group.chExtX;
    const scaleY = group.extY / group.chExtY;
    x = group.offX + (x - group.chOffX) * scaleX;
    y = group.offY + (y - group.chOffY) * scaleY;
    cx *= scaleX;
    cy *= scaleY;
  }

  const pct = (v: number, total: number) => Math.round((v / total) * 10000) / 100;
  return { x: pct(x, slideW), y: pct(y, slideH), w: pct(cx, slideW), h: pct(cy, slideH) };
}

function parseGroupTransform(grpSpPrXml: string): GroupTransform | undefined {
  const xfrmMatch = /<a:xfrm\b[^>]*>([\s\S]*?)<\/a:xfrm>/u.exec(grpSpPrXml);
  if (!xfrmMatch?.[1]) return undefined;
  const b = xfrmMatch[1];
  const off = /<a:off\b([^>]*?)\/?>/u.exec(b)?.[1], ext = /<a:ext\b([^>]*?)\/?>/u.exec(b)?.[1];
  const chOff = /<a:chOff\b([^>]*?)\/?>/u.exec(b)?.[1], chExt = /<a:chExt\b([^>]*?)\/?>/u.exec(b)?.[1];
  if (!off || !ext || !chOff || !chExt) return undefined;
  const num = (s: string, k: string) => Number.parseInt(readAttr(s, k) ?? '', 10);
  const nums = [num(off, 'x'), num(off, 'y'), num(ext, 'cx'), num(ext, 'cy'), num(chOff, 'x'), num(chOff, 'y'), num(chExt, 'cx'), num(chExt, 'cy')];
  if (!nums.every(Number.isFinite)) return undefined;
  return {
    offX: nums[0] ?? 0, offY: nums[1] ?? 0, extX: nums[2] ?? 0, extY: nums[3] ?? 0,
    chOffX: nums[4] ?? 0, chOffY: nums[5] ?? 0, chExtX: nums[6] ?? 0, chExtY: nums[7] ?? 0,
  };
}

export function extractStyledParagraphs(xml: string): PptxTextParagraph[] {
  const paragraphs: PptxTextParagraph[] = [];
  for (const pMatch of xml.matchAll(/<a:p\b[^>]*>([\s\S]*?)<\/a:p>/gu)) {
    const body = pMatch[1] ?? '';
    const pPrMatch = /<a:pPr\b([^>]*?)\/?>/u.exec(body);
    const algn = pPrMatch?.[1] ? readAttr(pPrMatch[1], 'algn') : null;
    const align = algn === 'ctr' ? 'center' : algn === 'r' ? 'right' : 'left';

    const runs: string[] = [];
    let fontSizePt: number | undefined;
    let bold = false;
    let color: string | undefined;

    for (const rMatch of body.matchAll(/<a:r\b[^>]*>([\s\S]*?)<\/a:r>/gu)) {
      const rBody = rMatch[1] ?? '';
      const tMatch = /<a:t\b[^>]*>([\s\S]*?)<\/a:t>/u.exec(rBody);
      if (!tMatch) continue;
      runs.push(decodeXmlEntities(tMatch[1] ?? ''));
      const rPrMatch = /<a:rPr\b([^>]*?)(?:>([\s\S]*?)<\/a:rPr>|\/>)/u.exec(rBody);
      if (rPrMatch) {
        if (fontSizePt === undefined) {
          const szRaw = readAttr(rPrMatch[1] ?? '', 'sz');
          const sz = szRaw ? Number.parseInt(szRaw, 10) : Number.NaN;
          if (Number.isFinite(sz) && sz > 0) fontSizePt = Math.round(sz / 100);
        }
        if (readAttr(rPrMatch[1] ?? '', 'b') === '1') bold = true;
        if (!color && rPrMatch[2]) {
          const fillMatch = /<a:solidFill\b[^>]*>([\s\S]*?)<\/a:solidFill>/u.exec(rPrMatch[2]);
          if (fillMatch?.[1]) color = extractHexColor(fillMatch[1]);
        }
      }
    }
    const text = runs.join('').replace(/\s+/gu, ' ').trim();
    if (!text) continue;
    paragraphs.push({ text, align, ...(fontSizePt !== undefined ? { fontSizePt } : {}), ...(bold ? { bold: true } : {}), ...(color ? { color } : {}) });
  }
  return paragraphs;
}

export function extractParagraphsFromXmlFragment(xml: string): string[] {
  return extractStyledParagraphs(xml).map((p) => p.text);
}

export function extractTablesFromBlocks(tableBlocks: readonly string[]): string[][][] {
  const tables: string[][][] = [];
  for (const tblXml of tableBlocks) {
    const rows: string[][] = [];
    for (const trMatch of tblXml.matchAll(/<a:tr\b[^>]*>([\s\S]*?)<\/a:tr>/gu)) {
      const cells: string[] = [];
      for (const tcMatch of (trMatch[1] ?? '').matchAll(/<a:tc\b[^>]*>([\s\S]*?)<\/a:tc>/gu)) {
        cells.push(extractParagraphsFromXmlFragment(tcMatch[1] ?? '').join(' '));
      }
      if (cells.length > 0) rows.push(cells);
    }
    if (rows.length > 0) tables.push(rows);
  }
  return tables;
}

export function resolveOoxmlSlideTarget(rawTarget: string): string | null {
  if (/^[a-zA-Z]+:/u.test(rawTarget)) return null;
  const resolved = rawTarget.startsWith('/')
    ? posix.normalize(rawTarget.slice(1))
    : posix.normalize(posix.join('ppt/slides', rawTarget));
  return normalizeSafeArchiveEntryPath(resolved);
}

export function parseSlideRels(relsXml: string): {
  readonly byId: Map<string, { type: string; target: string }>;
  readonly imageTargets: string[];
  readonly notesTarget: string | null;
} {
  const byId = new Map<string, { type: string; target: string }>();
  const imageTargets: string[] = [];
  let notesTarget: string | null = null;
  for (const match of relsXml.matchAll(/<Relationship\b([^>]*?)\/?>/gu)) {
    const attrs = match[1] ?? '';
    const id = readAttr(attrs, 'Id'), type = readAttr(attrs, 'Type'), rawTarget = readAttr(attrs, 'Target');
    const safe = type && rawTarget ? resolveOoxmlSlideTarget(rawTarget) : null;
    if (!safe || !type) continue;
    if (id) byId.set(id, { type, target: safe });
    if (type.includes('/image')) imageTargets.push(safe);
    if (!notesTarget && type.includes('/notesSlide')) notesTarget = safe;
  }
  return { byId, imageTargets, notesTarget };
}

export function extractSlideBgImage(
  slideXml: string,
  relsById: Map<string, { type: string; target: string }>,
  existingEntries: Set<string>,
): { readonly entryPath: string; readonly name: string } | undefined {
  const bgMatch = /<p:bg\b[^>]*>([\s\S]*?)<\/p:bg>/u.exec(slideXml);
  if (!bgMatch?.[1]) return undefined;
  const blipAttrs = /<a:blip\b([^>]*?)\/?>/u.exec(bgMatch[1])?.[1] ?? '';
  const rId = readAttr(blipAttrs, 'r:embed');
  const rel = rId ? relsById.get(rId) : undefined;
  if (!rel || !existingEntries.has(rel.target)) return undefined;
  return { entryPath: rel.target, name: posix.basename(rel.target) };
}

function unwrapAlternateContent(xml: string): string {
  return xml.replace(/<mc:AlternateContent\b[^>]*>([\s\S]*?)<\/mc:AlternateContent>/gu, (_, inner: string) => {
    const choice = /<mc:Choice\b[^>]*>([\s\S]*?)<\/mc:Choice>/u.exec(inner)?.[1] ?? '';
    const fallback = /<mc:Fallback\b[^>]*>([\s\S]*?)<\/mc:Fallback>/u.exec(inner)?.[1] ?? '';
    return /<p:(?:sp|pic|graphicFrame|grpSp)\b/u.test(fallback) ? fallback : choice || fallback;
  });
}

function inferPlaceholderBox(block: string): { x: number; y: number; w: number; h: number } | null {
  const phAttrs = /<p:ph\b([^>]*?)\/?>/u.exec(block)?.[1];
  if (phAttrs === undefined) return null;
  const phType = readAttr(phAttrs, 'type') ?? 'body';
  if (phType === 'ctrTitle') return { x: 8, y: 30, w: 84, h: 22 };
  if (phType === 'title') return { x: 6, y: 5, w: 88, h: 14 };
  if (phType === 'subTitle') return { x: 10, y: 54, w: 80, h: 16 };
  if (phType === 'sldNum' || phType === 'ftr' || phType === 'dt') return { x: 70, y: 92, w: 24, h: 6 };
  return { x: 6, y: 22, w: 88, h: 68 };
}

export function extractSlideBgColor(slideXml: string): string | undefined {
  const bgMatch = /<p:bg\b[^>]*>([\s\S]*?)<\/p:bg>/u.exec(slideXml);
  if (!bgMatch?.[1]) return undefined;
  const fillMatch = /<a:solidFill\b[^>]*>([\s\S]*?)<\/a:solidFill>/u.exec(bgMatch[1]);
  return fillMatch?.[1] ? extractHexColor(fillMatch[1]) : undefined;
}

function collectElementsFromTree(
  treeXml: string,
  slideW: number,
  slideH: number,
  relsById: Map<string, { type: string; target: string }>,
  existingEntries: Set<string>,
  out: PptxSlideElement[],
  group?: GroupTransform,
): void {
  // Parse direct child shapes/pics/tables/groups in document order by scanning top-level tokens.
  const childTagRe = /<(p:(?:sp|pic|graphicFrame|grpSp))\b[^>]*>/gu;
  let cursor = 0;
  while (cursor < treeXml.length) {
    childTagRe.lastIndex = cursor;
    const m = childTagRe.exec(treeXml);
    if (!m?.[1]) break;
    const tag = m[1];
    const start = m.index;
    const closeToken = `</${tag}>`;
    const openRe = new RegExp(`<(\\/?)${tag}\\b[^>]*?(/?)>`, 'gu');
    openRe.lastIndex = start;
    let depth = 0;
    let end = -1;
    for (const tok of treeXml.matchAll(openRe)) {
      if ((tok.index ?? 0) < start) continue;
      if (tok[1] !== '/' && tok[2] !== '/') depth += 1;
      else if (tok[1] === '/') {
        depth -= 1;
        if (depth === 0) {
          end = (tok.index ?? 0) + closeToken.length;
          break;
        }
      }
    }
    if (end === -1) break;
    const block = treeXml.slice(start, end);
    cursor = end;

    if (tag === 'p:grpSp') {
      const grpPr = /<p:grpSpPr\b[^>]*>([\s\S]*?)<\/p:grpSpPr>/u.exec(block)?.[1] ?? '';
      const innerStart = block.indexOf('>') + 1;
      const inner = block.slice(innerStart, block.length - closeToken.length);
      collectElementsFromTree(inner, slideW, slideH, relsById, existingEntries, out, parseGroupTransform(grpPr) ?? group);
      continue;
    }

    if (tag === 'p:sp') {
      const spPr = /<p:spPr\b[^>]*>([\s\S]*?)<\/p:spPr>/u.exec(block)?.[1] ?? '';
      const box = parseXfrmBox(spPr, slideW, slideH, group) ?? inferPlaceholderBox(block);
      if (!box) continue;
      const fillBlock = /<a:solidFill\b[^>]*>([\s\S]*?)<\/a:solidFill>/u.exec(spPr)?.[1];
      const fillColor = fillBlock ? extractHexColor(fillBlock) : undefined;
      const lnBlock = /<a:ln\b[^>]*>([\s\S]*?)<\/a:ln>/u.exec(spPr)?.[1];
      const borderColor = lnBlock ? extractHexColor(lnBlock) : undefined;
      const blipAttrs = /<a:blip\b([^>]*?)\/?>/u.exec(spPr)?.[1] ?? '';
      const blipRel = readAttr(blipAttrs, 'r:embed');
      const blipTarget = blipRel ? relsById.get(blipRel)?.target : undefined;
      const imageEntryPath = blipTarget && existingEntries.has(blipTarget) ? blipTarget : undefined;
      const paragraphs = extractStyledParagraphs(block);
      if (paragraphs.length === 0 && !fillColor && !borderColor && !imageEntryPath) continue;
      out.push({ kind: 'shape', ...box, ...(fillColor ? { fillColor } : {}), ...(borderColor ? { borderColor } : {}), ...(imageEntryPath ? { imageEntryPath } : {}), paragraphs });
    } else if (tag === 'p:pic') {
      const spPr = /<p:spPr\b[^>]*>([\s\S]*?)<\/p:spPr>/u.exec(block)?.[1] ?? '';
      const box = parseXfrmBox(spPr, slideW, slideH, group);
      const blipAttrs = /<a:blip\b([^>]*?)\/?>/u.exec(block)?.[1] ?? '';
      const rId = readAttr(blipAttrs, 'r:embed');
      const rel = rId ? relsById.get(rId) : undefined;
      if (!box || !rel || !existingEntries.has(rel.target)) continue;
      out.push({ kind: 'image', ...box, entryPath: rel.target, name: posix.basename(rel.target) });
    } else if (tag === 'p:graphicFrame') {
      const box = parseXfrmBox(block, slideW, slideH, group);
      const { blocks: tblBlocks } = extractTopLevelElements(block, 'a:tbl');
      const tables = extractTablesFromBlocks(tblBlocks);
      const firstTable = tables[0];
      if (!box || !firstTable) continue;
      out.push({ kind: 'table', ...box, rows: firstTable });
    }
  }
}

export function extractPositionedSlideElements(
  slideXml: string,
  slideW: number,
  slideH: number,
  relsById: Map<string, { type: string; target: string }>,
  existingEntries: Set<string>,
): PptxSlideElement[] {
  const spTreeMatch = /<p:spTree\b[^>]*>([\s\S]*?)<\/p:spTree>/u.exec(slideXml);
  if (!spTreeMatch?.[1]) return [];
  const elements: PptxSlideElement[] = [];
  collectElementsFromTree(unwrapAlternateContent(spTreeMatch[1]), slideW, slideH, relsById, existingEntries, elements);
  return elements;
}
