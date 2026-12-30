/**
 * @file 校验工作台三栏软折叠状态机的各断点流转与手动覆盖行为。
 * @implementation 覆盖 >=1680px、1280-1679px 自动软折叠与恢复、用户手动展开覆盖及 <1280px 窄屏边界。
 * @updated 2026-12-14T22:50:00-08:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  INITIAL_SOFT_COLLAPSE_STATE,
  resolveEffectiveLeftCollapsed,
  transitionSoftCollapse,
} from '../use-soft-collapse';

test('auto-collapses sidebar in 1280-1679px when right panel opens and restores when closed', () => {
  let state = INITIAL_SOFT_COLLAPSE_STATE;
  const persistedCollapsed = false;

  // Opening docked right panel at 1440px triggers ephemeral soft-collapse
  state = transitionSoftCollapse(state, {
    width: 1440,
    viewIsChat: true,
    persistedCollapsed,
    rightDockedOpen: true,
  });
  assert.equal(state.autoCollapsedByPanel, true);
  assert.equal(resolveEffectiveLeftCollapsed(persistedCollapsed, state), true);

  // Closing right panel restores sidebar automatically
  state = transitionSoftCollapse(state, {
    width: 1440,
    viewIsChat: true,
    persistedCollapsed,
    rightDockedOpen: false,
  });
  assert.equal(state.autoCollapsedByPanel, false);
  assert.equal(resolveEffectiveLeftCollapsed(persistedCollapsed, state), false);
});

test('preserves three-pane layout at >= 1680px and restores when widening from medium', () => {
  const collapsed = transitionSoftCollapse(INITIAL_SOFT_COLLAPSE_STATE, {
    width: 1440,
    viewIsChat: true,
    persistedCollapsed: false,
    rightDockedOpen: true,
  });
  assert.equal(collapsed.autoCollapsedByPanel, true);

  const widened = transitionSoftCollapse(collapsed, {
    width: 1680,
    viewIsChat: true,
    persistedCollapsed: false,
    rightDockedOpen: true,
  });
  assert.equal(widened.autoCollapsedByPanel, false);
  assert.equal(resolveEffectiveLeftCollapsed(false, widened), false);
});

test('respects manual user override while right panel remains open and resets after close', () => {
  const overridden = { autoCollapsedByPanel: false, userOverridden: true };

  // Stays open while right panel stays open
  const stillOpen = transitionSoftCollapse(overridden, {
    width: 1366,
    viewIsChat: true,
    persistedCollapsed: false,
    rightDockedOpen: true,
  });
  assert.equal(stillOpen.autoCollapsedByPanel, false);
  assert.equal(stillOpen.userOverridden, true);

  // Closing right panel clears override so next open soft-collapses again
  const reset = transitionSoftCollapse(stillOpen, {
    width: 1366,
    viewIsChat: true,
    persistedCollapsed: false,
    rightDockedOpen: false,
  });
  assert.deepEqual(reset, INITIAL_SOFT_COLLAPSE_STATE);
});

test('soft-collapses on 768-1279px narrow desktop widths and skips when already persisted collapsed', () => {
  const alreadyCollapsed = transitionSoftCollapse(INITIAL_SOFT_COLLAPSE_STATE, {
    width: 1440,
    viewIsChat: true,
    persistedCollapsed: true,
    rightDockedOpen: true,
  });
  assert.equal(alreadyCollapsed.autoCollapsedByPanel, false);

  const narrowDesktop = transitionSoftCollapse(INITIAL_SOFT_COLLAPSE_STATE, {
    width: 1024,
    viewIsChat: true,
    persistedCollapsed: false,
    rightDockedOpen: true,
  });
  assert.equal(narrowDesktop.autoCollapsedByPanel, true);
  assert.equal(resolveEffectiveLeftCollapsed(false, narrowDesktop), true);
});
