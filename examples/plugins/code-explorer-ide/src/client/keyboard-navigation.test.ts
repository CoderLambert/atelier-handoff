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
  const { matchHistoryNavigationShortcut, matchHistoryNavigationMouseButton } =
    await import('./keyboard-navigation');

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
  const { EMPTY_EDITOR_TABS_STATE, openOrActivateTab, closeEditorTab, getEditorTab } =
    await import('./editor-tabs-store');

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

test('matchEditorTabShortcut matches Close Tab, Reopen Closed Tab, Cycle Tab, Tab Index, Save All, and Add to Chat across macOS and Linux/Windows', async () => {
  const { matchEditorTabShortcut } = await import('./keyboard-navigation');

  // Close active tab: Cmd+W (mac), Ctrl+W (non-mac), Alt+W (Web fallback, including macOS Option+W producing '∑')
  assert.deepEqual(
    matchEditorTabShortcut(
      { metaKey: true, ctrlKey: false, shiftKey: false, altKey: false, key: 'w', code: 'KeyW' },
      true,
    ),
    { type: 'close-active-tab' },
  );
  assert.deepEqual(
    matchEditorTabShortcut(
      { metaKey: false, ctrlKey: true, shiftKey: false, altKey: false, key: 'w', code: 'KeyW' },
      false,
    ),
    { type: 'close-active-tab' },
  );
  assert.deepEqual(
    matchEditorTabShortcut(
      { metaKey: false, ctrlKey: false, shiftKey: false, altKey: true, key: '∑', code: 'KeyW' },
      true,
    ),
    { type: 'close-active-tab' },
  );
  // Ctrl+W on macOS should NOT close tab
  assert.equal(
    matchEditorTabShortcut(
      { metaKey: false, ctrlKey: true, shiftKey: false, altKey: false, key: 'w', code: 'KeyW' },
      true,
    ),
    null,
  );

  // Reopen last closed tab: Cmd+Shift+T (mac), Ctrl+Shift+T (non-mac), Alt+Shift+T (Web fallback)
  assert.deepEqual(
    matchEditorTabShortcut(
      { metaKey: true, ctrlKey: false, shiftKey: true, altKey: false, key: 'T', code: 'KeyT' },
      true,
    ),
    { type: 'reopen-closed-tab' },
  );
  assert.deepEqual(
    matchEditorTabShortcut(
      { metaKey: false, ctrlKey: true, shiftKey: true, altKey: false, key: 'T', code: 'KeyT' },
      false,
    ),
    { type: 'reopen-closed-tab' },
  );
  assert.deepEqual(
    matchEditorTabShortcut(
      { metaKey: false, ctrlKey: false, shiftKey: true, altKey: true, key: 'ˇ', code: 'KeyT' },
      true,
    ),
    { type: 'reopen-closed-tab' },
  );

  // Cycle tab: Ctrl+Tab / Ctrl+Shift+Tab on all platforms
  assert.deepEqual(
    matchEditorTabShortcut(
      { metaKey: false, ctrlKey: true, shiftKey: false, altKey: false, key: 'Tab', code: 'Tab' },
      true,
    ),
    { type: 'cycle-tab', direction: 'next' },
  );
  assert.deepEqual(
    matchEditorTabShortcut(
      { metaKey: false, ctrlKey: true, shiftKey: true, altKey: false, key: 'Tab', code: 'Tab' },
      false,
    ),
    { type: 'cycle-tab', direction: 'prev' },
  );

  // Activate tab by index: Alt+1..9 (handles macOS Option+Digit symbol keys via event.code)
  assert.deepEqual(
    matchEditorTabShortcut(
      { metaKey: false, ctrlKey: false, shiftKey: false, altKey: true, key: '¡', code: 'Digit1' },
      true,
    ),
    { type: 'activate-tab-index', index: 1 },
  );
  assert.deepEqual(
    matchEditorTabShortcut(
      { metaKey: false, ctrlKey: false, shiftKey: false, altKey: true, key: '9', code: 'Digit9' },
      false,
    ),
    { type: 'activate-tab-index', index: 9 },
  );
  // Alt+0 ignored
  assert.equal(
    matchEditorTabShortcut(
      { metaKey: false, ctrlKey: false, shiftKey: false, altKey: true, key: '0', code: 'Digit0' },
      false,
    ),
    null,
  );

  // Save All: Cmd+Alt+S (mac) / Ctrl+Alt+S (non-mac)
  assert.deepEqual(
    matchEditorTabShortcut(
      { metaKey: true, ctrlKey: false, shiftKey: false, altKey: true, key: 'ß', code: 'KeyS' },
      true,
    ),
    { type: 'save-all-tabs' },
  );
  assert.deepEqual(
    matchEditorTabShortcut(
      { metaKey: false, ctrlKey: true, shiftKey: false, altKey: true, key: 's', code: 'KeyS' },
      false,
    ),
    { type: 'save-all-tabs' },
  );
  // Plain Cmd/Ctrl+S is NOT save-all
  assert.equal(
    matchEditorTabShortcut(
      { metaKey: true, ctrlKey: false, shiftKey: false, altKey: false, key: 's', code: 'KeyS' },
      true,
    ),
    null,
  );

  // Add selection/line to AI Chat: Cmd+L (mac) / Ctrl+L (non-mac)
  assert.deepEqual(
    matchEditorTabShortcut(
      { metaKey: true, ctrlKey: false, shiftKey: false, altKey: false, key: 'l', code: 'KeyL' },
      true,
    ),
    { type: 'quote-to-chat' },
  );
  assert.deepEqual(
    matchEditorTabShortcut(
      { metaKey: false, ctrlKey: true, shiftKey: false, altKey: false, key: 'L', code: 'KeyL' },
      false,
    ),
    { type: 'quote-to-chat' },
  );

  // Guards: composing / repeat / defaultPrevented ignored
  assert.equal(
    matchEditorTabShortcut(
      {
        metaKey: true,
        ctrlKey: false,
        shiftKey: false,
        altKey: false,
        key: 'l',
        code: 'KeyL',
        isComposing: true,
      },
      true,
    ),
    null,
  );
  assert.equal(
    matchEditorTabShortcut(
      {
        metaKey: true,
        ctrlKey: false,
        shiftKey: false,
        altKey: false,
        key: 'w',
        code: 'KeyW',
        repeat: true,
      },
      true,
    ),
    null,
  );
});

