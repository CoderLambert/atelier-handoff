/**
 * @file 专业 DOCX 预览纯函数工具单元测试。
 * @implementation 覆盖缩放裁剪、DOM 节点目录提取与锚点分配以及中英文混合纯文本字数统计。
 * @updated 2026-12-22T20:10:00-08:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  clampDocxZoom,
  countDocxWords,
  extractDocxOutlineFromNodes,
  type DocxHeadingNodeLike,
} from './pro-docx-utils';

function createMockHeading(
  tagName: string,
  textContent: string | null,
): DocxHeadingNodeLike & {
  attrs: Record<string, string>;
} {
  const attrs: Record<string, string> = {};
  return {
    tagName,
    textContent,
    attrs,
    setAttribute(name: string, value: string) {
      attrs[name] = value;
    },
  };
}

test('clampDocxZoom enforces 75% to 175% bounds and rejects non-finite values', () => {
  assert.equal(clampDocxZoom(0.2), 0.75);
  assert.equal(clampDocxZoom(1.25), 1.25);
  assert.equal(clampDocxZoom(3.5), 1.75);
  assert.equal(clampDocxZoom(Number.NaN), 1);
  assert.equal(clampDocxZoom(Number.POSITIVE_INFINITY), 1);
});

test('extractDocxOutlineFromNodes extracts h1-h3 headings, skips blanks/non-headings, and assigns stable ids', () => {
  const nodes = [
    createMockHeading('h1', '  Project Overview  '),
    createMockHeading('H2', 'Architecture & Design'),
    createMockHeading('h3', '   '),
    createMockHeading('h4', 'Ignored Heading'),
    createMockHeading('H3', '安全与沙箱'),
  ];
  const headings = extractDocxOutlineFromNodes(nodes);
  assert.deepEqual(headings, [
    { id: 'atelier-docx-h-0', title: 'Project Overview', level: 1 },
    { id: 'atelier-docx-h-1', title: 'Architecture & Design', level: 2 },
    { id: 'atelier-docx-h-2', title: '安全与沙箱', level: 3 },
  ]);
  assert.equal(nodes[0]?.attrs.id, 'atelier-docx-h-0');
  assert.equal(nodes[1]?.attrs.id, 'atelier-docx-h-1');
  assert.equal(nodes[2]?.attrs.id, undefined);
  assert.equal(nodes[3]?.attrs.id, undefined);
  assert.equal(nodes[4]?.attrs.id, 'atelier-docx-h-2');
});

test('countDocxWords counts mixed Chinese characters and English words accurately', () => {
  assert.equal(countDocxWords('Hello world! 你好世界'), 6);
  assert.equal(countDocxWords('   '), 0);
  assert.equal(countDocxWords(''), 0);
});
