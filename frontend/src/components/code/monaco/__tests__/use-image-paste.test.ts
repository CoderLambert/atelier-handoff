/**
 * @file 验证 Monaco 剪贴板图片提取工具（标准 image/*、空 MIME 扩展名回退、octet-stream 与非图片过滤）。
 * @implementation 构造轻量结构化 ClipboardDataLike 桩对象覆盖粘贴截图与文件管理器复制图片文件等真实场景。
 * @updated 2026-12-30T10:45:00-08:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { extractClipboardImageFile, type ClipboardDataLike } from '../use-image-paste';

function makeClipboardData(options: {
  readonly items?: readonly {
    readonly kind: string;
    readonly type: string;
    readonly file: File | null;
  }[];
  readonly files?: readonly File[];
}): ClipboardDataLike {
  return {
    items: (options.items ?? []).map((entry) => ({
      kind: entry.kind,
      type: entry.type,
      getAsFile: () => entry.file,
    })),
    files: options.files ?? [],
  };
}

test('extractClipboardImageFile extracts standard image/* clipboard items', () => {
  const pngFile = new File([new Uint8Array([137, 80, 78, 71])], 'shot.png', { type: 'image/png' });
  const dt = makeClipboardData({
    items: [{ kind: 'file', type: 'image/png', file: pngFile }],
  });
  const result = extractClipboardImageFile(dt);
  assert.ok(result);
  assert.equal(result.mimeType, 'image/png');
  assert.equal(result.name, 'shot.png');
});

test('extractClipboardImageFile infers MIME from image filename when OS sets empty or octet-stream type', () => {
  const emptyMime = new File([new Uint8Array([1, 2, 3])], 'diagram.webp', { type: '' });
  const dtEmpty = makeClipboardData({
    items: [{ kind: 'file', type: '', file: emptyMime }],
  });
  const res1 = extractClipboardImageFile(dtEmpty);
  assert.ok(res1);
  assert.equal(res1.mimeType, 'image/webp');
  assert.equal(res1.name, 'diagram.webp');

  const octetMime = new File([new Uint8Array([4, 5, 6])], 'photo.JPG', {
    type: 'application/octet-stream',
  });
  const dtOctet = makeClipboardData({ files: [octetMime] });
  const res2 = extractClipboardImageFile(dtOctet);
  assert.ok(res2);
  assert.equal(res2.mimeType, 'image/jpeg');
  assert.equal(res2.name, 'photo.JPG');
});

test('extractClipboardImageFile returns null for non-image files and plain text', () => {
  const textFile = new File(['hello'], 'notes.txt', { type: 'text/plain' });
  const binFile = new File([new Uint8Array([0])], 'archive.zip', {
    type: 'application/octet-stream',
  });
  const dt = makeClipboardData({
    items: [
      { kind: 'string', type: 'text/plain', file: null },
      { kind: 'file', type: 'text/plain', file: textFile },
    ],
    files: [binFile],
  });
  assert.equal(extractClipboardImageFile(dt), null);
  assert.equal(extractClipboardImageFile(null), null);
});