test('editor-tabs-store tracks recentlyClosed stack, supports reopenLastClosedTab, cycleEditorTab, and activateTabByIndex', async () => {
  const {
    EMPTY_EDITOR_TABS_STATE,
    MAX_RECENTLY_CLOSED_TABS,
    openOrActivateTab,
    closeEditorTab,
    closeOtherTabs,
    closeTabsByPrefix,
    renameTabPath,
    reopenLastClosedTab,
    cycleEditorTab,
    activateTabByIndex,
    getEditorTab,
  } = await import('./editor-tabs-store');

  let state = openOrActivateTab(EMPTY_EDITOR_TABS_STATE, 'src/a.ts');
  state = openOrActivateTab(state, 'src/b.ts');
  state = openOrActivateTab(state, 'src/c.ts');

  // Cycle tabs wraps around both ways
  state = cycleEditorTab(state, 'next');
  assert.equal(state.activePath, 'src/a.ts');
  state = cycleEditorTab(state, 'prev');
  assert.equal(state.activePath, 'src/c.ts');

  // Activate tab by 1-based index (out-of-bounds is no-op)
  state = activateTabByIndex(state, 2);
  assert.equal(state.activePath, 'src/b.ts');
  assert.equal(activateTabByIndex(state, 9), state);
  assert.equal(activateTabByIndex(state, 0), state);

  // Closing a tab records path + cursor line/column in recentlyClosed
  state = closeEditorTab(state, 'src/b.ts', { line: 42, column: 7 });
  assert.equal(state.recentlyClosed?.length, 1);
  assert.deepEqual(state.recentlyClosed?.[0], { path: 'src/b.ts', line: 42, column: 7 });

  // Closing @external/ transient tab does not pollute recentlyClosed
  state = openOrActivateTab(state, '@external/lib/types.d.ts');
  state = closeEditorTab(state, '@external/lib/types.d.ts');
  assert.equal(state.recentlyClosed?.length, 1);

  // Reopen last closed tab restores path & reveal position and pops stack
  const reopened = reopenLastClosedTab(state);
  assert.equal(reopened.reopenedPath, 'src/b.ts');
  state = reopened.state;
  assert.equal(state.activePath, 'src/b.ts');
  assert.equal(getEditorTab(state, 'src/b.ts')?.revealTarget?.line, 42);
  assert.equal(getEditorTab(state, 'src/b.ts')?.revealTarget?.column, 7);
  assert.equal(state.recentlyClosed?.length ?? 0, 0);

  // closeOtherTabs records closed tabs; renameTabPath remaps & closeTabsByPrefix prunes recentlyClosed
  state = closeOtherTabs(state, 'src/b.ts');
  assert.deepEqual(
    state.recentlyClosed?.map((e) => e.path),
    ['src/a.ts', 'src/c.ts'],
  );
  state = renameTabPath(state, 'src/c.ts', 'src/renamed.ts');
  assert.deepEqual(
    state.recentlyClosed?.map((e) => e.path),
    ['src/a.ts', 'src/renamed.ts'],
  );
  state = closeTabsByPrefix(state, 'src/renamed.ts');
  assert.deepEqual(
    state.recentlyClosed?.map((e) => e.path),
    ['src/a.ts'],
  );

  // Cap recentlyClosed at MAX_RECENTLY_CLOSED_TABS (20) with dedup
  let cappedState = EMPTY_EDITOR_TABS_STATE;
  for (let i = 1; i <= MAX_RECENTLY_CLOSED_TABS + 5; i += 1) {
    const p = `src/f${i}.ts`;
    cappedState = openOrActivateTab(cappedState, p);
    cappedState = closeEditorTab(cappedState, p);
  }
  assert.equal(cappedState.recentlyClosed?.length, MAX_RECENTLY_CLOSED_TABS);
  assert.equal(cappedState.recentlyClosed?.[0]?.path, 'src/f6.ts');
  assert.equal(
    cappedState.recentlyClosed?.[MAX_RECENTLY_CLOSED_TABS - 1]?.path,
    `src/f${MAX_RECENTLY_CLOSED_TABS + 5}.ts`,
  );
});

