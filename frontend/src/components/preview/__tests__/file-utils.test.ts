/**
 * @file 验证宿主 FilePreview 的 URL 媒体类型分流、MIME 映射与 FileVista 原生插件 / 宿主增强适配器解析。
 * @implementation 覆盖图片、SVG、视频、音频（含 .ogg）、PDF、DOCX、PPTX、ZIP、RTF、EPUB、TAR 归档与电子表格，并验证 FileVista 原生插件与宿主适配器的优先级分流。
 * @updated 2026-12-23T00:39:00-08:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { previewRegistry, resolveHostLargeFilePolicy, toFileInfo } from '../file-utils';

test('toFileInfo resolves image, svg, video, audio, and pdf URLs accurately', () => {
  const cases: ReadonlyArray<{
    readonly name: string;
    readonly expectedFileType: string;
    readonly expectedMime: string;
  }> = [
    { name: 'logo.png', expectedFileType: 'image', expectedMime: 'image/png' },
    { name: 'photo.webp', expectedFileType: 'image', expectedMime: 'image/webp' },
    { name: 'hero.avif', expectedFileType: 'image', expectedMime: 'image/avif' },
    { name: 'favicon.ico', expectedFileType: 'image', expectedMime: 'image/x-icon' },
    { name: 'vector.svg', expectedFileType: 'svg', expectedMime: 'image/svg+xml' },
    { name: 'demo.mp4', expectedFileType: 'video', expectedMime: 'video/mp4' },
    { name: 'clip.webm', expectedFileType: 'video', expectedMime: 'video/webm' },
    { name: 'capture.mov', expectedFileType: 'video', expectedMime: 'video/quicktime' },
    { name: 'track.mp3', expectedFileType: 'audio', expectedMime: 'audio/mpeg' },
    { name: 'voice.ogg', expectedFileType: 'audio', expectedMime: 'audio/ogg' },
    { name: 'lossless.flac', expectedFileType: 'audio', expectedMime: 'audio/flac' },
    { name: 'memo.m4a', expectedFileType: 'audio', expectedMime: 'audio/mp4' },
    { name: 'manual.pdf', expectedFileType: 'pdf', expectedMime: 'application/pdf' },
  ];

  for (const item of cases) {
    const info = toFileInfo({
      name: item.name,
      url: `/api/projects/p1/files/raw?path=${encodeURIComponent(item.name)}`,
      size: 1024,
    });
    assert.equal(info.fileType, item.expectedFileType, `fileType mismatch for ${item.name}`);
    assert.equal(info.type, item.expectedMime, `mime mismatch for ${item.name}`);
    assert.equal(info.source.kind, 'url');
  }
});

test('toFileInfo honors explicit fileType override for SVG image-canvas mode and keeps PDF fallback for extensionless URLs', () => {
  const svgAsImage = toFileInfo({
    name: 'diagram.svg',
    url: '/api/projects/p1/files/raw?path=diagram.svg',
    size: 512,
    mimeType: 'image/svg+xml',
    fileType: 'image',
  });
  assert.equal(svgAsImage.fileType, 'image');
  assert.equal(svgAsImage.type, 'image/svg+xml');

  const legacyUrl = toFileInfo({
    name: 'download',
    url: '/api/artifacts/123/download',
    size: 2048,
  });
  assert.equal(legacyUrl.fileType, 'pdf');
  assert.equal(legacyUrl.type, 'application/pdf');
});

test('previewRegistry prioritizes Atelier pro adapters for image, svg, pdf, and streaming media', () => {
  const registry = previewRegistry();
  const expectations: ReadonlyArray<{
    readonly file: ReturnType<typeof toFileInfo>;
    readonly expectedPluginId: string;
  }> = [
    {
      file: toFileInfo({ name: 'a.png', url: '/raw/a.png', size: 10 }),
      expectedPluginId: 'atelier.pro-image',
    },
    {
      file: toFileInfo({ name: 'b.svg', url: '/raw/b.svg', size: 10 }),
      expectedPluginId: 'atelier.pro-image',
    },
    {
      file: toFileInfo({ name: 'c.mp4', url: '/raw/c.mp4', size: 10 }),
      expectedPluginId: 'atelier.streaming-media',
    },
    {
      file: toFileInfo({ name: 'd.mp3', url: '/raw/d.mp3', size: 10 }),
      expectedPluginId: 'atelier.streaming-media',
    },
    {
      file: toFileInfo({ name: 'e.pdf', url: '/raw/e.pdf', size: 10 }),
      expectedPluginId: 'atelier.pro-pdf',
    },
  ];

  for (const { file, expectedPluginId } of expectations) {
    const plugin = registry.resolve(file);
    assert.ok(plugin, `expected a registered preview plugin for ${file.name} (${file.fileType})`);
    assert.equal(plugin.id, expectedPluginId, `expected ${expectedPluginId} for ${file.name}`);
  }
});

test('toFileInfo and previewRegistry route docx, xlsx, xls, xlsm, ods, csv, and tsv cleanly', () => {
  const registry = previewRegistry();
  const docx = toFileInfo({
    name: 'proposal.docx',
    size: 12000,
    url: '/api/raw?path=proposal.docx',
  });
  assert.equal(docx.fileType, 'docx');
  assert.equal(registry.resolve(docx)?.id, 'builtin.docx');

  const xlsx = toFileInfo({ name: 'budget.xlsx', size: 24000, url: '/api/raw?path=budget.xlsx' });
  assert.equal(xlsx.fileType, 'xlsx');
  assert.equal(registry.resolve(xlsx)?.id, 'atelier.spreadsheet');

  const xls = toFileInfo({ name: 'legacy.xls', size: 8000, url: '/api/raw?path=legacy.xls' });
  assert.equal(xls.fileType, 'xls');
  assert.equal(registry.resolve(xls)?.id, 'atelier.spreadsheet');

  const xlsm = toFileInfo({ name: 'macros.xlsm', size: 8000, url: '/api/raw?path=macros.xlsm' });
  assert.equal(xlsm.fileType, 'xlsx');

  const ods = toFileInfo({ name: 'calc.ods', size: 8000, url: '/api/raw?path=calc.ods' });
  assert.equal(ods.fileType, 'xlsx');

  const tsv = toFileInfo({ name: 'metrics.tsv', size: 1024, url: '/api/raw?path=metrics.tsv' });
  assert.equal(tsv.fileType, 'xlsx');
  assert.equal(tsv.type, 'text/tab-separated-values');
  assert.equal(registry.resolve(tsv)?.id, 'atelier.spreadsheet');

  const dirtyQuotedCsv = toFileInfo({
    name: 'quoted.csv',
    text: 'name,note\nAlice,"hello, world"',
    fileType: 'csv',
  });
  assert.equal(dirtyQuotedCsv.fileType, 'csv');

  const dirtyTsv = toFileInfo({
    name: 'metrics.tsv',
    bytes: new TextEncoder().encode('a\tb\n1\t2').buffer,
    mimeType: 'text/tab-separated-values',
    fileType: 'xlsx',
  });
  assert.equal(dirtyTsv.fileType, 'xlsx');
  assert.equal(registry.resolve(dirtyTsv)?.id, 'atelier.spreadsheet');
});

test('toFileInfo and previewRegistry route pptx, zip, rtf, epub to FileVista native plugins and tar archives to pro-archive', () => {
  const registry = previewRegistry();

  const zip = toFileInfo({
    name: 'docs.md.zip',
    size: 4096,
    url: '/api/projects/p1/files/raw?path=docs.md.zip',
  });
  assert.equal(zip.fileType, 'zip');
  assert.equal(registry.resolve(zip)?.id, 'builtin.zip');

  for (const name of ['gitlabRepo.tar.gz', 'backup.tgz', 'release.tar']) {
    const info = toFileInfo({
      name,
      size: 4096,
      url: `/api/projects/p1/files/raw?path=${encodeURIComponent(name)}`,
    });
    assert.equal(info.fileType, 'zip', `expected zip fileType for ${name}`);
    assert.equal(
      registry.resolve(info)?.id,
      'atelier.pro-archive',
      `expected pro-archive for ${name}`,
    );
  }

  const pptx = toFileInfo({
    name: '平台产品介绍.pptx',
    size: 106_141_950,
    url: '/api/projects/p1/files/raw?path=%E5%B9%B3%E5%8F%B0%E4%BA%A7%E5%93%81%E4%BB%8B%E7%BB%8D.pptx',
  });
  assert.equal(pptx.fileType, 'pptx');
  assert.equal(registry.resolve(pptx)?.id, 'builtin.pptx');

  const rtf = toFileInfo({
    name: 'notes.rtf',
    size: 2048,
    url: '/api/projects/p1/files/raw?path=notes.rtf',
  });
  assert.equal(rtf.fileType, 'rtf');
  assert.equal(registry.resolve(rtf)?.id, 'builtin.rtf');

  const epub = toFileInfo({
    name: 'handbook.epub',
    size: 8192,
    url: '/api/projects/p1/files/raw?path=handbook.epub',
  });
  assert.equal(epub.fileType, 'epub');
  assert.equal(registry.resolve(epub)?.id, 'builtin.epub');
});

test('resolveHostLargeFilePolicy disables client gate for large presentations/archives/streaming and raises others to 500 MiB', () => {
  assert.equal(resolveHostLargeFilePolicy('pptx'), 'off');
  assert.equal(resolveHostLargeFilePolicy('zip'), 'off');
  assert.equal(resolveHostLargeFilePolicy('video'), 'off');
  assert.equal(resolveHostLargeFilePolicy('audio'), 'off');

  const pdfPolicy = resolveHostLargeFilePolicy('pdf');
  assert.ok(pdfPolicy && typeof pdfPolicy === 'object');
  assert.equal(pdfPolicy.maxBytes, 500 * 1024 * 1024);
});
