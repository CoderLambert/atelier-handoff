/**
 * @file Monaco 内联 Peek 卡片几何尺寸与留白计算单测。
 * @implementation 覆盖宽屏最大宽度封顶、中等视口左右留白及窄视口防溢出退化边界。
 * @updated 2026-12-23T08:59:00-08:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { computePeekWidgetGeometry, DEFAULT_PEEK_VIEW_LAYOUT } from './monaco-peek-geometry';

test('computePeekWidgetGeometry caps card width and leaves comfortable breathing room on wide editors', () => {
  const geom = computePeekWidgetGeometry({
    width: 1440,
    contentLeft: 62,
    minimapWidth: 0,
    minimapLeft: 0,
    verticalScrollbarWidth: 14,
  });

  assert.equal(geom.width, 860);
  assert.ok(geom.left >= 28 && geom.left <= 48, `expected left in [28, 48], got ${geom.left}`);
  assert.ok(geom.left + geom.width <= 1440 - 14 - 28);
});

test('computePeekWidgetGeometry keeps inset margins on medium editors without overflowing', () => {
  const geom = computePeekWidgetGeometry({
    width: 800,
    contentLeft: 56,
    minimapWidth: 0,
    minimapLeft: 0,
    verticalScrollbarWidth: 14,
  });

  // availWidth = 786, margin = 28 -> usable = 730 (< 860)
  assert.equal(geom.width, 730);
  assert.equal(geom.left, 28);
  assert.equal(geom.left + geom.width + 28, 786);
});

test('computePeekWidgetGeometry gracefully degrades on very narrow viewports', () => {
  const geom = computePeekWidgetGeometry({
    width: 320,
    contentLeft: 40,
    minimapWidth: 0,
    minimapLeft: 0,
    verticalScrollbarWidth: 10,
  });

  assert.equal(geom.width, 310);
  assert.equal(geom.left, 0);
  assert.ok(DEFAULT_PEEK_VIEW_LAYOUT.ratio < 0.6);
});
