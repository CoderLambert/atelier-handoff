/**
 * @file 验证 Markdown 标题锚点生成、user-content- 前缀剥离、[TOC] 与纯锚点目录列表卡片升级以及安全 URL 过滤器的单元测试。
 * @implementation 覆盖中文/英文标题 Slug 去重、[TOC]/[[toc]] 与手写/插件生成目录列表替换、普通列表不误伤、源行号保留以及危险协议拦截。
 * @updated 2027-01-01T18:28:00+08:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';

import type { HastNode } from './source-line.js';
import { normalizeAnchorId, rehypeTocAndHeadingIds, safeUrlTransform } from './toc.js';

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

  rehypeTocAndHeadingIds(undefined, '目录')(tree);

  assert.equal(tree.children?.[0]?.properties?.['id'], '项目总览-overview');
  assert.equal(tree.children?.[2]?.properties?.['id'], '常用开发与验证命令');
  assert.equal(tree.children?.[3]?.properties?.['id'], '常用开发与验证命令-1');
  assert.equal(tree.children?.[4]?.properties?.['id'], '打包与验收');

  const tocNode = tree.children?.[1];
  assert.equal(tocNode?.tagName, 'nav');
  assert.deepEqual(tocNode?.properties?.['className'], ['atelier-md-toc']);
  assert.equal(tocNode?.properties?.['data-source-line'], '3');
  assert.equal(tocNode?.properties?.['data-toc-source'], 'directive');

  const detailsNode = tocNode?.children?.[0];
  assert.equal(detailsNode?.tagName, 'details');
  assert.equal(detailsNode?.properties?.['open'], true);
  const headerNode = detailsNode?.children?.[0];
  assert.equal(headerNode?.tagName, 'summary');
  assert.deepEqual(headerNode?.properties?.['className'], ['atelier-md-toc-header']);
  assert.equal(headerNode?.children?.[0]?.children?.[0]?.value, '目录');
  assert.equal(headerNode?.children?.[1]?.children?.[0]?.value, '4');

  const listItems = detailsNode?.children?.[1]?.children ?? [];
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

  rehypeTocAndHeadingIds(undefined, 'Contents')(tree);
  assert.equal(tree.children?.[0]?.tagName, 'nav');
  assert.equal(
    tree.children?.[0]?.children?.[0]?.children?.[1]?.children?.[0]?.children?.[0]?.properties?.[
      'href'
    ],
    '#quick-start',
  );
});

test('rehypeTocAndHeadingIds strips user-content- prefix and upgrades pure-anchor TOC lists without touching normal lists', () => {
  const tree: HastNode = {
    type: 'root',
    children: [
      {
        type: 'element',
        tagName: 'ul',
        children: [
          {
            type: 'element',
            tagName: 'li',
            children: [
              {
                type: 'element',
                tagName: 'a',
                properties: { href: '#user-content-atelier' },
                children: [{ type: 'text', value: 'atelier.' }],
              },
              {
                type: 'element',
                tagName: 'ul',
                children: [
                  {
                    type: 'element',
                    tagName: 'li',
                    children: [
                      {
                        type: 'element',
                        tagName: 'a',
                        properties: { href: '#user-content-%E6%A0%B8%E5%BF%83%E5%8A%9F%E8%83%BD' },
                        children: [{ type: 'text', value: '核心功能' }],
                      },
                    ],
                  },
                  {
                    type: 'element',
                    tagName: 'li',
                    children: [
                      {
                        type: 'element',
                        tagName: 'a',
                        properties: { href: '#user-content-%E5%BF%AB%E9%80%9F%E5%BC%80%E5%A7%8B' },
                        children: [{ type: 'text', value: '快速开始' }],
                      },
                    ],
                  },
                ],
              },
            ],
          },
        ],
      },
      {
        type: 'element',
        tagName: 'ul',
        children: [
          {
            type: 'element',
            tagName: 'li',
            children: [
              { type: 'text', value: '说明：' },
              {
                type: 'element',
                tagName: 'a',
                properties: { href: '#user-content-%E6%A0%B8%E5%BF%83%E5%8A%9F%E8%83%BD' },
                children: [{ type: 'text', value: '核心功能' }],
              },
            ],
          },
        ],
      },
    ],
  };

  rehypeTocAndHeadingIds(undefined, '目录')(tree);

  const upgraded = tree.children?.[0];
  assert.equal(upgraded?.tagName, 'nav');
  assert.equal(upgraded?.properties?.['data-toc-source'], 'list');
  const items = upgraded?.children?.[0]?.children?.[1]?.children ?? [];
  assert.equal(items.length, 3);
  assert.equal(items[0]?.properties?.['data-level'], '0');
  assert.equal(items[0]?.children?.[0]?.properties?.['href'], '#atelier');
  assert.equal(items[1]?.properties?.['data-level'], '1');
  assert.equal(items[1]?.children?.[0]?.properties?.['href'], '#核心功能');
  assert.equal(items[2]?.children?.[0]?.properties?.['href'], '#快速开始');

  // Normal mixed list stays <ul>, while its internal anchor link still gets user-content- stripped
  const normalList = tree.children?.[1];
  assert.equal(normalList?.tagName, 'ul');
  assert.equal(normalList?.children?.[0]?.children?.[1]?.properties?.['href'], '#核心功能');
});

test('normalizeAnchorId decodes percent-encoded CJK and strips sanitize clobber prefix', () => {
  assert.equal(
    normalizeAnchorId(
      '#user-content-%E6%96%B9%E5%BC%8F%E4%B8%80%E5%AE%89%E8%A3%85%E6%A1%8C%E9%9D%A2%E7%89%88linux-x64',
    ),
    '方式一安装桌面版linux-x64',
  );
  assert.equal(normalizeAnchorId('#section-1'), 'section-1');
  assert.equal(normalizeAnchorId('#'), '');
});

test('safeUrlTransform allows https, mailto, Unicode #anchors, and safe relative links while blocking dangerous schemes', () => {
  assert.equal(safeUrlTransform('https://example.com/docs'), 'https://example.com/docs');
  assert.equal(safeUrlTransform('http://localhost:3000'), 'http://localhost:3000');
  assert.equal(safeUrlTransform('mailto:team@example.com'), 'mailto:team@example.com');
  assert.equal(safeUrlTransform('#常用开发与验证命令'), '#常用开发与验证命令');
  assert.equal(safeUrlTransform('#section-10'), '#section-10');
  assert.equal(safeUrlTransform('AGENTS.md'), 'AGENTS.md');
  assert.equal(safeUrlTransform('AGENTS.md:42'), 'AGENTS.md:42');
  assert.equal(safeUrlTransform('package.json:10:2'), 'package.json:10:2');
  assert.equal(
    safeUrlTransform('.claude/agents/plane-task-sync.md:1'),
    '.claude/agents/plane-task-sync.md:1',
  );
  assert.equal(safeUrlTransform('./docs/guide.md#intro'), './docs/guide.md#intro');
  assert.equal(safeUrlTransform('docs/guide.md:12:4'), 'docs/guide.md:12:4');
  assert.equal(safeUrlTransform('../README.md'), '../README.md');

  // Dangerous schemes & edge cases must be blocked
  assert.equal(safeUrlTransform('javascript:alert(1)'), '');
  assert.equal(safeUrlTransform('javascript:1'), '');
  assert.equal(safeUrlTransform('JAVASCRIPT:alert(1)'), '');
  assert.equal(safeUrlTransform('data:text/html,<script>alert(1)</script>'), '');
  assert.equal(safeUrlTransform('vbscript:msgbox(1)'), '');
  assert.equal(safeUrlTransform('file:///etc/passwd'), '');
  assert.equal(safeUrlTransform('blob:https://example.com/123'), '');
  assert.equal(safeUrlTransform('foo.bar:abc'), '');
  assert.equal(safeUrlTransform('//evil.example.com/phish'), '');
  assert.equal(safeUrlTransform('#'), '');
  assert.equal(safeUrlTransform('   '), '');
});
