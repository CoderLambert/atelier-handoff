/**
 * @file 验证 Code Explorer IDE 编辑器文件类型分流、通用多查看器解析（Open With）、SVG/Markdown 预览切换与原始媒体 URL 构造逻辑。
 * @implementation 覆盖全量图片、SVG、视频、音频、PDF、Markdown 与源码扩展名分流，验证多查看器优先级、用户默认偏好与单标签覆盖。
 * @updated 2026-12-22T19:12:00-08:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildRawProjectFileUrl,
  BUILTIN_VIEWER_CODE,
  BUILTIN_VIEWER_MARKDOWN,
  BUILTIN_VIEWER_MARKDOWN_SPLIT,
  BUILTIN_VIEWER_MEDIA,
  classifyEditorFile,
  extractFileExtension,
  isOversizedMediaFile,
  MAX_INLINE_MEDIA_PREVIEW_BYTES,
  resolveActiveViewerId,
  resolveAvailableViewers,
  shouldRenderMediaPreview,
} from './media-preview-utils';

test('classifyEditorFile routes image, svg, video, audio, pdf, and code extensions accurately', () => {
  const images = [
    'a.png',
    'b.jpg',
    'c.jpeg',
    'd.gif',
    'e.webp',
    'f.bmp',
    'g.ico',
    'h.avif',
    'DIR/PHOTO.PNG',
  ];
  for (const path of images) {
    const info = classifyEditorFile(path);
    assert.equal(info.kind, 'image', `expected image for ${path}`);
    assert.equal(info.isMedia, true);
    assert.equal(info.supportsSourceToggle, false);
    assert.equal(info.previewFileType, 'image');
  }

  const svg = classifyEditorFile('assets/BrandLogo.SVG');
  assert.equal(svg.kind, 'svg');
  assert.equal(svg.isMedia, true);
  assert.equal(svg.supportsSourceToggle, true);
  assert.equal(svg.mimeType, 'image/svg+xml');
  assert.equal(svg.previewFileType, 'image');

  for (const path of ['clip.mp4', 'demo.webm', 'screen.MOV']) {
    const info = classifyEditorFile(path);
    assert.equal(info.kind, 'video', `expected video for ${path}`);
    assert.equal(info.isMedia, true);
    assert.equal(info.supportsSourceToggle, false);
    assert.equal(info.previewFileType, 'video');
  }

  for (const path of ['a.mp3', 'b.wav', 'c.ogg', 'd.m4a', 'e.FLAC']) {
    const info = classifyEditorFile(path);
    assert.equal(info.kind, 'audio', `expected audio for ${path}`);
    assert.equal(info.isMedia, true);
    assert.equal(info.supportsSourceToggle, false);
    assert.equal(info.previewFileType, 'audio');
  }

  const pdf = classifyEditorFile('docs/spec.PDF');
  assert.equal(pdf.kind, 'pdf');
  assert.equal(pdf.isMedia, true);
  assert.equal(pdf.supportsSourceToggle, false);
  assert.equal(pdf.mimeType, 'application/pdf');
  assert.equal(pdf.previewFileType, 'pdf');

  for (const path of ['src/index.ts', 'README.md', 'package.json', 'styles.css', 'Makefile', '']) {
    const info = classifyEditorFile(path);
    assert.equal(info.kind, 'code', `expected code for ${path}`);
    assert.equal(info.isMedia, false);
    assert.equal(info.supportsSourceToggle, false);
  }
});

test('shouldRenderMediaPreview honors SVG preview/source toggle while keeping binary media in preview mode', () => {
  assert.equal(shouldRenderMediaPreview('logo.png', 'source'), true);
  assert.equal(shouldRenderMediaPreview('manual.pdf', 'source'), true);
  assert.equal(shouldRenderMediaPreview('clip.mp4', 'source'), true);
  assert.equal(shouldRenderMediaPreview('icon.svg', 'preview'), true);
  assert.equal(shouldRenderMediaPreview('icon.svg', 'source'), false);
  assert.equal(shouldRenderMediaPreview('src/app.tsx', 'preview'), false);
});

test('resolveAvailableViewers and resolveActiveViewerId handle SVG, Markdown, binary media, and plugin viewers', () => {
  const customViewer = {
    id: 'plugin.excalidraw',
    pluginId: 'community.excalidraw',
    label: 'Excalidraw Canvas',
    priority: 120,
    render: () => null,
  };

  assert.equal(extractFileExtension('docs/README.MD'), 'md');

  const svgViewers = resolveAvailableViewers('assets/icon.svg', []);
  assert.deepEqual(
    svgViewers.map((v) => v.id),
    [BUILTIN_VIEWER_MEDIA, BUILTIN_VIEWER_CODE],
  );

  assert.equal(classifyEditorFile('docs/guide.mdx').isMarkdown, true);
  const mdViewers = resolveAvailableViewers('docs/guide.md', []);
  assert.deepEqual(
    mdViewers.map((v) => v.id),
    [BUILTIN_VIEWER_CODE, BUILTIN_VIEWER_MARKDOWN_SPLIT, BUILTIN_VIEWER_MARKDOWN],
  );

  const customJsonViewers = resolveAvailableViewers('diagram.excalidraw', [customViewer]);
  assert.deepEqual(
    customJsonViewers.map((v) => v.id),
    [BUILTIN_VIEWER_CODE, 'plugin.excalidraw'],
  );

  assert.equal(
    resolveActiveViewerId({
      availableViewers: mdViewers,
      tabOverrideId: null,
      preferredViewerId: BUILTIN_VIEWER_MARKDOWN,
    }),
    BUILTIN_VIEWER_MARKDOWN,
  );
  assert.equal(
    resolveActiveViewerId({
      availableViewers: mdViewers,
      tabOverrideId: BUILTIN_VIEWER_CODE,
      preferredViewerId: BUILTIN_VIEWER_MARKDOWN,
    }),
    BUILTIN_VIEWER_CODE,
  );
  assert.equal(
    resolveActiveViewerId({
      availableViewers: mdViewers,
      tabOverrideId: 'nonexistent.viewer',
      preferredViewerId: null,
    }),
    BUILTIN_VIEWER_CODE,
  );
});

test('buildRawProjectFileUrl encodes project/path, adds cache-bust nonce, and rejects external paths', () => {
  assert.equal(
    buildRawProjectFileUrl('proj 1', 'assets/a b.png', 0),
    '/api/projects/proj%201/files/raw?path=assets%2Fa+b.png',
  );
  assert.equal(
    buildRawProjectFileUrl('p1', 'icon.svg', 3),
    '/api/projects/p1/files/raw?path=icon.svg&v=3',
  );
  assert.equal(buildRawProjectFileUrl(null, 'a.png', 0), null);
  assert.equal(buildRawProjectFileUrl('p1', '@external/lib/a.png', 0), null);
});

test('isOversizedMediaFile flags files above MAX_INLINE_MEDIA_PREVIEW_BYTES', () => {
  assert.equal(isOversizedMediaFile(0), false);
  assert.equal(isOversizedMediaFile(MAX_INLINE_MEDIA_PREVIEW_BYTES), false);
  assert.equal(isOversizedMediaFile(MAX_INLINE_MEDIA_PREVIEW_BYTES + 1), true);
});

test('classifyEditorFile and resolveAvailableViewers support docx, excel spreadsheets, and csv/tsv toggle', () => {
  const docx = classifyEditorFile('docs/proposal.docx');
  assert.equal(docx.kind, 'docx');
  assert.equal(docx.isMedia, true);
  assert.equal(docx.previewFileType, 'docx');
  assert.equal(docx.supportsSourceToggle, false);

  const xlsx = classifyEditorFile('finance/q4.xlsx');
  assert.equal(xlsx.kind, 'spreadsheet');
  assert.equal(xlsx.isMedia, true);
  assert.equal(xlsx.previewFileType, 'xlsx');

  const xls = classifyEditorFile('finance/old.xls');
  assert.equal(xls.kind, 'spreadsheet');
  assert.equal(xls.previewFileType, 'xls');

  const csv = classifyEditorFile('data/metrics.csv');
  assert.equal(csv.kind, 'csv');
  assert.equal(csv.isMedia, true);
  assert.equal(csv.supportsSourceToggle, true);
  assert.deepEqual(
    resolveAvailableViewers('data/metrics.csv', []).map((v) => v.id),
    [BUILTIN_VIEWER_MEDIA, BUILTIN_VIEWER_CODE],
  );

  const tsv = classifyEditorFile('data/metrics.tsv');
  assert.equal(tsv.kind, 'csv');
  assert.equal(tsv.previewFileType, 'xlsx');
  assert.equal(tsv.supportsSourceToggle, true);
  assert.deepEqual(
    resolveAvailableViewers('data/metrics.tsv', []).map((v) => v.id),
    [BUILTIN_VIEWER_MEDIA, BUILTIN_VIEWER_CODE],
  );
});

test('classifyEditorFile supports 500 MiB cap, pptx, zip/tar.gz/tgz/tar archives, and binary fallback', () => {
  assert.equal(MAX_INLINE_MEDIA_PREVIEW_BYTES, 500 * 1024 * 1024);

  const pptx = classifyEditorFile('平台产品介绍.pptx');
  assert.equal(pptx.kind, 'pptx');
  assert.equal(pptx.isMedia, true);
  assert.equal(pptx.exemptFromSizeLimit, true);
  assert.equal(pptx.previewFileType, 'pptx');

  for (const name of ['docs.md.zip', 'gitlabRepo.tar.gz', 'backup.tgz', 'release.tar']) {
    const info = classifyEditorFile(name);
    assert.equal(info.kind, 'archive', `expected archive for ${name}`);
    assert.equal(info.isMedia, true);
    assert.equal(info.exemptFromSizeLimit, true);
    assert.equal(info.previewFileType, 'zip');
  }
  assert.equal(extractFileExtension('gitlabRepo.tar.gz'), 'tar.gz');

  for (const name of ['legacy.ppt', 'installer.dmg', 'font.woff2', 'module.wasm', 'bundle.7z']) {
    const info = classifyEditorFile(name);
    assert.equal(info.kind, 'binary', `expected binary for ${name}`);
    assert.equal(info.isMedia, true);
    assert.equal(info.exemptFromSizeLimit, true);
    assert.equal(info.previewFileType, undefined);
  }
});