test('i18n covers Save All and Quote to Chat shortcut messages in zh and en', async () => {
  const { formatPluginMessage } = await import('./i18n');
  assert.match(formatPluginMessage('zh', 'editor.savedAllCount', { count: 3 }), /3/);
  assert.match(formatPluginMessage('en', 'editor.savedAllCount', { count: 3 }), /3/);
  assert.match(
    formatPluginMessage('zh', 'editor.savedAllPartial', { saved: 2, failed: 1 }),
    /2.*1/,
  );
  assert.match(
    formatPluginMessage('en', 'editor.savedAllPartial', { saved: 2, failed: 1 }),
    /2.*1/,
  );
  assert.ok(formatPluginMessage('zh', 'editor.noDirtyTabsToSave').length > 0);
  assert.ok(formatPluginMessage('en', 'editor.noDirtyTabsToSave').length > 0);
  assert.match(formatPluginMessage('zh', 'editor.quoteToChatShortcut', { shortcut: '⌘L' }), /⌘L/);
  assert.match(
    formatPluginMessage('en', 'editor.quoteToChatShortcut', { shortcut: 'Ctrl+L' }),
    /Ctrl\+L/,
  );
});

test('isNonEditorEditableTarget allows Monaco inputarea while blocking Monaco Find/Rename widgets, standalone inputs, and Shadow DOM inputs', async () => {
  const { isNonEditorEditableTarget } = await import('./keyboard-navigation');

  type MockEl = {
    readonly tagName: string;
    readonly isContentEditable?: boolean;
    readonly matches: (selector: string) => boolean;
  };
  const makeEl = (
    tagName: string,
    matchedSelectors: readonly string[],
    isContentEditable = false,
  ): MockEl => ({
    tagName,
    isContentEditable,
    matches: (sel: string) => matchedSelectors.includes(sel),
  });

  // Main Monaco editor textarea.inputarea -> editable editor, NOT a non-editor input
  const monacoInputArea = makeEl('TEXTAREA', ['.monaco-editor textarea.inputarea']);
  assert.equal(isNonEditorEditableTarget(monacoInputArea as unknown as EventTarget), false);

  // Monaco Find widget input & Rename box input -> MUST be treated as non-editor editable input
  const monacoFindInput = makeEl('INPUT', ['.monaco-editor .find-widget input']);
  assert.equal(isNonEditorEditableTarget(monacoFindInput as unknown as EventTarget), true);
  const monacoRenameInput = makeEl('INPUT', ['.monaco-editor .rename-box input']);
  assert.equal(isNonEditorEditableTarget(monacoRenameInput as unknown as EventTarget), true);

  // Standalone input / textarea / select / contentEditable
  assert.equal(isNonEditorEditableTarget(makeEl('INPUT', []) as unknown as EventTarget), true);
  assert.equal(isNonEditorEditableTarget(makeEl('TEXTAREA', []) as unknown as EventTarget), true);
  assert.equal(isNonEditorEditableTarget(makeEl('SELECT', []) as unknown as EventTarget), true);
  assert.equal(isNonEditorEditableTarget(makeEl('DIV', [], true) as unknown as EventTarget), true);
  assert.equal(
    isNonEditorEditableTarget(makeEl('DIV', [], false) as unknown as EventTarget),
    false,
  );

  // Shadow DOM retargeted event: event.target is host DIV, composedPath()[0] is inner INPUT
  const shadowHost = makeEl('DIV', []);
  const shadowInput = makeEl('INPUT', []);
  const shadowEvent = {
    target: shadowHost,
    composedPath: () => [shadowInput, shadowHost],
  };
  assert.equal(isNonEditorEditableTarget(shadowEvent as unknown as Event), true);
});

