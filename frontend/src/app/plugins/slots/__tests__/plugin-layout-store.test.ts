/**
 * @file 测试插件布局 Store 的订阅分发异常隔离与状态更新一致性。
 * @implementation 验证单个订阅回调抛出异常时不会阻断后续订阅者收到最新快照，且 Store 状态正常提交。
 * @updated 2026-12-26T02:18:00-06:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { pluginLayoutStore } from '../plugin-layout-store';

test('pluginLayoutStore isolates throwing subscribers so later listeners still run', () => {
  const originalError = console.error;
  const logged: unknown[] = [];
  console.error = (...args: unknown[]) => {
    logged.push(args);
  };

  let secondListenerCalls = 0;
  let observedOpen: boolean | undefined;

  const unsubscribeFirst = pluginLayoutStore.subscribe(() => {
    throw new Error('simulated subscriber failure');
  });
  const unsubscribeSecond = pluginLayoutStore.subscribe(() => {
    secondListenerCalls += 1;
    observedOpen = pluginLayoutStore.getSnapshot().bottomDrawerOpen;
  });

  try {
    const initialOpen = pluginLayoutStore.getSnapshot().bottomDrawerOpen;
    pluginLayoutStore.toggleBottomDrawer('test-drawer-key');
    assert.equal(secondListenerCalls, 1);
    assert.equal(observedOpen, !initialOpen);
    assert.equal(logged.length, 1);

    // Restore state
    pluginLayoutStore.closeBottomDrawer();
  } finally {
    unsubscribeFirst();
    unsubscribeSecond();
    console.error = originalError;
  }
});
