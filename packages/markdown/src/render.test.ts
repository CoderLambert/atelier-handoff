/**
 * @file 验证 Markdown 组件对 GitHub 风格安全 HTML、XSS 过滤、目录卡片升级与本地/同源工作区图片的端到端渲染。
 * @implementation 使用 react-dom/server 静态渲染真实 Markdown 文档片段，确保 <p align="center"><sub>...</sub></p>、手动目录与工作区图片正常渲染且危险标签与 user-content- 锚点错配被清除。
 * @updated 2026-12-30T22:00:00-06:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { Markdown } from '../dist/index.js';

test('Markdown renders safe GitHub HTML tags and strips XSS scripts/handlers', () => {
  const source = [
    '<div align="center"><strong>Atelier</strong></div>',
    '',
    '![工作流演示](docs/assets/showcase/git-workspace-history.jpg)',
    '',
    '<p align="center"><sub>动图演示：右侧 Git 工作区</sub></p>',
    '',
    '<script>window.__xss = 1;</script>',
    '<img src="docs/assets/showcase/plugins-settings-hub.jpg" onerror="window.__xss=2" />',
  ].join('\n');

  const html = renderToStaticMarkup(
    createElement(Markdown, {
      text: source,
      resolveImageSrc: (src: string) =>
        `/api/projects/p1/files/raw?path=${encodeURIComponent(src)}`,
    }),
  );

  // Safe HTML renders as real elements, NOT raw escaped text
  assert.ok(html.includes('<div align="center"><strong>Atelier</strong></div>'), html);
  assert.ok(/<p align="center"><sub[^>]*>动图演示：右侧 Git 工作区<\/sub><\/p>/u.test(html), html);
  assert.ok(!html.includes('&lt;p align='), html);

  // Workspace images render as <img> (both Markdown and HTML <img>)
  assert.ok(
    html.includes(
      'src="/api/projects/p1/files/raw?path=docs%2Fassets%2Fshowcase%2Fgit-workspace-history.jpg"',
    ),
    html,
  );
  assert.ok(
    html.includes(
      'src="/api/projects/p1/files/raw?path=docs%2Fassets%2Fshowcase%2Fplugins-settings-hub.jpg"',
    ),
    html,
  );

  // XSS strictly stripped
  assert.ok(!html.includes('<script'), html);
  assert.ok(!html.includes('onerror'), html);
  assert.ok(!html.includes('window.__xss'), html);
});

test('Markdown upgrades manual TOC lists inside centered HTML and strips user-content- anchor mismatch', () => {
  const source = [
    '<div align="center">',
    '',
    '# atelier.',
    '',
    '- [atelier.](#atelier)',
    '  - [核心功能](#核心功能)',
    '    - [方式一：安装桌面版（Linux x64）](#方式一安装桌面版linux-x64)',
    '',
    '</div>',
    '',
    '## 核心功能',
    '',
    '### 方式一：安装桌面版（Linux x64）',
  ].join('\n');

  const html = renderToStaticMarkup(createElement(Markdown, { text: source, locale: 'zh-CN' }));

  assert.ok(html.includes('class="atelier-md-toc"'), html);
  assert.ok(html.includes('data-toc-source="list"'), html);
  assert.ok(html.includes('class="atelier-md-toc-header"'), html);
  assert.ok(html.includes('目录'), html);
  assert.ok(!html.includes('user-content-'), html);
  assert.ok(html.includes('href="#核心功能"'), html);
  assert.ok(html.includes('id="核心功能"'), html);
  assert.ok(html.includes('href="#方式一安装桌面版linux-x64"'), html);
  assert.ok(html.includes('id="方式一安装桌面版linux-x64"'), html);
});

test('Markdown accepts loopback desktop image URLs and rejects external untrusted URLs', () => {
  const htmlLocal = renderToStaticMarkup(
    createElement(Markdown, {
      text: '![local](docs/assets/a.png)',
      resolveImageSrc: () =>
        'http://127.0.0.1:4310/api/projects/p1/files/raw?path=docs%2Fassets%2Fa.png',
    }),
  );
  assert.ok(
    htmlLocal.includes(
      '<img src="http://127.0.0.1:4310/api/projects/p1/files/raw?path=docs%2Fassets%2Fa.png"',
    ),
    htmlLocal,
  );

  const htmlUntrusted = renderToStaticMarkup(
    createElement(Markdown, {
      text: '![remote](https://evil.example.com/pixel.png)',
      resolveImageSrc: () => 'https://evil.example.com/pixel.png',
    }),
  );
  assert.ok(!htmlUntrusted.includes('<img'), htmlUntrusted);
  assert.ok(htmlUntrusted.includes('remote'), htmlUntrusted);
});
