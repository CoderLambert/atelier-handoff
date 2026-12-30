/**
 * @file 校验压缩包与 PPTX 预览纯函数工具。
 * @implementation 覆盖项目原始文件 URL 到 archive/entry/pptx 端点的派生、目录树排序合成、条目预览分类与 PPTX 缩放边界。
 * @updated 2026-12-22T23:36:00-08:00
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  buildArchiveTree,
  clampPptxZoom,
  classifyArchiveEntryPreviewKind,
  deriveProjectArchiveEntryUrl,
  deriveProjectArchiveListUrl,
  deriveProjectPptxUrl,
  filterArchiveEntries,
  formatArchiveSize,
} from '../pro-archive-utils';

describe('pro-archive-utils', () => {
  it('derives archive, archive entry, and pptx endpoints from project raw file URLs', () => {
    const rawUrl = '/api/projects/proj_1/files/raw?path=docs%2Fbundle.zip&sessionId=sess_1';
    assert.equal(
      deriveProjectArchiveListUrl(rawUrl),
      '/api/projects/proj_1/files/archive?path=docs%2Fbundle.zip&sessionId=sess_1',
    );
    assert.equal(
      deriveProjectArchiveEntryUrl(rawUrl, 'nested/readme.md'),
      '/api/projects/proj_1/files/archive/entry?path=docs%2Fbundle.zip&sessionId=sess_1&entry=nested%2Freadme.md',
    );
    assert.equal(
      deriveProjectPptxUrl('/api/projects/proj_1/files/raw?path=deck.pptx'),
      '/api/projects/proj_1/files/pptx?path=deck.pptx',
    );
    assert.equal(deriveProjectArchiveListUrl('https://example.com/file.zip'), null);
    assert.equal(deriveProjectPptxUrl('/api/projects/proj_1/files/raw'), null);
  });

  it('builds a sorted archive tree synthesizing parent folders', () => {
    const tree = buildArchiveTree([
      { path: 'README.md', name: 'README.md', isDirectory: false, size: 120, compressedSize: 80 },
      { path: 'src/b.ts', name: 'b.ts', isDirectory: false, size: 200, compressedSize: 100 },
      { path: 'src/a.ts', name: 'a.ts', isDirectory: false, size: 100, compressedSize: 50 },
    ]);
    assert.equal(tree.length, 2);
    assert.equal(tree[0]?.kind, 'dir');
    assert.equal(tree[0]?.name, 'src');
    assert.deepEqual(
      tree[0]?.children.map((child) => child.name),
      ['a.ts', 'b.ts'],
    );
    assert.equal(tree[1]?.kind, 'file');
    assert.equal(tree[1]?.name, 'README.md');
  });

  it('filters entries, classifies preview kinds, formats sizes, and clamps zoom', () => {
    const entries = [
      {
        path: 'docs/guide.md',
        name: 'guide.md',
        isDirectory: false as const,
        size: 10,
        compressedSize: 5,
      },
      {
        path: 'assets/logo.png',
        name: 'logo.png',
        isDirectory: false as const,
        size: 20,
        compressedSize: 15,
      },
    ];
    assert.equal(filterArchiveEntries(entries, 'GUIDE').length, 1);
    assert.equal(filterArchiveEntries(entries, '   ').length, 2);

    assert.equal(classifyArchiveEntryPreviewKind('docs/guide.md'), 'markdown');
    assert.equal(classifyArchiveEntryPreviewKind('assets/logo.png'), 'image');
    assert.equal(classifyArchiveEntryPreviewKind('icons/diagram.svg'), 'svg');
    assert.equal(classifyArchiveEntryPreviewKind('report.pdf'), 'pdf');
    assert.equal(classifyArchiveEntryPreviewKind('spec.docx'), 'docx');
    assert.equal(classifyArchiveEntryPreviewKind('sheet.xlsx'), 'xlsx');
    assert.equal(classifyArchiveEntryPreviewKind('src/index.ts'), 'text');
    assert.equal(classifyArchiveEntryPreviewKind('Dockerfile'), 'text');
    assert.equal(classifyArchiveEntryPreviewKind('bin/app.wasm'), 'binary');

    assert.equal(formatArchiveSize(512), '512 B');
    assert.equal(formatArchiveSize(2048), '2.0 KB');
    assert.equal(formatArchiveSize(5 * 1024 * 1024), '5.0 MB');
    assert.equal(clampPptxZoom(0.2), 0.5);
    assert.equal(clampPptxZoom(3.5), 2);
    assert.equal(clampPptxZoom(1.15), 1.15);
  });
});
