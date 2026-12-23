/**
 * @file 服务端 PPTX 高保真 PDF 转换与磁盘缓存（可选依赖本机 LibreOffice soffice）。
 * @implementation 检测本机 soffice 可执行文件；若存在则以隔离配置目录执行无头 PDF 转换并按文件指纹缓存，供前端 ProPdfPreview 实现像素级幻灯片渲染。
 * @updated 2026-12-23T00:25:00-08:00
 */
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream, existsSync } from 'node:fs';
import { mkdir, mkdtemp, readdir, rename, rm, stat } from 'node:fs/promises';
import type { ServerResponse } from 'node:http';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { promisify } from 'node:util';
import { AppError } from '#shared/errors.js';
import { openVerifiedArchiveFile } from './archive-common.js';
import { buildInlineContentDisposition } from './raw-file.js';

const execFileAsync = promisify(execFile);
const CACHE_ROOT = join(tmpdir(), 'atelier-pptx-pdf-cache');
const CONVERT_TIMEOUT_MS = 90_000;

const CANDIDATE_BINARIES = [
  '/Applications/LibreOffice.app/Contents/MacOS/soffice',
  '/opt/homebrew/bin/soffice',
  '/usr/local/bin/soffice',
  '/usr/bin/soffice',
  '/usr/bin/libreoffice',
];

let cachedBinaryPromise: Promise<string | null> | null = null;
const inFlightConversions = new Map<string, Promise<string>>();

export async function findLibreOfficeBinary(): Promise<string | null> {
  if (cachedBinaryPromise) return cachedBinaryPromise;
  cachedBinaryPromise = (async () => {
    for (const candidate of CANDIDATE_BINARIES) {
      if (existsSync(candidate)) return candidate;
    }
    for (const cmd of ['soffice', 'libreoffice']) {
      try {
        const { stdout } = await execFileAsync('which', [cmd], { timeout: 3000 });
        const resolved = stdout.trim();
        if (resolved && existsSync(resolved)) return resolved;
      } catch {
        // Not on PATH; continue checking.
      }
    }
    return null;
  })();
  return cachedBinaryPromise;
}

async function runSofficeConversion(sofficeBin: string, inputPath: string, destPdf: string) {
  await mkdir(CACHE_ROOT, { recursive: true });
  const workDir = await mkdtemp(join(CACHE_ROOT, 'job-'));
  const profileDir = join(workDir, 'profile');
  try {
    await execFileAsync(
      sofficeBin,
      [
        '--headless',
        '--nologo',
        '--nofirststartwizard',
        `-env:UserInstallation=file://${profileDir}`,
        '--convert-to',
        'pdf',
        '--outdir',
        workDir,
        inputPath,
      ],
      { timeout: CONVERT_TIMEOUT_MS },
    );
    const files = await readdir(workDir);
    const produced = files.find((name) => name.toLowerCase().endsWith('.pdf'));
    if (!produced) {
      throw new AppError('INTERNAL_ERROR', 'LibreOffice 未生成 PDF 预览文件。', 500);
    }
    await rename(join(workDir, produced), destPdf);
    return destPdf;
  } finally {
    await rm(workDir, { recursive: true, force: true }).catch(() => {});
  }
}

export async function streamProjectPptxPdf({
  res,
  directory,
  relativePath,
  method,
}: {
  readonly res: ServerResponse;
  readonly directory: string;
  readonly relativePath: string;
  readonly method: 'GET' | 'HEAD';
}): Promise<true> {
  const sofficeBin = await findLibreOfficeBinary();
  if (!sofficeBin) {
    throw new AppError('NOT_FOUND', '当前环境未安装 LibreOffice，无法生成高保真 PDF 预览。', 404);
  }

  const { handle, stat: fileStat, normalizedRelative, openPath } = await openVerifiedArchiveFile(
    directory,
    relativePath,
  );
  await handle.close().catch(() => {});

  if (!normalizedRelative.toLowerCase().endsWith('.pptx')) {
    throw new AppError('INVALID_INPUT', '仅支持 .pptx 演示文稿转换预览。', 400);
  }

  const cacheKey = createHash('sha256')
    .update(`${openPath}:${fileStat.mtimeMs}:${fileStat.size}`)
    .digest('hex')
    .slice(0, 32);
  const cachedPdfPath = join(CACHE_ROOT, `${cacheKey}.pdf`);

  if (!existsSync(cachedPdfPath)) {
    let pending = inFlightConversions.get(cacheKey);
    if (!pending) {
      pending = runSofficeConversion(sofficeBin, openPath, cachedPdfPath).finally(() => {
        inFlightConversions.delete(cacheKey);
      });
      inFlightConversions.set(cacheKey, pending);
    }
    await pending;
  }

  const pdfStat = await stat(cachedPdfPath);
  const pdfName = `${basename(normalizedRelative, '.pptx')}.pdf`;
  res.writeHead(200, {
    'Content-Type': 'application/pdf',
    'Content-Length': pdfStat.size,
    'Content-Disposition': buildInlineContentDisposition(pdfName),
    'Content-Security-Policy': "sandbox; default-src 'none'",
    'X-Content-Type-Options': 'nosniff',
    'Cache-Control': 'private, max-age=300',
  });
  if (method === 'HEAD') {
    res.end();
    return true;
  }
  await new Promise<void>((resolve, reject) => {
    const stream = createReadStream(cachedPdfPath);
    stream.once('error', reject);
    res.once('finish', resolve);
    stream.pipe(res);
  });
  return true;
}
