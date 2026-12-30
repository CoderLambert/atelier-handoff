/**
 * @file 验证 Markdown 分屏双向滚动同步纯插值算法与回声锁逻辑。
 * @implementation 覆盖源码行号→预览滚动位置、预览滚动位置→源码行号的边界与线性插值，以及双向防抖动回声抑制。
 * @updated 2026-12-30T08:25:00-08:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  interpolateEditorTopLine,
  interpolatePreviewScrollTop,
  SCROLL_SYNC_LOCK_MS,
  shouldIgnoreScrollEcho,
  type SourceLineAnchor,
} from './markdown-scroll-sync';

const SAMPLE_ANCHORS: readonly SourceLineAnchor[] = [
  { line: 1, offsetTop: 0 },
  { line: 10, offsetTop: 200 },
  { line: 30, offsetTop: 600 },
];

test('interpolatePreviewScrollTop linearly interpolates between source-line anchors and clamps bounds', () => {
  assert.equal(interpolatePreviewScrollTop(1, SAMPLE_ANCHORS, 800), 0);
  assert.equal(interpolatePreviewScrollTop(5.5, SAMPLE_ANCHORS, 800), 100);
  assert.equal(interpolatePreviewScrollTop(20, SAMPLE_ANCHORS, 800), 400);
  assert.equal(interpolatePreviewScrollTop(30, SAMPLE_ANCHORS, 800), 600);
  assert.equal(interpolatePreviewScrollTop(100, SAMPLE_ANCHORS, 800), 600);
  assert.equal(interpolatePreviewScrollTop(20, SAMPLE_ANCHORS, 300), 300);
  assert.equal(interpolatePreviewScrollTop(5, [], 500), null);
});

test('interpolateEditorTopLine maps preview scroll offset back to source line cleanly', () => {
  assert.equal(interpolateEditorTopLine(0, SAMPLE_ANCHORS, 50), 1);
  assert.equal(interpolateEditorTopLine(100, SAMPLE_ANCHORS, 50), 6);
  assert.equal(interpolateEditorTopLine(400, SAMPLE_ANCHORS, 50), 20);
  assert.equal(interpolateEditorTopLine(999, SAMPLE_ANCHORS, 50), 30);
  assert.equal(interpolateEditorTopLine(100, [], 50), null);
});

test('shouldIgnoreScrollEcho suppresses opposite-pane programmatic scroll within lock window', () => {
  assert.equal(SCROLL_SYNC_LOCK_MS, 120);
  const lock = { source: 'editor' as const, until: 1000 };
  assert.equal(shouldIgnoreScrollEcho(lock, 'preview', 950), true);
  assert.equal(shouldIgnoreScrollEcho(lock, 'editor', 950), false);
  assert.equal(shouldIgnoreScrollEcho(lock, 'preview', 1001), false);
  assert.equal(shouldIgnoreScrollEcho(null, 'preview', 950), false);
});
