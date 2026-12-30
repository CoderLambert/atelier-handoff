/**
 * @file Markdown 剪贴板图片粘贴目标路径生成与 Base64 转换单元测试。
 * @implementation 验证根目录与子目录 Markdown 文档的 assets 路径生成、扩展名白名单与非图片拒绝。
 * @updated 2026-12-30T10:08:00-08:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { buildPastedImageTarget } from './markdown-image-paste';

test('buildPastedImageTarget generates workspace and markdown relative paths for root and nested docs', () => {
  const fixedTs = Date.UTC(2026, 11, 30, 18, 5, 9);
  assert.deepEqual(buildPastedImageTarget('README.md', 'image/png', 'image.png', fixedTs, 'ab12'), {
    workspacePath: 'assets/pasted-20261230-180509-ab12.png',
    markdownPath: './assets/pasted-20261230-180509-ab12.png',
    alt: 'image',
  });

  assert.deepEqual(
    buildPastedImageTarget(
      'docs/guide.md',
      'image/webp',
      'Architecture [v2].webp',
      fixedTs,
      'z9y8',
    ),
    {
      workspacePath: 'docs/assets/pasted-20261230-180509-z9y8.webp',
      markdownPath: './assets/pasted-20261230-180509-z9y8.webp',
      alt: 'Architecture v2',
    },
  );
});

test('buildPastedImageTarget rejects unsupported MIME types', () => {
  assert.equal(buildPastedImageTarget('README.md', 'application/pdf'), null);
  assert.equal(buildPastedImageTarget('README.md', 'text/plain'), null);
});
