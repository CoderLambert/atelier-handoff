/**
 * @file 服务端只读 PPTX 演示文稿结构解析器。
 * @implementation 基于 yauzl.fromFd 按需读取轻量级幻灯片/备注/关系 XML（单条目上限 2 MiB、累计上限 24 MiB、最多 200 页），避免大体积 PPTX 导致 OOM。
 * @updated 2026-12-22T23:55:00-08:00
 */
import { posix } from 'node:path';
import type { Entry as ZipEntry } from 'yauzl';
import { AppError } from '#shared/errors.js';
import {
  isZipSymlink,
  MAX_PPTX_SLIDES,
  MAX_PPTX_XML_ENTRY_BYTES,
  normalizeSafeArchiveEntryPath,
  openVerifiedArchiveFile,
  openYauzlFromFd,
  openZipEntryReadStream,
  readStreamLimited,
  type PptxDeckResult,
  type PptxSlideImage,
  type PptxSlideItem,
} from './archive-common.js';

export const MAX_PPTX_TOTAL_XML_BYTES = 24 * 1024 * 1024;

function decodeXmlEntities(input: string): string {
  return input
    .replace(/&amp;/gu, '&')
    .replace(/&lt;/gu, '<')
    .replace(/&gt;/gu, '>')
    .replace(/&quot;/gu, '"')
    .replace(/&apos;/gu, "'")
    .replace(/&#x([0-9a-fA-F]+);/gu, (_, hex: string) => {
      const code = Number.parseInt(hex, 16);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff
        ? String.fromCodePoint(code)
        : '';
    })
    .replace(/&#(\d+);/gu, (_, dec: string) => {
      const code = Number.parseInt(dec, 10);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff
        ? String.fromCodePoint(code)
        : '';
    });
}

/**
 * Balanced top-level XML element extractor so nested `<a:tbl>` blocks never mis-parse
 * or truncate outer tables.
 */
function extractTopLevelElements(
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
      if (depth === 0) {
        strippedParts.push(xml.slice(lastStrippedPos, idx));
        blockStart = idx;
      }
      depth += 1;
    } else if (isClosing && depth > 0) {
      depth -= 1;
      if (depth === 0 && blockStart !== -1) {
        blocks.push(xml.slice(blockStart, tokenEnd));
        lastStrippedPos = tokenEnd;
        blockStart = -1;
      }
    }
  }
  strippedParts.push(xml.slice(lastStrippedPos));
  return { blocks, stripped: strippedParts.join('') };
}

function extractParagraphsFromXmlFragment(xml: string): string[] {
  const paragraphs: string[] = [];
  const pRegex = /<a:p\b[^>]*>([\s\S]*?)<\/a:p>/gu;
  for (const pMatch of xml.matchAll(pRegex)) {
    const body = pMatch[1] ?? '';
    const runs: string[] = [];
    for (const tMatch of body.matchAll(/<a:t\b[^>]*>([\s\S]*?)<\/a:t>/gu)) {
      runs.push(decodeXmlEntities(tMatch[1] ?? ''));
    }
    const text = runs.join('').replace(/\s+/gu, ' ').trim();
    if (text) paragraphs.push(text);
  }
  return paragraphs;
}

function extractTablesFromBlocks(tableBlocks: readonly string[]): string[][][] {
  const tables: string[][][] = [];
  for (const tblXml of tableBlocks) {
    const rows: string[][] = [];
    for (const trMatch of tblXml.matchAll(/<a:tr\b[^>]*>([\s\S]*?)<\/a:tr>/gu)) {
      const trXml = trMatch[1] ?? '';
      const cells: string[] = [];
      for (const tcMatch of trXml.matchAll(/<a:tc\b[^>]*>([\s\S]*?)<\/a:tc>/gu)) {
        const tcXml = tcMatch[1] ?? '';
        const text = extractParagraphsFromXmlFragment(tcXml).join(' ');
        cells.push(text);
      }
      if (cells.length > 0) rows.push(cells);
    }
    if (rows.length > 0) tables.push(rows);
  }
  return tables;
}

function resolveOoxmlSlideTarget(rawTarget: string): string | null {
  if (/^[a-zA-Z]+:/u.test(rawTarget)) return null;
  const resolved = rawTarget.startsWith('/')
    ? posix.normalize(rawTarget.slice(1))
    : posix.normalize(posix.join('ppt/slides', rawTarget));
  return normalizeSafeArchiveEntryPath(resolved);
}

function parseRelationshipAttrs(relsXml: string): Array<{ type: string; target: string }> {
  const results: Array<{ type: string; target: string }> = [];
  // Matches both `<Relationship .../>` and `<Relationship ...></Relationship>` with single or double quotes.
  const relRegex = /<Relationship\b([^>]*?)\/?>/gu;
  for (const match of relRegex.exec ? relsXml.matchAll(relRegex) : []) {
    const attrs = match[1] ?? '';
    const typeMatch = /\bType=(?:"([^"]+)"|'([^']+)')/u.exec(attrs);
    const targetMatch = /\bTarget=(?:"([^"]+)"|'([^']+)')/u.exec(attrs);
    const type = typeMatch?.[1] ?? typeMatch?.[2] ?? '';
    const target = targetMatch?.[1] ?? targetMatch?.[2] ?? '';
    if (type && target) results.push({ type, target });
  }
  return results;
}

function extractRelsImageTargets(relsXml: string): string[] {
  const targets: string[] = [];
  for (const rel of parseRelationshipAttrs(relsXml)) {
    if (!rel.type.includes('/image')) continue;
    const safe = resolveOoxmlSlideTarget(rel.target);
    if (safe) targets.push(safe);
  }
  return targets;
}

