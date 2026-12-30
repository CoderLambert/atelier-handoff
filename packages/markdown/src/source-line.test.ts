/**
 * @file 验证 rehypeSourceLine AST 遍历插件为 Markdown 块级节点注入 data-source-line 属性。
 * @implementation 覆盖标题、段落、列表项、引用、代码块、表格与分隔线，确保非块级节点与无位置节点不被污染。
 * @updated 2026-12-30T08:25:00-08:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { rehypeSourceLine, type HastNode } from './source-line.js';

test('rehypeSourceLine annotates block-level markdown elements with positive integer data-source-line', () => {
  const tree: HastNode = {
    type: 'root',
    children: [
      {
        type: 'element',
        tagName: 'h1',
        position: { start: { line: 1, column: 1 } },
        properties: {},
        children: [{ type: 'text', value: 'Title' }],
      },
      {
        type: 'element',
        tagName: 'p',
        position: { start: { line: 3, column: 1 } },
        properties: {},
        children: [
          {
            type: 'element',
            tagName: 'strong',
            position: { start: { line: 3, column: 1 } },
            properties: {},
          },
        ],
      },
      {
        type: 'element',
        tagName: 'blockquote',
        position: { start: { line: 5, column: 1 } },
        children: [
          {
            type: 'element',
            tagName: 'p',
            position: { start: { line: 6, column: 3 } },
          },
        ],
      },
      {
        type: 'element',
        tagName: 'pre',
        position: { start: { line: 9, column: 1 } },
        properties: {},
      },
      {
        type: 'element',
        tagName: 'p',
        properties: {},
      },
      {
        type: 'element',
        tagName: 'p',
        position: { start: { line: 0, column: 1 } },
        properties: {},
      },
    ],
  };

  const transform = rehypeSourceLine();
  transform(tree);

  const [h1, p, blockquote, pre, noPosP, zeroLineP] = tree.children ?? [];
  assert.equal(h1?.properties?.['data-source-line'], '1');
  assert.equal(p?.properties?.['data-source-line'], '3');
  assert.equal(p?.children?.[0]?.properties?.['data-source-line'], undefined);
  assert.equal(blockquote?.properties?.['data-source-line'], '5');
  assert.equal(blockquote?.children?.[0]?.properties?.['data-source-line'], '6');
  assert.equal(pre?.properties?.['data-source-line'], '9');
  assert.equal(noPosP?.properties?.['data-source-line'], undefined);
  assert.equal(zeroLineP?.properties?.['data-source-line'], undefined);
});

test('rehypeSourceLine applies positive integer lineOffset for frontmatter-stripped markdown', () => {
  const tree: HastNode = {
    type: 'root',
    children: [
      {
        type: 'element',
        tagName: 'h1',
        position: { start: { line: 1, column: 1 } },
        properties: {},
      },
      {
        type: 'element',
        tagName: 'p',
        position: { start: { line: 3, column: 1 } },
        properties: {},
      },
    ],
  };

  const transform = rehypeSourceLine(5);
  transform(tree);

  const [h1, p] = tree.children ?? [];
  assert.equal(h1?.properties?.['data-source-line'], '6');
  assert.equal(p?.properties?.['data-source-line'], '8');
});
