/**
 * @file 专业 PDF 预览工具函数（分页、缩放、全文检索与目录展开）单测。
 * @implementation 验证页码与缩放边界、跨页全文检索计数与片段提取、以及多级目录大纲扁平化。
 * @updated 2026-12-22T18:50:00-08:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  clampPdfPage,
  clampPdfZoom,
  flattenPdfOutline,
  searchPdfPageTexts,
} from '../pro-pdf-utils';

test('clampPdfPage and clampPdfZoom enforce safe bounds', () => {
  assert.equal(clampPdfPage(0, 10), 1);
  assert.equal(clampPdfPage(15, 10), 10);
  assert.equal(clampPdfPage(4.8, 10), 4);
  assert.equal(clampPdfPage(Number.NaN, 10), 1);

  assert.equal(clampPdfZoom(0.1), 0.5);
  assert.equal(clampPdfZoom(5), 3);
  assert.equal(clampPdfZoom(1.25), 1.25);
});

test('searchPdfPageTexts finds case-insensitive matches across pages with snippets', () => {
  const pages = [
    'Atelier IDE Media Preview Architecture overview.',
    'Streaming raw files with Range support and Atelier security.',
    'No hits on this page.',
  ];
  const matches = searchPdfPageTexts(pages, 'atelier');
  assert.equal(matches.length, 2);
  assert.equal(matches[0]?.pageNumber, 1);
  assert.equal(matches[0]?.matchIndexInPage, 0);
  assert.ok(matches[0]?.snippet.toLowerCase().includes('atelier'));
  assert.equal(matches[1]?.pageNumber, 2);
  assert.equal(searchPdfPageTexts(pages, '   ').length, 0);
});

test('flattenPdfOutline flattens nested outline nodes while preserving depth and skipping blanks', () => {
  const flat = flattenPdfOutline([
    {
      title: '1. Introduction',
      pageNumber: 1,
      items: [
        { title: '1.1 Goals', pageNumber: 2, items: [] },
        { title: '   ', pageNumber: 3, items: [] },
      ],
    },
    {
      title: '2. Architecture',
      pageNumber: 5,
      items: [{ title: '2.1 Streaming', pageNumber: null, items: [] }],
    },
  ]);

  assert.deepEqual(flat, [
    { title: '1. Introduction', pageNumber: 1, depth: 0 },
    { title: '1.1 Goals', pageNumber: 2, depth: 1 },
    { title: '2. Architecture', pageNumber: 5, depth: 0 },
    { title: '2.1 Streaming', pageNumber: null, depth: 1 },
  ]);
});

test('clampPdfPage and searchPdfPageTexts handle invalid totals and multiple matches per page', () => {
  assert.equal(clampPdfPage(5, 0), 1);
  assert.equal(clampPdfPage(Number.POSITIVE_INFINITY, 10), 1);
  const longPrefix = 'a'.repeat(50);
  const longSuffix = 'b'.repeat(50);
  const matches = searchPdfPageTexts([`${longPrefix}needle middle needle${longSuffix}`], 'needle');
  assert.equal(matches.length, 2);
  assert.equal(matches[0]?.pageNumber, 1);
  assert.equal(matches[1]?.pageNumber, 1);
  assert.ok(matches[0]?.snippet.startsWith('…'));
  assert.ok(matches[1]?.snippet.endsWith('…'));
});