test('editor-tabs-store skips externalChange=deleted from recentlyClosed and keeps newest entry on rename collision', async () => {
  const {
    EMPTY_EDITOR_TABS_STATE,
    openOrActivateTab,
    markTabExternalChange,
    closeEditorTab,
    closeTabsToRight,
    closeCleanTabs,
    renameTabPath,
  } = await import('./editor-tabs-store');

  // Deleted tab must NOT be recorded in recentlyClosed
  let state = openOrActivateTab(EMPTY_EDITOR_TABS_STATE, 'src/alive.ts');
  state = openOrActivateTab(state, 'src/gone.ts');
  state = markTabExternalChange(state, 'src/gone.ts', 'deleted');
  state = closeEditorTab(state, 'src/gone.ts', { line: 10, column: 2 });
  assert.equal(state.recentlyClosed?.length ?? 0, 0);

  // closeTabsToRight and closeCleanTabs record clean alive tabs and skip deleted tabs
  state = openOrActivateTab(state, 'src/b.ts');
  state = openOrActivateTab(state, 'src/c.ts');
  state = markTabExternalChange(state, 'src/c.ts', 'deleted');
  state = closeTabsToRight(state, 'src/alive.ts');
  assert.deepEqual(
    state.recentlyClosed?.map((e) => e.path),
    ['src/b.ts'],
  );
  state = closeCleanTabs(state);
  assert.deepEqual(
    state.recentlyClosed?.map((e) => e.path),
    ['src/b.ts', 'src/alive.ts'],
  );

  // renameTabPath collision in recentlyClosed preserves the NEWEST entry's position & cursor
  let collisionState = openOrActivateTab(EMPTY_EDITOR_TABS_STATE, 'src/old.ts');
  collisionState = closeEditorTab(collisionState, 'src/old.ts', { line: 5, column: 1 });
  collisionState = openOrActivateTab(collisionState, 'src/mid.ts');
  collisionState = closeEditorTab(collisionState, 'src/mid.ts', { line: 12, column: 3 });
  collisionState = openOrActivateTab(collisionState, 'src/target.ts');
  collisionState = closeEditorTab(collisionState, 'src/target.ts', { line: 99, column: 8 });
  // Stack before rename: [old(5:1), mid(12:3), target(99:8)]
  // Renaming old -> target should keep the newest target(99:8) at the top, not old(5:1) at the bottom!
  collisionState = renameTabPath(collisionState, 'src/old.ts', 'src/target.ts');
  assert.deepEqual(collisionState.recentlyClosed, [
    { path: 'src/mid.ts', line: 12, column: 3 },
    { path: 'src/target.ts', line: 99, column: 8 },
  ]);
});

