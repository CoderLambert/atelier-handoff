/**
 * @file 验证 Code Explorer IDE 快捷键匹配（Cmd/Ctrl+Shift+F/O）与列表键盘导航（↑/↓/Home/End/Enter/Escape）纯逻辑。
 * @implementation 覆盖修饰键组合、IME 组合态/防重入过滤、空列表边界及环形上下导航状态迁移。
 * @updated 2026-12-22T15:52:00-08:00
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

test('isGoToLineShortcut recognizes Ctrl+G and ignores Cmd+G or extra modifiers', async () => {
  const { isGoToLineShortcut } = await import('./keyboard-navigation');
  assert.equal(
    isGoToLineShortcut({ metaKey: false, ctrlKey: true, shiftKey: false, altKey: false, key: 'g' }),
    true,
  );
  assert.equal(
    isGoToLineShortcut({ metaKey: false, ctrlKey: true, shiftKey: false, altKey: false, key: 'G' }),
    true,
  );
  assert.equal(
    isGoToLineShortcut({ metaKey: true, ctrlKey: false, shiftKey: false, altKey: false, key: 'g' }),
    false,
  );
  assert.equal(
    isGoToLineShortcut({ metaKey: false, ctrlKey: true, shiftKey: true, altKey: false, key: 'g' }),
    false,
  );
  assert.equal(
    isGoToLineShortcut({
      metaKey: false,
      ctrlKey: true,
      shiftKey: false,
      altKey: false,
      key: 'g',
      isComposing: true,
    }),
    false,
  );
});

test('parseQuickOpenQuery and rankQuickOpenSymbols support @symbol jump cleanly', async () => {
  const { parseQuickOpenQuery, rankQuickOpenSymbols } = await import('./quick-open-utils');
  assert.deepEqual(parseQuickOpenQuery('@'), { fileQuery: '', symbolQuery: '' });
  assert.deepEqual(parseQuickOpenQuery('  @calc  '), { fileQuery: '', symbolQuery: 'calc' });
  assert.deepEqual(parseQuickOpenQuery('src/app.ts:42'), { fileQuery: 'src/app.ts', line: 42 });

  const symbols = [
    { name: 'formatDate', kind: 'function' as const, line: 4, column: 17, depth: 0 },
    { name: 'calculateTotal', kind: 'function' as const, line: 12, column: 17, depth: 0 },
    { name: 'CartItem', kind: 'interface' as const, line: 1, column: 18, depth: 0 },
  ];

  // Empty symbol query preserves source line order
  const all = rankQuickOpenSymbols(symbols, '');
  assert.deepEqual(
    all.map((s) => s.symbol.name),
    ['formatDate', 'calculateTotal', 'CartItem'],
  );

  // Subsequence fuzzy match ranks and computes highlight indices
  const matched = rankQuickOpenSymbols(symbols, 'calcT');
  assert.equal(matched[0]?.symbol.name, 'calculateTotal');
  assert.ok((matched[0]?.matchedIndices.length ?? 0) === 5);
  assert.equal(
    matched.some((m) => m.symbol.name === 'formatDate'),
    false,
  );
});

test('i18n covers Quick Open @symbol / :line prompts and FileTree CRUD toasts', async () => {
  const { formatPluginMessage } = await import('./i18n');
  assert.match(formatPluginMessage('zh', 'quickOpen.symbolsShown', { count: 5 }), /5/);
  assert.match(formatPluginMessage('zh', 'quickOpen.symbolsNoFile'), /打开/);
  assert.match(
    formatPluginMessage('zh', 'quickOpen.goToLinePrompt', { path: 'src/a.ts' }),
    /src\/a\.ts/,
  );
  assert.match(formatPluginMessage('zh', 'explorer.toastRenamed', { name: 'b.ts' }), /b\.ts/);
  assert.match(formatPluginMessage('en', 'explorer.toastDeleted', { name: 'b.ts' }), /b\.ts/);
});

test('matchHistoryNavigationShortcut aligns with VS Code on Linux/Windows and macOS', async () => {
  const { matchHistoryNavigationShortcut, matchHistoryNavigationMouseButton } = await import(
    './keyboard-navigation'
  );

  // Linux / Windows: Alt+Left / Alt+Right
  assert.equal(
    matchHistoryNavigationShortcut(
      { metaKey: false, ctrlKey: false, shiftKey: false, altKey: true, key: 'ArrowLeft' },
      false,
    ),
    'back',
  );
  assert.equal(
    matchHistoryNavigationShortcut(
      { metaKey: false, ctrlKey: false, shiftKey: false, altKey: true, key: 'ArrowRight' },
      false,
    ),
    'forward',
  );
  // Ctrl+- ignored on Linux/Windows
  assert.equal(
    matchHistoryNavigationShortcut(
      { metaKey: false, ctrlKey: true, shiftKey: false, altKey: false, key: '-', code: 'Minus' },
      false,
    ),
    null,
  );

  // macOS: Ctrl+- / Ctrl+Shift+- (handles both '_' and '-' / code 'Minus')
  assert.equal(
    matchHistoryNavigationShortcut(
      { metaKey: false, ctrlKey: true, shiftKey: false, altKey: false, key: '-', code: 'Minus' },
      true,
    ),
    'back',
  );
  assert.equal(
    matchHistoryNavigationShortcut(
      { metaKey: false, ctrlKey: true, shiftKey: true, altKey: false, key: '_', code: 'Minus' },
      true,
    ),
    'forward',
  );
  assert.equal(
    matchHistoryNavigationShortcut(
      { metaKey: false, ctrlKey: true, shiftKey: true, altKey: false, key: '-' },
      true,
    ),
    'forward',
  );
  // Alt+Left/Right ignored on macOS (word movement)
  assert.equal(
    matchHistoryNavigationShortcut(
      { metaKey: false, ctrlKey: false, shiftKey: false, altKey: true, key: 'ArrowLeft' },
      true,
    ),
    null,
  );

  // Mouse side buttons 3/4
  assert.equal(matchHistoryNavigationMouseButton(3), 'back');
  assert.equal(matchHistoryNavigationMouseButton(4), 'forward');
  assert.equal(matchHistoryNavigationMouseButton(0), null);
  assert.equal(matchHistoryNavigationMouseButton(1), null);
  assert.equal(matchHistoryNavigationMouseButton(2), null);
});

test('openOrActivateTab assigns monotonically increasing global revealRequestId even across reopen and repeated jumps', async () => {
  const { EMPTY_EDITOR_TABS_STATE, openOrActivateTab, closeEditorTab, getEditorTab } = await import(
    './editor-tabs-store'
  );

  let state = openOrActivateTab(EMPTY_EDITOR_TABS_STATE, 'src/a.ts', 12, 4, {
    endLine: 12,
    endColumn: 10,
  });
  const firstId = getEditorTab(state, 'src/a.ts')?.revealTarget?.requestId ?? 0;
  assert.ok(firstId > 0);
  assert.deepEqual(getEditorTab(state, 'src/a.ts')?.revealTarget, {
    path: 'src/a.ts',
    line: 12,
    column: 4,
    endLine: 12,
    endColumn: 10,
    requestId: firstId,
  });

  // Repeated same-file jump to identical line/col increments requestId
  state = openOrActivateTab(state, 'src/a.ts', 12, 4);
  const secondId = getEditorTab(state, 'src/a.ts')?.revealTarget?.requestId ?? 0;
  assert.ok(secondId > firstId);

  // Closing and reopening tab still yields strictly higher requestId
  state = closeEditorTab(state, 'src/a.ts');
  state = openOrActivateTab(state, 'src/a.ts', 12, 4);
  const thirdId = getEditorTab(state, 'src/a.ts')?.revealTarget?.requestId ?? 0;
  assert.ok(thirdId > secondId);
});

test('i18n covers editor navigation back/forward tooltips and deleted target toast', async () => {
  const { formatPluginMessage } = await import('./i18n');
  assert.match(
    formatPluginMessage('zh', 'editor.navBackWithTarget', { target: 'app.ts:42' }),
    /app\.ts:42/,
  );
  assert.match(
    formatPluginMessage('en', 'editor.navForwardWithTarget', { target: 'app.ts:42' }),
    /app\.ts:42/,
  );
  assert.match(
    formatPluginMessage('zh', 'editor.navTargetDeleted', { name: 'gone.ts' }),
    /gone\.ts/,
  );
  assert.match(
    formatPluginMessage('en', 'editor.navTargetDeleted', { name: 'gone.ts' }),
    /gone\.ts/,
  );
});
