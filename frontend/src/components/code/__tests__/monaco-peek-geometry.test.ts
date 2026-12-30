/**
 * @file Monaco 内联 Peek 卡片几何尺寸与对称留白计算单测。
 * @implementation 覆盖超宽屏 1160px 封顶居中、常规视口 24px 对称留白及窄视口防溢出退化边界。
 * @updated 2026-12-23T09:04:00-08:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { computePeekWidgetGeometry, DEFAULT_PEEK_VIEW_LAYOUT } from '../monaco-peek-geometry';

test('computePeekWidgetGeometry caps card width at 1160px and centers symmetrically on ultrawide editors', () => {
  const geom = computePeekWidgetGeometry({
    width: 1600,
    contentLeft: 62,
    minimapWidth: 0,
    minimapLeft: 0,
    verticalScrollbarWidth: 14,
  });

  // availWidth = 1586, cardWidth = 1160 -> centeredLeft = (1586 - 1160) / 2 = 213
  assert.equal(geom.width, 1160);
  assert.equal(geom.left, 213);
  assert.equal(geom.left + geom.width + 213, 1586);
});

test('computePeekWidgetGeometry leaves symmetric 24px margins on standard desktop editors', () => {
  const geom = computePeekWidgetGeometry({
    width: 1120,
    contentLeft: 56,
    minimapWidth: 0,
    minimapLeft: 0,
    verticalScrollbarWidth: 14,
  });

  // availWidth = 1106, margin = 24 -> cardWidth = 1058, left = 24
  assert.equal(geom.width, 1058);
  assert.equal(geom.left, 24);
  assert.equal(geom.left + geom.width + 24, 1106);
});

test('computePeekWidgetGeometry gracefully degrades on very narrow viewports', () => {
  const geom = computePeekWidgetGeometry({
    width: 380,
    contentLeft: 40,
    minimapWidth: 0,
    minimapLeft: 0,
    verticalScrollbarWidth: 10,
  });

  assert.equal(geom.width, 370);
  assert.equal(geom.left, 0);
  assert.equal(DEFAULT_PEEK_VIEW_LAYOUT.ratio, 0.62);
  assert.equal(DEFAULT_PEEK_VIEW_LAYOUT.heightInLines, 18);
});
