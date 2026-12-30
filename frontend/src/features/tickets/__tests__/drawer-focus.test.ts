/**
 * @file 验证抽屉打开聚焦与关闭焦点还原逻辑。
 * @implementation 测试正常挂载元素的焦点捕获与还原，以及已卸载元素（isConnected=false）的安全跳过。
 * @updated 2026-12-29T22:08:00-08:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { captureReturnFocus, focusDrawerSurface, restoreReturnFocus } from '../drawer-focus';

test('captures trigger focus, focuses drawer surface, and restores focus when connected', () => {
  let triggerFocused = 0;
  let drawerFocused = 0;
  const trigger = {
    isConnected: true,
    focus(opts?: { preventScroll?: boolean }) {
      assert.equal(opts?.preventScroll, true);
      triggerFocused += 1;
    },
  };
  const drawer = {
    isConnected: true,
    focus(opts?: { preventScroll?: boolean }) {
      assert.equal(opts?.preventScroll, true);
      drawerFocused += 1;
    },
  };

  const saved = captureReturnFocus(trigger);
  assert.equal(saved, trigger);
  focusDrawerSurface(drawer);
  assert.equal(drawerFocused, 1);

  assert.equal(restoreReturnFocus(saved), true);
  assert.equal(triggerFocused, 1);
});

test('skips restoring focus when trigger element is disconnected', () => {
  let focused = 0;
  const detached = {
    isConnected: false,
    focus() {
      focused += 1;
    },
  };

  assert.equal(restoreReturnFocus(detached), false);
  assert.equal(focused, 0);
});
