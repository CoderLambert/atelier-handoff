/**
 * @file 测试提交行内分支/标签胶囊排序、去重与溢出截断逻辑。
 * @implementation 验证 HEAD/Tag/本地/远端优先级排序、origin/HEAD 忽略与同提交本地/远端同名折叠。
 * @updated 2026-12-30T04:38:00-08:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { selectVisibleCommitRefs } from '../commit-ref-badges';

test('selectVisibleCommitRefs prioritizes HEAD and tags and collapses matching origin remotes', () => {
  const result = selectVisibleCommitRefs([
    { kind: 'remote', name: 'origin/main' },
    { kind: 'remote', name: 'origin/HEAD' },
    { kind: 'tag', name: 'v0.2.0-git-workbench' },
    { kind: 'head', name: 'main' },
    { kind: 'remote', name: 'origin/feat/demo' },
  ]);

  assert.deepEqual(result.visible, [
    { kind: 'head', name: 'main' },
    { kind: 'tag', name: 'v0.2.0-git-workbench' },
  ]);
  assert.equal(result.overflowCount, 1);
});

test('selectVisibleCommitRefs handles empty or undefined refs', () => {
  assert.deepEqual(selectVisibleCommitRefs(undefined), { visible: [], overflowCount: 0 });
  assert.deepEqual(selectVisibleCommitRefs([]), { visible: [], overflowCount: 0 });
});
