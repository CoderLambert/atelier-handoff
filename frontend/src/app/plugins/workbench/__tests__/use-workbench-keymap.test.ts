/**
 * @file 验证 matchWorkbenchShortcut 在 Markdown 编辑态下礼让 Cmd/Ctrl+B，并在非编辑态/Vim 阻塞态保持侧边栏切换。
 * @implementation 使用纯事件对象测试 matchWorkbenchShortcut，覆盖 inMarkdownEditor 放行与默认切换分支。
 * @updated 2026-12-30T08:58:00-08:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { matchWorkbenchShortcut } from '../use-workbench-keymap.js';

const baseEvent = {
  code: 'KeyB',
  key: 'b',
  altKey: false,
  ctrlKey: true,
  metaKey: false,
  shiftKey: false,
};

test('matchWorkbenchShortcut yields Ctrl/Cmd+B when focused in an active Markdown editor', () => {
  assert.equal(matchWorkbenchShortcut({ ...baseEvent, inMarkdownEditor: true }, 'workbench'), null);
  assert.equal(
    matchWorkbenchShortcut(
      { ...baseEvent, ctrlKey: false, metaKey: true, inMarkdownEditor: true },
      'workbench',
    ),
    null,
  );
});

test('matchWorkbenchShortcut still toggles sidebar on Ctrl/Cmd+B outside Markdown editing', () => {
  assert.equal(
    matchWorkbenchShortcut({ ...baseEvent, inMarkdownEditor: false }, 'workbench'),
    'toggle-sidebar',
  );
  assert.equal(matchWorkbenchShortcut(baseEvent, 'workbench'), 'toggle-sidebar');
});