test('matchIdeShortcut recognizes Cmd/Ctrl+Shift+E/M/X for Explorer, Problems, and Extensions focus', async () => {
  assert.equal(
    matchIdeShortcut({
      metaKey: true,
      ctrlKey: false,
      shiftKey: true,
      altKey: false,
      key: 'E',
      code: 'KeyE',
    }),
    'focus-explorer',
  );
  assert.equal(
    matchIdeShortcut({
      metaKey: false,
      ctrlKey: true,
      shiftKey: true,
      altKey: false,
      key: 'e',
      code: 'KeyE',
    }),
    'focus-explorer',
  );
  assert.equal(
    matchIdeShortcut({
      metaKey: true,
      ctrlKey: false,
      shiftKey: true,
      altKey: false,
      key: 'M',
      code: 'KeyM',
    }),
    'focus-problems',
  );
  assert.equal(
    matchIdeShortcut({
      metaKey: false,
      ctrlKey: true,
      shiftKey: true,
      altKey: false,
      key: 'm',
      code: 'KeyM',
    }),
    'focus-problems',
  );
  assert.equal(
    matchIdeShortcut({
      metaKey: true,
      ctrlKey: false,
      shiftKey: true,
      altKey: false,
      key: 'X',
      code: 'KeyX',
    }),
    'focus-extensions',
  );
  assert.equal(
    matchIdeShortcut({
      metaKey: false,
      ctrlKey: true,
      shiftKey: true,
      altKey: false,
      key: 'x',
      code: 'KeyX',
    }),
    'focus-extensions',
  );
  // Without Shift -> ignored
  assert.equal(
    matchIdeShortcut({
      metaKey: true,
      ctrlKey: false,
      shiftKey: false,
      altKey: false,
      key: 'e',
      code: 'KeyE',
    }),
    null,
  );
});