function extractNotesRelTarget(relsXml: string): string | null {
  for (const rel of parseRelationshipAttrs(relsXml)) {
    if (!rel.type.includes('/notesSlide')) continue;
    return resolveOoxmlSlideTarget(rel.target);
  }
  return null;
}

export async function inspectProjectPptxDeck({
  directory,
  relativePath,
}: {
  readonly directory: string;
  readonly relativePath: string;
}): Promise<PptxDeckResult> {
  const { handle, stat, normalizedRelative } = await openVerifiedArchiveFile(
    directory,
    relativePath,
  );
  if (!normalizedRelative.toLowerCase().endsWith('.pptx')) {
    await handle.close().catch(() => {});
    throw new AppError('INVALID_INPUT', '仅支持 .pptx 演示文稿预览。', 400);
  }

  try {
    const zipFile = await openYauzlFromFd(handle.fd);
    const xmlTexts = new Map<string, string>();
    const existingEntries = new Set<string>();
    const slidePaths: Array<{ num: number; path: string }> = [];
    let totalXmlBytes = 0;

    try {
      await new Promise<void>((resolve, reject) => {
        let settled = false;
        const done = (err?: Error) => {
          if (settled) return;
          settled = true;
          if (err) reject(err);
          else resolve();
        };

        zipFile.on('entry', (entry: ZipEntry) => {
          if (isZipSymlink(entry) || entry.fileName.endsWith('/')) {
            zipFile.readEntry();
            return;
          }
          const normalized = normalizeSafeArchiveEntryPath(entry.fileName);
          if (!normalized) {
            zipFile.readEntry();
            return;
          }
          existingEntries.add(normalized);

          const slideMatch = /^ppt\/slides\/slide(\d+)\.xml$/u.exec(normalized);
          const relsMatch = /^ppt\/slides\/_rels\/slide(\d+)\.xml\.rels$/u.exec(normalized);
          const notesMatch = /^ppt\/notesSlides\/notesSlide(\d+)\.xml$/u.exec(normalized);

          const entryNum = Number.parseInt(
            slideMatch?.[1] ?? relsMatch?.[1] ?? notesMatch?.[1] ?? '0',
            10,
          );
          if (slideMatch) {
            slidePaths.push({ num: entryNum, path: normalized });
          }

          const withinSlideBudget = entryNum > 0 && entryNum <= MAX_PPTX_SLIDES;
          const withinByteBudget =
            entry.uncompressedSize <= MAX_PPTX_XML_ENTRY_BYTES &&
            totalXmlBytes + entry.uncompressedSize <= MAX_PPTX_TOTAL_XML_BYTES;

          if ((slideMatch || relsMatch || notesMatch) && withinSlideBudget && withinByteBudget) {
            void openZipEntryReadStream(zipFile, entry)
              .then((stream) => readStreamLimited(stream, MAX_PPTX_XML_ENTRY_BYTES))
              .then((buf) => {
                if (totalXmlBytes + buf.byteLength <= MAX_PPTX_TOTAL_XML_BYTES) {
                  totalXmlBytes += buf.byteLength;
                  xmlTexts.set(normalized, buf.toString('utf8'));
                }
                zipFile.readEntry();
              })
              .catch((err) => done(err instanceof Error ? err : new Error(String(err))));
            return;
          }

          zipFile.readEntry();
        });
        zipFile.once('end', () => done());
        zipFile.once('error', (err) => done(err instanceof Error ? err : new Error(String(err))));
        zipFile.readEntry();
      });
    } finally {
      zipFile.close();
    }

    slidePaths.sort((a, b) => a.num - b.num);
    const truncated = slidePaths.length > MAX_PPTX_SLIDES;
    const boundedSlides = slidePaths.slice(0, MAX_PPTX_SLIDES);

    const slides: PptxSlideItem[] = boundedSlides.map((slideMeta, idx) => {
      const slideXml = xmlTexts.get(slideMeta.path) ?? '';
      const relsPath = `ppt/slides/_rels/slide${slideMeta.num}.xml.rels`;
      const relsXml = xmlTexts.get(relsPath) ?? '';

      const { blocks: tableBlocks, stripped: xmlWithoutTables } = extractTopLevelElements(
        slideXml,
        'a:tbl',
      );
      const tables = extractTablesFromBlocks(tableBlocks);
      const allParagraphs = extractParagraphsFromXmlFragment(xmlWithoutTables);

      const title = allParagraphs[0] ?? '';
      const paragraphs = title ? allParagraphs.slice(1) : allParagraphs;

      const notesTarget = relsXml ? extractNotesRelTarget(relsXml) : null;
      const notesXml = notesTarget ? (xmlTexts.get(notesTarget) ?? '') : '';
      const notes = notesXml ? extractParagraphsFromXmlFragment(notesXml).join('\n') : '';

      const imageTargets = relsXml ? extractRelsImageTargets(relsXml) : [];
      const seenImages = new Set<string>();
      const images: PptxSlideImage[] = [];
      for (const target of imageTargets) {
        if (!existingEntries.has(target) || seenImages.has(target)) continue;
        seenImages.add(target);
        images.push({ entryPath: target, name: posix.basename(target) });
      }

      return {
        index: idx + 1,
        title,
        paragraphs,
        tables,
        notes,
        images,
      };
    });

    return {
      totalSize: stat.size,
      slideCount: slidePaths.length,
      truncated,
      slides,
    };
  } finally {
    await handle.close().catch(() => {});
  }
}
