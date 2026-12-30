/**
 * @file 验证 Markdown 组件对 GitHub 风格安全 HTML、XSS 过滤与本地/同源工作区图片的端到端渲染。
 * @implementation 使用 react-dom/server 静态渲染真实 Markdown 文档片段，确保 <p align="center"><sub>...</sub></p> 与工作区图片正常渲染且危险标签被清除。
 * @updated 2026-12-30T10:46:00-08:00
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
    '![工作流演示](docs/assets/workbench-git-flow.gif)',
    '',
    '<p align="center"><sub>动图演示：右侧 Git 工作区</sub></p>',
    '',
    '<script>window.__xss = 1;</script>',
    '<img src="docs/assets/workbench-settings.jpg" onerror="window.__xss=2" />',
  ].join('\n');

  const html = renderToStaticMarkup(
    createElement(Markdown, {
      text: source,
      resolveImageSrc: (src: string) => `/api/projects/p1/files/raw?path=${encodeURIComponent(src)}`,
    }),
  );

  // Safe HTML renders as real elements, NOT raw escaped text
  assert.ok(html.includes('<div align="center"><strong>Atelier</strong></div>'), html);
  assert.ok(/<p align="center"><sub[^>]*>动图演示：右侧 Git 工作区<\/sub><\/p>/u.test(html), html);
  assert.ok(!html.includes('&lt;p align='), html);

  // Workspace images render as <img> (both Markdown and HTML <img>)
  assert.ok(
    html.includes('src="/api/projects/p1/files/raw?path=docs%2Fassets%2Fworkbench-git-flow.gif"'),
    html,
  );
  assert.ok(
    html.includes('src="/api/projects/p1/files/raw?path=docs%2Fassets%2Fworkbench-settings.jpg"'),
    html,
  );

  // XSS strictly stripped
  assert.ok(!html.includes('<script'), html);
  assert.ok(!html.includes('onerror'), html);
  assert.ok(!html.includes('window.__xss'), html);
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
