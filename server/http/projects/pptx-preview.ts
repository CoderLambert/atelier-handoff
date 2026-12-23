/**
 * @file 服务端只读 PPTX 演示文稿结构与定位画布解析器。
 * @implementation 基于 yauzl.fromFd 仅按需读取 presentation.xml 与幻灯片/备注/关系 XML（单条目上限 2 MiB、累计上限 24 MiB、最多 200 页），输出 16:9 坐标画布元素与大纲文本。
 * @updated 2026-12-23T00:18:00-08:00
 */
import { posix } from 'node:path';
import type { Entry as ZipEntry } from 'yauzl';
import { AppError } from '#shared/errors.js';
import {
  decodeZipEntryName,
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
import {
  extractParagraphsFromXmlFragment,
  extractPositionedSlideElements,
  extractSlideBgColor,
  extractSlideBgImage,
  extractTablesFromBlocks,
  extractTopLevelElements,
  parsePresentationSlideSize,
  parseSlideRels,
} from './pptx-xml.js';
import { findLibreOfficeBinary } from './pptx-pdf-convert.js';

export const MAX_PPTX_TOTAL_XML_BYTES = 24 * 1024 * 1024;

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
          const rawName = decodeZipEntryName(entry);
          if (isZipSymlink(entry) || rawName.endsWith('/') || rawName.endsWith('\\')) {
            zipFile.readEntry();
            return;
          }
          const normalized = normalizeSafeArchiveEntryPath(rawName);
          if (!normalized) {
            zipFile.readEntry();
            return;
          }
          existingEntries.add(normalized);

          const isPresentationXml = normalized === 'ppt/presentation.xml';
          const slideMatch = /^ppt\/slides\/slide(\d+)\.xml$/u.exec(normalized);
          const relsMatch = /^ppt\/slides\/_rels\/slide(\d+)\.xml\.rels$/u.exec(normalized);
          const notesMatch = /^ppt\/notesSlides\/notesSlide(\d+)\.xml$/u.exec(normalized);

          if (slideMatch) {
            slidePaths.push({ num: Number.parseInt(slideMatch[1] ?? '0', 10), path: normalized });
          }

          const withinSlideBudget = isPresentationXml || xmlTexts.size < MAX_PPTX_SLIDES * 3 + 1;
          const withinByteBudget =
            entry.uncompressedSize <= MAX_PPTX_XML_ENTRY_BYTES &&
            totalXmlBytes + entry.uncompressedSize <= MAX_PPTX_TOTAL_XML_BYTES;

          if (
            (isPresentationXml || slideMatch || relsMatch || notesMatch) &&
            withinSlideBudget &&
            withinByteBudget
          ) {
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

    const slideSize = parsePresentationSlideSize(xmlTexts.get('ppt/presentation.xml') ?? '');
    slidePaths.sort((a, b) => a.num - b.num);
    const truncated = slidePaths.length > MAX_PPTX_SLIDES;
    const boundedSlides = slidePaths.slice(0, MAX_PPTX_SLIDES);

    const slides: PptxSlideItem[] = boundedSlides.map((slideMeta, idx) => {
      const slideXml = xmlTexts.get(slideMeta.path) ?? '';
      const relsPath = `ppt/slides/_rels/slide${slideMeta.num}.xml.rels`;
      const relsXml = xmlTexts.get(relsPath) ?? '';
      const rels = parseSlideRels(relsXml);

      const { blocks: tableBlocks, stripped: xmlWithoutTables } = extractTopLevelElements(
        slideXml,
        'a:tbl',
      );
      const tables = extractTablesFromBlocks(tableBlocks);
      const allParagraphs = extractParagraphsFromXmlFragment(xmlWithoutTables);

      const title = allParagraphs[0] ?? '';
      const paragraphs = title ? allParagraphs.slice(1) : allParagraphs;

      const notesXml = rels.notesTarget ? (xmlTexts.get(rels.notesTarget) ?? '') : '';
      const notes = notesXml ? extractParagraphsFromXmlFragment(notesXml).join('\n') : '';

      const seenImages = new Set<string>();
      const images: PptxSlideImage[] = [];
      for (const target of rels.imageTargets) {
        if (!existingEntries.has(target) || seenImages.has(target)) continue;
        seenImages.add(target);
        images.push({ entryPath: target, name: posix.basename(target) });
      }

      const bgColor = extractSlideBgColor(slideXml);
      const bgImage = extractSlideBgImage(slideXml, rels.byId, existingEntries);
      const elements = extractPositionedSlideElements(
        slideXml,
        slideSize.width,
        slideSize.height,
        rels.byId,
        existingEntries,
      );

      return {
        index: idx + 1,
        title,
        paragraphs,
        tables,
        notes,
        images,
        ...(bgColor ? { bgColor } : {}),
        ...(bgImage ? { bgImage } : {}),
        ...(elements.length > 0 ? { elements } : {}),
      };
    });

    return {
      totalSize: stat.size,
      slideCount: slidePaths.length,
      truncated,
      slideWidth: slideSize.width,
      slideHeight: slideSize.height,
      pdfAvailable: Boolean(await findLibreOfficeBinary()),
      slides,
    };
  } finally {
    await handle.close().catch(() => {});
  }
}
