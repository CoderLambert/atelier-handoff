/**
 * @file 验证全局浮层滚动条的尺寸计算与自动显隐交互。
 * @implementation 覆盖紧凑 thumb 长度上限/下限、首尾对齐、滚动显隐定时回收与禁用容器跳过逻辑。
 * @updated 2026-12-13T21:36:00-08:00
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
} from './overlay-scrollbar';

test('computeOverlayThumbMetrics returns null when container is not scrollable', () => {
  assert.equal(computeOverlayThumbMetrics(0, 400, 400), null);
  assert.equal(computeOverlayThumbMetrics(0, 401, 400), null);
  assert.equal(computeOverlayThumbMetrics(0, 100, 20), null);
});

test('computeOverlayThumbMetrics caps tall thumbs and clamps very short thumbs', () => {
  // 浅溢出：原生 thumb 会高达 ~484px，紧凑算法应压低并封顶在 MAX_THUMB 以内
  const shallow = computeOverlayThumbMetrics(0, 1000, 700);
  assert.ok(shallow);
  assert.ok(shallow.length <= OVERLAY_SCROLLBAR_MAX_THUMB);
  assert.ok(shallow.length >= OVERLAY_SCROLLBAR_MIN_THUMB);
  assert.equal(shallow.offset, OVERLAY_SCROLLBAR_TRACK_INSET);

  // 极长内容：保持最小可点击长度
  const deep = computeOverlayThumbMetrics(15000, 50000, 700);
  assert.ok(deep);
  assert.equal(deep.length, OVERLAY_SCROLLBAR_MIN_THUMB);

  // 滚动到底部：thumb 末端严格贴合轨道底端
  const bottom = computeOverlayThumbMetrics(300, 1000, 700);
  assert.ok(bottom);
  assert.equal(bottom.offset + bottom.length, 700 - OVERLAY_SCROLLBAR_TRACK_INSET);

  // 小高度弹层：按轨道比例进一步收紧上限
  const popover = computeOverlayThumbMetrics(0, 400, 200);
  assert.ok(popover);
  assert.ok(popover.length <= Math.round((200 - OVERLAY_SCROLLBAR_TRACK_INSET * 2) * 0.28));
});

test('initializeOverlayScrollbar stays hidden when idle, shows on scroll, and auto-hides', async () => {
  const domWindow = new Window({ width: 1280, height: 800 });
  const prevWindow = globalThis.window;
  const prevDocument = globalThis.document;
  const prevHTMLElement = globalThis.HTMLElement;
  const prevHTMLSelectElement = globalThis.HTMLSelectElement;
  const prevCSS = globalThis.CSS;

  Object.assign(globalThis, {
    window: domWindow,
    document: domWindow.document,
    HTMLElement: domWindow.HTMLElement,
    HTMLSelectElement: domWindow.HTMLSelectElement,
    CSS: { supports: () => true },
  });

  let cleanup: (() => void) | null = null;
  try {
    cleanup = initializeOverlayScrollbar({ hideDelayMs: 60 });
    const thumbY = domWindow.document.querySelector(
      '.atelier-scrollbar-thumb-y',
    ) as HTMLElement | null;
    assert.ok(thumbY, 'vertical overlay thumb should be mounted');
    assert.equal(thumbY.getAttribute('data-visible'), 'false');

    const scroller = domWindow.document.createElement('div');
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

    assert.equal(thumbY.getAttribute('data-visible'), 'true');
    const renderedHeight = Number.parseFloat(thumbY.style.height);
    assert.ok(renderedHeight >= OVERLAY_SCROLLBAR_MIN_THUMB);
    assert.ok(renderedHeight <= OVERLAY_SCROLLBAR_MAX_THUMB);

    // 静止超过 hideDelayMs 后自动隐藏
    await new Promise((resolve) => setTimeout(resolve, 110));
    assert.equal(thumbY.getAttribute('data-visible'), 'false');

    // 显式标记隐藏的容器不触发浮层滚动条
    scroller.setAttribute('data-scrollbar-hidden', 'true');
    scroller.scrollTop = 240;
    scroller.dispatchEvent(new domWindow.Event('scroll'));
    assert.equal(thumbY.getAttribute('data-visible'), 'false');
  } finally {
    cleanup?.();
    Object.assign(globalThis, {
      window: prevWindow,
      document: prevDocument,
      HTMLElement: prevHTMLElement,
      HTMLSelectElement: prevHTMLSelectElement,
      CSS: prevCSS,
    });
    await domWindow.happyDOM.close();
  }
});