test('matchEditorTabShortcut recognizes Alt+Z (word wrap), Alt+Shift+R (reveal in explorer), and Cmd/Ctrl+Shift+Alt+C (copy relative path)', async () => {
  const { matchEditorTabShortcut } = await import('./keyboard-navigation');

  // Toggle Word Wrap: Alt+Z (including macOS Option+Z producing 'Ω')
  assert.deepEqual(
    matchEditorTabShortcut(
      { metaKey: false, ctrlKey: false, shiftKey: false, altKey: true, key: 'Ω', code: 'KeyZ' },
      true,
    ),
    { type: 'toggle-word-wrap' },
  );
  assert.deepEqual(
    matchEditorTabShortcut(
      { metaKey: false, ctrlKey: false, shiftKey: false, altKey: true, key: 'z', code: 'KeyZ' },
      false,
    ),
    { type: 'toggle-word-wrap' },
  );
  // Cmd+Z is undo, not word wrap
  assert.equal(
    matchEditorTabShortcut(
      { metaKey: true, ctrlKey: false, shiftKey: false, altKey: false, key: 'z', code: 'KeyZ' },
      true,
    ),
    null,
  );

  // Reveal active file in Explorer: Alt+Shift+R
  assert.deepEqual(
    matchEditorTabShortcut(
      { metaKey: false, ctrlKey: false, shiftKey: true, altKey: true, key: '‰', code: 'KeyR' },
      true,
    ),
    { type: 'reveal-in-explorer' },
  );
  assert.deepEqual(
    matchEditorTabShortcut(
      { metaKey: false, ctrlKey: false, shiftKey: true, altKey: true, key: 'R', code: 'KeyR' },
      false,
    ),
    { type: 'reveal-in-explorer' },
  );

  // Copy relative path: Cmd/Ctrl+Shift+Alt+C
  assert.deepEqual(
    matchEditorTabShortcut(
      { metaKey: true, ctrlKey: false, shiftKey: true, altKey: true, key: 'Ç', code: 'KeyC' },
      true,
    ),
    { type: 'copy-relative-path' },
  );
  assert.deepEqual(
    matchEditorTabShortcut(
      { metaKey: false, ctrlKey: true, shiftKey: true, altKey: true, key: 'C', code: 'KeyC' },
      false,
    ),
    { type: 'copy-relative-path' },
  );
  // Plain Cmd+C or Cmd+Shift+C must NOT trigger copy-relative-path
  assert.equal(
    matchEditorTabShortcut(
      { metaKey: true, ctrlKey: false, shiftKey: true, altKey: false, key: 'C', code: 'KeyC' },
      true,
    ),
    null,
  );
});

test('i18n covers Tab overflow Reopen/Save All and Word Wrap shortcut keys in zh and en', async () => {
  const { formatPluginMessage } = await import('./i18n');
  assert.ok(formatPluginMessage('zh', 'tabs.reopenClosed').length > 0);
  assert.ok(formatPluginMessage('en', 'tabs.reopenClosed').length > 0);
  assert.ok(formatPluginMessage('zh', 'tabs.saveAll').length > 0);
  assert.ok(formatPluginMessage('en', 'tabs.saveAll').length > 0);
  assert.match(formatPluginMessage('zh', 'editor.wrapShortcut', { shortcut: '⌥Z' }), /⌥Z/);
  assert.match(formatPluginMessage('en', 'editor.wrapShortcut', { shortcut: 'Alt+Z' }), /Alt\+Z/);
});

test('runSaveAllDirtyTabs aborts mid-loop on project switch without saving subsequent project tabs', async () => {
  const mod = (await import('./editor-tabs-store')) as Record<string, unknown>;
  assert.equal(typeof mod.runSaveAllDirtyTabs, 'function');
  const runSaveAllDirtyTabs = mod.runSaveAllDirtyTabs as (opts: {
    dirtyPaths: readonly string[];
    startProjectId: string;
    getCurrentProjectId: () => string;
    getLatestTab: (
      path: string,
    ) => { path: string; isDirty: boolean; draftContent: string } | undefined;
    isReadOnlyPath: (path: string) => boolean;
    saveTab: (path: string, draftContent: string) => Promise<boolean>;
  }) => Promise<{
    abortedByProjectSwitch: boolean;
    savedCount: number;
    failedCount: number;
    firstFailedPath: string | null;
  }>;

  let currentProject = 'proj-A';
  const savedCalls: Array<{ project: string; path: string; content: string }> = [];
  const tabsByProject: Record<
    string,
    Record<string, { path: string; isDirty: boolean; draftContent: string }>
  > = {
    'proj-A': {
      'src/a.ts': { path: 'src/a.ts', isDirty: true, draftContent: 'A-1' },
      'src/shared.ts': { path: 'src/shared.ts', isDirty: true, draftContent: 'A-shared' },
    },
    'proj-B': {
      'src/shared.ts': { path: 'src/shared.ts', isDirty: true, draftContent: 'B-SECRET-CONTENT' },
    },
  };

  const res = await runSaveAllDirtyTabs({
    dirtyPaths: ['src/a.ts', 'src/shared.ts'],
    startProjectId: 'proj-A',
    getCurrentProjectId: () => currentProject,
    getLatestTab: (path) => tabsByProject[currentProject]?.[path],
    isReadOnlyPath: () => false,
    saveTab: async (path, draftContent) => {
      savedCalls.push({ project: 'proj-A', path, content: draftContent });
      // Simulate user switching to proj-B while first save is in flight
      currentProject = 'proj-B';
      return true;
    },
  });

  assert.equal(res.abortedByProjectSwitch, true);
  assert.equal(res.savedCount, 1);
  assert.equal(res.failedCount, 0);
  // Critical: must NOT save src/shared.ts from proj-B into proj-A
  assert.deepEqual(savedCalls, [{ project: 'proj-A', path: 'src/a.ts', content: 'A-1' }]);
});

