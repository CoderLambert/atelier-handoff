/**
 * @file 验证 Code Explorer IDE 快捷键匹配（Cmd/Ctrl+Shift+F/O）与列表键盘导航（↑/↓/Home/End/Enter/Escape）纯逻辑。
 * @implementation 覆盖修饰键组合、IME 组合态/防重入过滤、空列表边界及环形上下导航状态迁移。
 * @updated 2026-12-22T13:28:00-08:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { matchIdeShortcut, resolveListNavigationKey } from './keyboard-navigation';

test('matchIdeShortcut recognizes Cmd/Ctrl+Shift+F and Cmd/Ctrl+Shift+O and ignores invalid modifiers', () => {
  assert.equal(
    matchIdeShortcut({ metaKey: true, ctrlKey: false, shiftKey: true, altKey: false, key: 'F' }),
    'focus-search',
  );
  assert.equal(
    matchIdeShortcut({ metaKey: false, ctrlKey: true, shiftKey: true, altKey: false, key: 'f' }),
    'focus-search',
  );
  assert.equal(
    matchIdeShortcut({ metaKey: true, ctrlKey: false, shiftKey: true, altKey: false, key: 'O' }),
    'focus-outline',
  );
  assert.equal(
    matchIdeShortcut({ metaKey: false, ctrlKey: true, shiftKey: true, altKey: false, key: 'o' }),
    'focus-outline',
  );

  // Without Shift -> should not steal Monaco Cmd+F or browser Cmd+O
  assert.equal(
    matchIdeShortcut({ metaKey: true, ctrlKey: false, shiftKey: false, altKey: false, key: 'f' }),
    null,
  );
  assert.equal(
    matchIdeShortcut({ metaKey: true, ctrlKey: false, shiftKey: false, altKey: false, key: 'o' }),
    null,
  );
  // With Alt -> ignored
  assert.equal(
    matchIdeShortcut({ metaKey: true, ctrlKey: false, shiftKey: true, altKey: true, key: 'F' }),
    null,
  );
  // Composing / repeat / defaultPrevented -> ignored
  assert.equal(
    matchIdeShortcut({
      metaKey: true,
      ctrlKey: false,
      shiftKey: true,
      altKey: false,
      key: 'F',
      isComposing: true,
    }),
    null,
  );
  assert.equal(
    matchIdeShortcut({
      metaKey: true,
      ctrlKey: false,
      shiftKey: true,
      altKey: false,
      key: 'O',
      repeat: true,
    }),
    null,
  );
  assert.equal(
    matchIdeShortcut({
      metaKey: true,
      ctrlKey: false,
      shiftKey: true,
      altKey: false,
      key: 'F',
      defaultPrevented: true,
    }),
    null,
  );
});

test('resolveListNavigationKey handles ArrowDown, ArrowUp wrap-around, Home, End, Enter, Escape and empty list', () => {
  // Empty list
  assert.deepEqual(resolveListNavigationKey('ArrowDown', 0, 0), { action: 'none', nextIndex: -1 });
  assert.deepEqual(resolveListNavigationKey('Enter', 0, 0), { action: 'none', nextIndex: -1 });
  assert.deepEqual(resolveListNavigationKey('Escape', 0, 0), { action: 'escape', nextIndex: -1 });

  // Starting from unselected (-1)
  assert.deepEqual(resolveListNavigationKey('ArrowDown', -1, 3), { action: 'move', nextIndex: 0 });
  assert.deepEqual(resolveListNavigationKey('ArrowUp', -1, 3), { action: 'move', nextIndex: 2 });
  assert.deepEqual(resolveListNavigationKey('Enter', -1, 3), { action: 'none', nextIndex: -1 });

  // Normal navigation with wrap-around
  assert.deepEqual(resolveListNavigationKey('ArrowDown', 0, 3), { action: 'move', nextIndex: 1 });
  assert.deepEqual(resolveListNavigationKey('ArrowDown', 2, 3), { action: 'move', nextIndex: 0 });
  assert.deepEqual(resolveListNavigationKey('ArrowUp', 0, 3), { action: 'move', nextIndex: 2 });
  assert.deepEqual(resolveListNavigationKey('ArrowUp', 2, 3), { action: 'move', nextIndex: 1 });
  assert.deepEqual(resolveListNavigationKey('Home', 2, 3), { action: 'move', nextIndex: 0 });
  assert.deepEqual(resolveListNavigationKey('End', 0, 3), { action: 'move', nextIndex: 2 });
  assert.deepEqual(resolveListNavigationKey('Enter', 1, 3), { action: 'select', nextIndex: 1 });
  assert.deepEqual(resolveListNavigationKey('Escape', 1, 3), { action: 'escape', nextIndex: 1 });
  assert.deepEqual(resolveListNavigationKey('a', 1, 3), { action: 'none', nextIndex: 1 });
});

test('matchIdeShortcut recognizes Cmd/Ctrl+Shift+H as focus-replace and ignores Cmd+H without Shift', () => {
  assert.equal(
    matchIdeShortcut({ metaKey: true, ctrlKey: false, shiftKey: true, altKey: false, key: 'H' }),
    'focus-replace',
  );
  assert.equal(
    matchIdeShortcut({ metaKey: false, ctrlKey: true, shiftKey: true, altKey: false, key: 'h' }),
    'focus-replace',
  );
  assert.equal(
    matchIdeShortcut({ metaKey: true, ctrlKey: false, shiftKey: false, altKey: false, key: 'h' }),
    null,
  );
});

test('i18n covers WorkspaceSearch summary/replace and FileTree context menu/dialog strings in zh-CN and en-US', async () => {
  const { formatPluginMessage } = await import('./i18n');
  const zhSummary = formatPluginMessage('zh', 'search.summary', {
    matches: 3,
    files: 2,
    scanned: 10,
  });
  assert.match(zhSummary, /3/);
  assert.match(zhSummary, /2/);
  assert.match(zhSummary, /10/);
  assert.match(zhSummary, /匹配/);

  const zhInclude = formatPluginMessage('zh', 'search.filesToInclude');
  assert.equal(zhInclude, '包含的文件');

  const zhMenuNewFile = formatPluginMessage('zh', 'explorer.menuNewFile');
  assert.equal(zhMenuNewFile, '新建文件...');

  const enMenuCopy = formatPluginMessage('en', 'explorer.menuCopyRelativePath');
  assert.equal(enMenuCopy, 'Copy Relative Path');
});
