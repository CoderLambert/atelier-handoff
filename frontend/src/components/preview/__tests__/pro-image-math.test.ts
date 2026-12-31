/**
 * @file 专业图片预览缩放与居中计算单测。
 * @implementation 验证普通图片缩放范围、紧凑对比自适应、旋转、光标锚点与像素化渲染。
 * @updated 2026-12-31T22:35:00+08:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  clampImageZoom,
  computeCursorAnchoredScroll,
  computeFitZoom,
  normalizeRotation,
  shouldUsePixelatedRendering,
} from '../pro-image-math';

test('clampImageZoom enforces 0.1 to 16 bounds and rejects non-finite values', () => {
  assert.equal(clampImageZoom(0.01), 0.1);
  assert.equal(clampImageZoom(25), 16);
  assert.equal(clampImageZoom(1.5), 1.5);
  assert.equal(clampImageZoom(Number.NaN), 1);
});

test('computeFitZoom fits rotated and unrotated images inside viewport with padding', () => {
  const fit = computeFitZoom({
    naturalWidth: 2000,
    naturalHeight: 1000,
    viewportWidth: 1040,
    viewportHeight: 640,
    rotation: 0,
    padding: 40,
  });
  assert.ok(Math.abs(fit - 0.5) < 0.001, `expected ~0.5, got ${fit}`);

  // When rotated 90 degrees, effective width is 1000 and height is 2000 -> 600 / 2000 = 0.3
  const fitRotated = computeFitZoom({
    naturalWidth: 2000,
    naturalHeight: 1000,
    viewportWidth: 1040,
    viewportHeight: 640,
    rotation: 90,
    padding: 40,
  });
  assert.ok(Math.abs(fitRotated - 0.3) < 0.001, `expected ~0.3, got ${fitRotated}`);

  // Small image does not upscale past 100% by default
  const smallFit = computeFitZoom({
    naturalWidth: 200,
    naturalHeight: 120,
    viewportWidth: 1000,
    viewportHeight: 600,
    rotation: 0,
  });
  assert.equal(smallFit, 1);
});

test('compact comparison fits a large image even below the normal 10% zoom floor', () => {
  const zoom = computeFitZoom({
    naturalWidth: 3360,
    naturalHeight: 2100,
    viewportWidth: 128,
    viewportHeight: 300,
    rotation: 0,
    padding: 48,
    minimumZoom: 0,
  });
  assert.ok(zoom > 0 && zoom * 3360 + 48 <= 128);
});

test('computeCursorAnchoredScroll keeps the content point under cursor stationary on zoom', () => {
  // Viewport point (200, 150) at scroll (100, 50) -> content point (300, 200) at zoom 1.0
  // Doubling zoom to 2.0 moves content point to (600, 400), so scroll should become (400, 250).
  const next = computeCursorAnchoredScroll({
    scrollLeft: 100,
    scrollTop: 50,
    pointerOffsetX: 200,
    pointerOffsetY: 150,
    prevZoom: 1,
    nextZoom: 2,
  });
  assert.equal(next.scrollLeft, 400);
  assert.equal(next.scrollTop, 250);
});

test('normalizeRotation wraps negative and overflow angles into 0/90/180/270 and enables pixelated above 3x', () => {
  assert.equal(normalizeRotation(-90), 270);
  assert.equal(normalizeRotation(450), 90);
  assert.equal(normalizeRotation(360), 0);
  assert.equal(shouldUsePixelatedRendering(2.5), false);
  assert.equal(shouldUsePixelatedRendering(3.0), true);
});

test('computeFitZoom and computeCursorAnchoredScroll handle degenerate dimensions safely', () => {
  assert.equal(
    computeFitZoom({
      naturalWidth: 0,
      naturalHeight: 100,
      viewportWidth: 500,
      viewportHeight: 400,
      rotation: 0,
    }),
    1,
  );
  assert.equal(
    computeFitZoom({
      naturalWidth: 400,
      naturalHeight: 300,
      viewportWidth: 16,
      viewportHeight: 16,
      rotation: 0,
      padding: 32,
    }),
    1,
  );
  assert.deepEqual(
    computeCursorAnchoredScroll({
      prevZoom: 0,
      nextZoom: 2,
      pointerOffsetX: 100,
      pointerOffsetY: 50,
      scrollLeft: 20,
      scrollTop: 10,
    }),
    { scrollLeft: 20, scrollTop: 10 },
  );
  assert.deepEqual(
    computeCursorAnchoredScroll({
      prevZoom: 2,
      nextZoom: 0.5,
      pointerOffsetX: 200,
      pointerOffsetY: 200,
      scrollLeft: 0,
      scrollTop: 0,
    }),
    { scrollLeft: 0, scrollTop: 0 },
  );
});
