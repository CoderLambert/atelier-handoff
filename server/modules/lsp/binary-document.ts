/**
 * @file Validates binary custom-editor documents before an in-place save.
 * @implementation Checks canonical encoding, actual file format and bounded ZIP metadata.
 * @updated 2027-01-01T16:56:40+08:00
 */
import { extname } from 'node:path';
import { imageSize } from 'image-size';
import yauzl from 'yauzl';
import { AppError } from '#shared/errors.js';
import { readStreamLimited } from '#server/infra/archives/archive-common.js';

const MAX_BYTES = 16 * 1024 * 1024;
const invalid = () => new AppError('INVALID_INPUT', '文件内容与目标格式不匹配或已损坏。', 400);

async function validateWorkbook(bytes: Buffer, ext: string): Promise<void> {
  const zip = await yauzl.fromBufferPromise(bytes, { strictFileNames: true });
  try {
    if (zip.entryCount > 8192) throw invalid();
    let hasWorkbook = false;
    let correctType = false;
    const ods = ext === '.ods';
    for await (const entry of zip.eachEntry()) {
      if (entry.fileName === (ods ? 'content.xml' : 'xl/workbook.xml'))
        hasWorkbook = entry.uncompressedSize > 0;
      if (entry.fileName !== (ods ? 'mimetype' : '[Content_Types].xml')) continue;
      if (entry.uncompressedSize > 1024 * 1024) throw invalid();
      const content = (
        await readStreamLimited(await zip.openReadStreamPromise(entry), 1024 * 1024)
      ).toString('utf8');
      correctType = ods
        ? content === 'application/vnd.oasis.opendocument.spreadsheet'
        : content.includes(
            ext === '.xlsm'
              ? 'application/vnd.ms-excel.sheet.macroEnabled.main+xml'
              : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml',
          );
    }
    if (!correctType || !hasWorkbook) throw invalid();
  } finally {
    zip.close();
  }
}

export async function decodeBinaryDocument(
  path: string,
  content: string,
  expectedMtimeMs?: number,
): Promise<Buffer> {
  if (
    expectedMtimeMs === undefined ||
    !Number.isFinite(expectedMtimeMs) ||
    path.split(/[\\/]/u).some((part) => !part || part === '.' || part === '..')
  )
    throw invalid();
  if (content.length > 4 * Math.ceil(MAX_BYTES / 3))
    throw new AppError('FILE_TOO_LARGE', '文件超过 16 MiB 保存上限。', 413);
  const bytes = Buffer.from(content, 'base64');
  if (bytes.length > MAX_BYTES)
    throw new AppError('FILE_TOO_LARGE', '文件超过 16 MiB 保存上限。', 413);
  if (!bytes.length || bytes.toString('base64') !== content) throw invalid();
  const ext = extname(path).toLowerCase();
  try {
    if (['.png', '.jpg', '.jpeg'].includes(ext)) {
      const png = ext === '.png';
      const { type, width, height } = imageSize(bytes);
      const footer = png ? '0000000049454e44ae426082' : 'ffd9';
      if (
        !width ||
        !height ||
        type !== (png ? 'png' : 'jpg') ||
        !bytes.subarray(-footer.length / 2).equals(Buffer.from(footer, 'hex'))
      )
        throw invalid();
    } else if (['.xlsx', '.xlsm', '.ods'].includes(ext)) {
      await validateWorkbook(bytes, ext);
    } else throw invalid();
  } catch {
    throw invalid();
  }
  return bytes;
}
