/**
 * @file Markdown 相对链接与工作区图片路径解析单元测试。
 * @implementation 覆盖同级文件、子目录、父目录回溯、中文 URL 编码、#锚点保留、路径越界拦截与危险协议拒绝。
 * @updated 2026-12-30T10:08:00-08:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  resolveMarkdownRelativeLink,
  resolveMarkdownWorkspaceImagePath,
} from './markdown-relative-link';

test('resolveMarkdownRelativeLink resolves sibling, nested, parent, and root-relative links', () => {
  assert.deepEqual(resolveMarkdownRelativeLink('README.md', 'AGENTS.md'), {
    path: 'AGENTS.md',
  });
  assert.deepEqual(resolveMarkdownRelativeLink('docs/guide.md', './setup.md#install'), {
    path: 'docs/setup.md',
    hash: 'install',
  });
  assert.deepEqual(resolveMarkdownRelativeLink('docs/nested/page.md', '../../AGENTS.md'), {
    path: 'AGENTS.md',
  });
  assert.deepEqual(resolveMarkdownRelativeLink('docs/guide.md', '/README.md?raw=1'), {
    path: 'README.md',
  });
  assert.deepEqual(resolveMarkdownRelativeLink('docs/index.md', './%E6%8C%87%E5%8D%97.md'), {
    path: 'docs/指南.md',
  });
});

test('resolveMarkdownRelativeLink rejects traversal, protocols, pure anchors, and .git', () => {
  assert.equal(resolveMarkdownRelativeLink('README.md', '../secret.txt'), null);
  assert.equal(resolveMarkdownRelativeLink('docs/a.md', '../../outside.md'), null);
  assert.equal(resolveMarkdownRelativeLink('README.md', 'https://example.com/a.md'), null);
  assert.equal(resolveMarkdownRelativeLink('README.md', 'javascript:alert(1)'), null);
  assert.equal(resolveMarkdownRelativeLink('README.md', '#heading-1'), null);
  assert.equal(resolveMarkdownRelativeLink('README.md', '.git/config'), null);
});

test('resolveMarkdownWorkspaceImagePath allows only safe workspace image extensions', () => {
  assert.equal(
    resolveMarkdownWorkspaceImagePath('README.md', './assets/pasted-123.png'),
    'assets/pasted-123.png',
  );
  assert.equal(
    resolveMarkdownWorkspaceImagePath('docs/guide.md', './assets/diagram.webp'),
    'docs/assets/diagram.webp',
  );
  assert.equal(
    resolveMarkdownWorkspaceImagePath('README.md', 'https://evil.example/pixel.png'),
    null,
  );
  assert.equal(resolveMarkdownWorkspaceImagePath('README.md', './scripts/run.sh'), null);
  assert.equal(resolveMarkdownWorkspaceImagePath('README.md', '../outside.png'), null);
});