test('copyPathWithToast only triggers onCopied when clipboard copy succeeds', async () => {
  const mod = (await import('./keyboard-navigation')) as Record<string, unknown>;
  assert.equal(typeof mod.copyPathWithToast, 'function');
  const copyPathWithToast = mod.copyPathWithToast as (
    copyFn: () => Promise<boolean>,
    onCopied: () => void,
  ) => Promise<boolean>;

  let toastCount = 0;
  const ok1 = await copyPathWithToast(
    async () => true,
    () => {
      toastCount += 1;
    },
  );
  assert.equal(ok1, true);
  assert.equal(toastCount, 1);

  const ok2 = await copyPathWithToast(
    async () => false,
    () => {
      toastCount += 1;
    },
  );
  assert.equal(ok2, false);
  assert.equal(toastCount, 1);

  const ok3 = await copyPathWithToast(
    async () => {
      throw new Error('clipboard denied');
    },
    () => {
      toastCount += 1;
    },
  );
  assert.equal(ok3, false);
  assert.equal(toastCount, 1);
});

test('isModalDialogOpenInDom ignores hidden or closed dialogs and detects visible open dialogs', async () => {
  const { isModalDialogOpenInDom } = await import('./keyboard-navigation');
  const makeDialog = (opts: {
    hidden?: boolean;
    ariaHidden?: string | null;
    dataState?: string | null;
    rects?: number;
  }) => ({
    hidden: Boolean(opts.hidden),
    getAttribute: (name: string) => {
      if (name === 'aria-hidden') return opts.ariaHidden ?? null;
      if (name === 'data-state') return opts.dataState ?? null;
      return null;
    },
    getClientRects: () => ({ length: opts.rects ?? 1 }),
  });

  // Closed Radix dialog or hidden dialog must NOT block shortcuts
  assert.equal(
    isModalDialogOpenInDom({
      querySelectorAll: () => [
        makeDialog({ dataState: 'closed', rects: 1 }),
        makeDialog({ hidden: true, rects: 1 }),
        makeDialog({ ariaHidden: 'true', rects: 1 }),
        makeDialog({ rects: 0 }),
      ],
    } as never),
    false,
  );

  // Visible open dialog MUST block shortcuts
  assert.equal(
    isModalDialogOpenInDom({
      querySelectorAll: () => [
        makeDialog({ dataState: 'closed', rects: 0 }),
        makeDialog({ dataState: 'open', rects: 1 }),
      ],
    } as never),
    true,
  );
});

