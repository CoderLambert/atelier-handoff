/**
 * @file 验证 Markdown 标题锚点生成、[TOC] HAST 展开与安全 URL 过滤器的单元测试。
 * @implementation 覆盖中文/英文标题 Slug 去重、[TOC]/[[toc]] 替换、源行号保留以及危险协议拦截与相对路径放行。
 * @updated 2026-12-30T09:50:00-08:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';

import type { HastNode } from './source-line.js';
import { rehypeTocAndHeadingIds, safeUrlTransform } from './toc.js';

test('rehypeTocAndHeadingIds assigns unique Unicode/ASCII heading ids and expands [TOC]', () => {
  const tree: HastNode = {
    type: 'root',
    children: [
      {
        type: 'element',
        tagName: 'h1',
        children: [{ type: 'text', value: '项目总览 Overview' }],
      },
      {
        type: 'element',
        tagName: 'p',
        position: { start: { line: 3, column: 1 } },
        properties: { 'data-source-line': '3' },
        children: [{ type: 'text', value: '[TOC]' }],
      },
      {
        type: 'element',
        tagName: 'h2',
        children: [{ type: 'text', value: '常用开发与验证命令' }],
      },
      {
        type: 'element',
        tagName: 'h3',
        children: [{ type: 'text', value: '常用开发与验证命令' }],
      },
      {
        type: 'element',
        tagName: 'h2',
        children: [{ type: 'text', value: '打包与验收' }],
      },
    ],
  };

  rehypeTocAndHeadingIds()(tree);

  assert.equal(tree.children?.[0]?.properties?.['id'], '项目总览-overview');
  assert.equal(tree.children?.[2]?.properties?.['id'], '常用开发与验证命令');
  assert.equal(tree.children?.[3]?.properties?.['id'], '常用开发与验证命令-1');
  assert.equal(tree.children?.[4]?.properties?.['id'], '打包与验收');

  const tocNode = tree.children?.[1];
  assert.equal(tocNode?.tagName, 'nav');
  assert.deepEqual(tocNode?.properties?.['className'], ['atelier-md-toc']);
  assert.equal(tocNode?.properties?.['data-source-line'], '3');

  const listItems = tocNode?.children?.[0]?.children ?? [];
  assert.equal(listItems.length, 4);
  assert.equal(listItems[0]?.properties?.['data-level'], '0');
  assert.equal(listItems[1]?.properties?.['data-level'], '1');
  assert.equal(listItems[2]?.properties?.['data-level'], '2');
  assert.equal(listItems[1]?.children?.[0]?.properties?.['href'], '#常用开发与验证命令');
  assert.equal(listItems[2]?.children?.[0]?.properties?.['href'], '#常用开发与验证命令-1');
});

test('rehypeTocAndHeadingIds supports [[toc]] directive case-insensitively', () => {
  const tree: HastNode = {
    type: 'root',
    children: [
      {
        type: 'element',
        tagName: 'p',
        children: [{ type: 'text', value: '  [[toc]]  ' }],
      },
      {
        type: 'element',
        tagName: 'h2',
        children: [{ type: 'text', value: 'Quick Start' }],
      },
    ],
  };

  rehypeTocAndHeadingIds()(tree);
  assert.equal(tree.children?.[0]?.tagName, 'nav');
  assert.equal(
    tree.children?.[0]?.children?.[0]?.children?.[0]?.children?.[0]?.properties?.['href'],
    '#quick-start',
  );
});

test('safeUrlTransform allows https, mailto, Unicode #anchors, and safe relative links while blocking dangerous schemes', () => {
  assert.equal(safeUrlTransform('https://example.com/docs'), 'https://example.com/docs');
  assert.equal(safeUrlTransform('http://localhost:3000'), 'http://localhost:3000');
  assert.equal(safeUrlTransform('mailto:team@example.com'), 'mailto:team@example.com');
  assert.equal(safeUrlTransform('#常用开发与验证命令'), '#常用开发与验证命令');
  assert.equal(safeUrlTransform('#section-10'), '#section-10');
  assert.equal(safeUrlTransform('AGENTS.md'), 'AGENTS.md');
  assert.equal(safeUrlTransform('./docs/guide.md#intro'), './docs/guide.md#intro');
  assert.equal(safeUrlTransform('../README.md'), '../README.md');

  // Dangerous schemes & edge cases must be blocked
  assert.equal(safeUrlTransform('javascript:alert(1)'), '');
  assert.equal(safeUrlTransform('JAVASCRIPT:alert(1)'), '');
  assert.equal(safeUrlTransform('data:text/html,<script>alert(1)</script>'), '');
  assert.equal(safeUrlTransform('vbscript:msgbox(1)'), '');
  assert.equal(safeUrlTransform('file:///etc/passwd'), '');
  assert.equal(safeUrlTransform('blob:https://example.com/123'), '');
  assert.equal(safeUrlTransform('//evil.example.com/phish'), '');
  assert.equal(safeUrlTransform('#'), '');
  assert.equal(safeUrlTransform('   '), '');
});
