/**
 * @file 验证工作区通知统一通过 HostToastStore 派发并忽略空白消息。
 * @implementation 使用独立 HostToastStore 实例测试 pushWorkspaceNotice 的消息归一化、tone 传递与空白过滤。
 * @updated 2026-12-29T22:02:00-08:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { HostToastStore } from '@components/ui/toast-store';
import { pushWorkspaceNotice } from '../workspace-notice';

test('pushWorkspaceNotice routes non-empty messages to HostToastStore and ignores blanks', () => {
  const store = new HostToastStore();

  pushWorkspaceNotice('   ', 'error', store);
  assert.equal(store.getSnapshot().length, 0);

  pushWorkspaceNotice('Layout save failed', 'error', store);
  const items = store.getSnapshot();
  assert.equal(items.length, 1);
  assert.equal(items[0]?.message, 'Layout save failed');
  assert.equal(items[0]?.tone, 'error');

  store.clear();
});
