/**
 * @file 验证全局浮层滚动条的尺寸计算、边界过滤与拖拽交互。
 * @implementation 覆盖紧凑 thumb 长度上限/下限、裁切视口 maxScroll 计算、滚动显隐、拖拽与外部松手回收以及输入框/hidden 容器跳过逻辑。
 * @updated 2026-12-13T22:04:00-08:00
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Window } from 'happy-dom';
import {
  OVERLAY_SCROLLBAR_MAX_THUMB,
  OVERLAY_SCROLLBAR_MIN_THUMB,
  OVERLAY_SCROLLBAR_TRACK_INSET,
  computeOverlayThumbMetrics,
  initializeOverlayScrollbar,
} from '../overlay-scrollbar';

test('computeOverlayThumbMetrics returns null when container is not scrollable', () => {
  assert.equal(computeOverlayThumbMetrics(0, 400, 400), null);
  assert.equal(computeOverlayThumbMetrics(0, 401, 400), null);
  assert.equal(computeOverlayThumbMetrics(0, 100, 20), null);
});

test('computeOverlayThumbMetrics caps tall thumbs, clamps short thumbs, and separates clipped trackSize', () => {
  const shallow = computeOverlayThumbMetrics(0, 1000, 700);
  assert.ok(shallow);
  assert.ok(shallow.length <= OVERLAY_SCROLLBAR_MAX_THUMB);
  assert.ok(shallow.length >= OVERLAY_SCROLLBAR_MIN_THUMB);
  assert.equal(shallow.offset, OVERLAY_SCROLLBAR_TRACK_INSET);

  const deep = computeOverlayThumbMetrics(15000, 50000, 700);
  assert.ok(deep);
  assert.equal(deep.length, OVERLAY_SCROLLBAR_MIN_THUMB);

  const bottom = computeOverlayThumbMetrics(300, 1000, 700);
  assert.ok(bottom);
  assert.equal(bottom.offset + bottom.length, 700 - OVERLAY_SCROLLBAR_TRACK_INSET);

  // 容器真实高度 700（maxScroll=300），但视口裁切后可见高度为 500：滚到 300 应贴合可见轨道底端
  const clipped = computeOverlayThumbMetrics(300, 1000, 700, 500);
  assert.ok(clipped);
  assert.equal(clipped.maxScroll, 300);
  assert.equal(clipped.offset + clipped.length, 500 - OVERLAY_SCROLLBAR_TRACK_INSET);
});

test('initializeOverlayScrollbar handles scroll show/hide, drag release, input skip, and overflow:hidden skip', async () => {
  const domWindow = new Window({ width: 1280, height: 800 });
  const prevGlobals = {
    window: globalThis.window,
    document: globalThis.document,
    HTMLElement: globalThis.HTMLElement,
    HTMLInputElement: globalThis.HTMLInputElement,
    HTMLSelectElement: globalThis.HTMLSelectElement,
    CSS: globalThis.CSS,
  };

  Object.assign(globalThis, {
    window: domWindow,
    document: domWindow.document,
    HTMLElement: domWindow.HTMLElement,
    HTMLInputElement: domWindow.HTMLInputElement,
    HTMLSelectElement: domWindow.HTMLSelectElement,
    CSS: { supports: () => true },
  });

  const flushFrame = () => new Promise((resolve) => setTimeout(resolve, 25));

  let cleanup: (() => void) | null = null;
  try {
    cleanup = initializeOverlayScrollbar({ hideDelayMs: 60 });
    const thumbY = domWindow.document.querySelector(
      '.atelier-scrollbar-thumb-y',
    ) as HTMLElement | null;
    const thumbX = domWindow.document.querySelector(
      '.atelier-scrollbar-thumb-x',
    ) as HTMLElement | null;
    assert.ok(thumbY && thumbX);
    assert.equal(thumbY.getAttribute('data-visible'), 'false');

    // 1. 单行 input 不应触发浮层滚动条
    const input = domWindow.document.createElement('input');
    domWindow.document.body.appendChild(input);
    input.dispatchEvent(new domWindow.Event('scroll'));
    await flushFrame();
    assert.equal(thumbX.getAttribute('data-visible'), 'false');

    // 2. overflow: hidden 容器不应触发浮层滚动条
    const hiddenBox = domWindow.document.createElement('div');
    hiddenBox.style.overflowY = 'hidden';
    domWindow.document.body.appendChild(hiddenBox);
    Object.defineProperties(hiddenBox, {
      scrollHeight: { value: 1200, configurable: true },
      clientHeight: { value: 600, configurable: true },
    });
    hiddenBox.getBoundingClientRect = () => new domWindow.DOMRect(0, 0, 400, 600);
    hiddenBox.scrollTop = 100;
    hiddenBox.dispatchEvent(new domWindow.Event('scroll'));
    await flushFrame();
    assert.equal(thumbY.getAttribute('data-visible'), 'false');

    // 3. 正常可滚动容器：滚动显现、拖拽更新 scrollTop、在外部松手后自动隐藏
    const scroller = domWindow.document.createElement('div');
    scroller.style.overflowY = 'auto';
    domWindow.document.body.appendChild(scroller);
    Object.defineProperties(scroller, {
      scrollHeight: { value: 1200, configurable: true },
      clientHeight: { value: 600, configurable: true },
      scrollWidth: { value: 400, configurable: true },
      clientWidth: { value: 400, configurable: true },
      clientTop: { value: 0, configurable: true },
      clientLeft: { value: 0, configurable: true },
    });
    scroller.getBoundingClientRect = () => new domWindow.DOMRect(100, 50, 400, 600);

    scroller.scrollTop = 120;
    scroller.dispatchEvent(new domWindow.Event('scroll'));
    await flushFrame();
    assert.equal(thumbY.getAttribute('data-visible'), 'true');
    const renderedHeight = Number.parseFloat(thumbY.style.height);
    assert.ok(renderedHeight >= OVERLAY_SCROLLBAR_MIN_THUMB);
    assert.ok(renderedHeight <= OVERLAY_SCROLLBAR_MAX_THUMB);

    // 模拟悬停 -> 按下 -> 拖到底部 -> 在 thumb 外部松手
    thumbY.getBoundingClientRect = () => new domWindow.DOMRect(488, 100, 12, renderedHeight);
    const dispatchPointer = (
      type: string,
      init?: ConstructorParameters<typeof domWindow.PointerEvent>[1],
    ) => {
      thumbY.dispatchEvent(new domWindow.PointerEvent(type, init) as unknown as Event);
    };
    dispatchPointer('pointerenter');
    dispatchPointer('pointerdown', { button: 0, pointerId: 1, clientY: 120 });
    assert.equal(thumbY.getAttribute('data-dragging'), 'true');
    dispatchPointer('pointermove', { button: 0, pointerId: 1, clientY: 320 });
    assert.ok(scroller.scrollTop > 120, 'dragging thumb should advance scrollTop');
    dispatchPointer('pointerup', { button: 0, pointerId: 1, clientX: 10, clientY: 10 });
    assert.equal(thumbY.getAttribute('data-dragging'), 'false');

    // 松手坐标在 thumb 外部，超过 hideDelayMs 后应自动隐藏（hovered 不卡死）
    await new Promise((resolve) => setTimeout(resolve, 110));
    assert.equal(thumbY.getAttribute('data-visible'), 'false');
  } finally {
    cleanup?.();
    Object.assign(globalThis, prevGlobals);
    await domWindow.happyDOM.close();
  }
});
