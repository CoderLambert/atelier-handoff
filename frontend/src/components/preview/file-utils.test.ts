/**
 * @file 验证宿主 FilePreview 的 URL 媒体类型分流、MIME 映射与插件注册表解析。
 * @implementation 覆盖图片、SVG、视频、音频（含 .ogg）、PDF 及显式 fileType 覆盖与向后兼容默认回退。
 * @updated 2026-12-22T18:15:00-08:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { previewRegistry, toFileInfo } from './file-utils';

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

test('previewRegistry resolves built-in plugins for image, svg, video, audio, and pdf', () => {
  const registry = previewRegistry();
  const sampleFiles = [
    toFileInfo({ name: 'a.png', url: '/raw/a.png', size: 10 }),
    toFileInfo({ name: 'b.svg', url: '/raw/b.svg', size: 10 }),
    toFileInfo({ name: 'c.mp4', url: '/raw/c.mp4', size: 10 }),
    toFileInfo({ name: 'd.mp3', url: '/raw/d.mp3', size: 10 }),
    toFileInfo({ name: 'e.pdf', url: '/raw/e.pdf', size: 10 }),
  ];

  for (const file of sampleFiles) {
    const plugin = registry.resolve(file);
    assert.ok(plugin, `expected a registered preview plugin for ${file.name} (${file.fileType})`);
  }
});