test('shouldRenderTabBar and shouldShowTabBarOverflow keep overflow menu reachable for reopen/save-all', async () => {
  const mod = (await import('./keyboard-navigation')) as Record<string, unknown>;
  assert.equal(typeof mod.shouldRenderTabBar, 'function');
  assert.equal(typeof mod.shouldShowTabBarOverflow, 'function');
  const shouldRenderTabBar = mod.shouldRenderTabBar as (p: {
    tabCount: number;
    hasBack: boolean;
    hasForward: boolean;
    recentlyClosedCount: number;
  }) => boolean;
  const shouldShowTabBarOverflow = mod.shouldShowTabBarOverflow as (p: {
    tabCount: number;
    recentlyClosedCount: number;
    dirtyCount: number;
  }) => boolean;

  assert.equal(
    shouldRenderTabBar({ tabCount: 0, hasBack: false, hasForward: false, recentlyClosedCount: 0 }),
    false,
  );
  assert.equal(
    shouldRenderTabBar({ tabCount: 0, hasBack: false, hasForward: false, recentlyClosedCount: 1 }),
    true,
  );
  assert.equal(
    shouldShowTabBarOverflow({ tabCount: 1, recentlyClosedCount: 0, dirtyCount: 0 }),
    false,
  );
  assert.equal(
    shouldShowTabBarOverflow({ tabCount: 1, recentlyClosedCount: 0, dirtyCount: 1 }),
    true,
  );
  assert.equal(
    shouldShowTabBarOverflow({ tabCount: 0, recentlyClosedCount: 1, dirtyCount: 0 }),
    true,
  );
});

test('keyboard-navigation matchers honor custom editorBindings overrides and null disables', async () => {
  const { matchEditorTabShortcut, matchHistoryNavigationShortcut, matchIdeShortcut } =
    await import('./keyboard-navigation');
  const customPrefs = {
    enabled: true,
    editorBindings: {
      'editor.focusExplorer': { code: 'KeyE', modifiers: ['Alt', 'Shift'] },
      'editor.focusProblems': null,
      'editor.toggleWordWrap': { code: 'KeyW', modifiers: ['Alt', 'Shift'] },
      'editor.navigateBack': { code: 'BracketLeft', modifiers: ['Alt'] },
    },
  } as const;

  // Rebound focusExplorer works on new key and ignores old default Cmd+Shift+E
  assert.equal(
    matchIdeShortcut(
      { metaKey: false, ctrlKey: false, shiftKey: true, altKey: true, key: 'E', code: 'KeyE' },
      true,
      customPrefs,
    ),
    'focus-explorer',
  );
  assert.equal(
    matchIdeShortcut(
      { metaKey: true, ctrlKey: false, shiftKey: true, altKey: false, key: 'E', code: 'KeyE' },
      true,
      customPrefs,
    ),
    null,
  );
  // Explicitly disabled focusProblems returns null even on default Cmd+Shift+M
  assert.equal(
    matchIdeShortcut(
      { metaKey: true, ctrlKey: false, shiftKey: true, altKey: false, key: 'M', code: 'KeyM' },
      true,
      customPrefs,
    ),
    null,
  );
  // Rebound toggleWordWrap works on Alt+Shift+W and ignores Alt+Z
  assert.deepEqual(
    matchEditorTabShortcut(
      { metaKey: false, ctrlKey: false, shiftKey: true, altKey: true, key: 'W', code: 'KeyW' },
      true,
      customPrefs,
    ),
    { type: 'toggle-word-wrap' },
  );
  assert.equal(
    matchEditorTabShortcut(
      { metaKey: false, ctrlKey: false, shiftKey: false, altKey: true, key: 'z', code: 'KeyZ' },
      true,
      customPrefs,
    ),
    null,
  );
  // Rebound navigateBack works on Alt+[ and ignores Ctrl+-
  assert.equal(
    matchHistoryNavigationShortcut(
      {
        metaKey: false,
        ctrlKey: false,
        shiftKey: false,
        altKey: true,
        key: '[',
        code: 'BracketLeft',
      },
      true,
      customPrefs,
    ),
    'back',
  );
  assert.equal(
    matchHistoryNavigationShortcut(
      { metaKey: false, ctrlKey: true, shiftKey: false, altKey: false, key: '-', code: 'Minus' },
      true,
      customPrefs,
    ),
    null,
  );
});
