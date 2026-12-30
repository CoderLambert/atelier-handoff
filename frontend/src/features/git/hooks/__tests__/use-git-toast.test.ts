/**
 * @file 验证 Git 通知通过单一宿主 HostToastStore 派发。
 * @implementation 断言 success 自动消失与 error 携带 stderr 详情时均写入宿主 store 并标记 builtin.git 来源。
 * @updated 2026-12-29T21:53:00-08:00
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { HostToastStore } from '@components/ui/toast-store';
import { pushGitToast } from '../use-git-toast';

test('pushGitToast routes success and error+stderr into HostToastStore', () => {
  const store = new HostToastStore();
  const dismissSuccess = pushGitToast('Pushed to origin/main', 'success', undefined, store);
  assert.equal(store.getSnapshot().length, 1);
  assert.equal(store.getSnapshot()[0]?.tone, 'success');
  assert.equal(store.getSnapshot()[0]?.sourcePluginId, 'builtin.git');
  assert.equal(store.getActiveTimerCount(), 1);
  dismissSuccess();

  pushGitToast('Rebase failed', 'error', 'CONFLICT (content): merge conflict', store);
  assert.equal(store.getSnapshot().length, 1);
  assert.equal(store.getSnapshot()[0]?.tone, 'error');
  assert.equal(store.getSnapshot()[0]?.detail, 'CONFLICT (content): merge conflict');
  assert.equal(store.getActiveTimerCount(), 0);
  store.clear();
});
