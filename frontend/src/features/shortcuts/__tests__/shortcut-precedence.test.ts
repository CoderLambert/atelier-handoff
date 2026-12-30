/**
 * @file 验证三层快捷键优先级契约（Decision 3A）：工作台壳层热键、终端 Ctrl+B 透传与偏好禁用解耦。
 * @implementation 直接校验 matchWorkbenchShortcut 与 navigationCommand 的行为边界，确保工作台壳层热键与终端捕获层保持独立且不受 preferences.enabled 误关闭。
 * @updated 2026-12-27T01:58:00-06:00
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { test } from 'node:test';
import { defaultShortcutPreferences } from '@shared/shortcuts';
import { matchWorkbenchShortcut } from '@/app/plugins/workbench/use-workbench-keymap';
import { navigationCommand } from '../shortcut-interaction';

test('workbench keymap passes Ctrl+B through inside terminal while keeping Cmd+B and non-terminal Ctrl+B active', () => {
  // (a) Ctrl+B inside terminal must pass through to tmux/vim/readline
  assert.equal(
    matchWorkbenchShortcut(
      {
        code: 'KeyB',
        key: 'b',
        altKey: false,
        ctrlKey: true,
        metaKey: false,
        shiftKey: false,
        inTerminal: true,
      },
      'workbench',
    ),
    null,
  );

  // Cmd+B inside terminal still toggles sidebar
  assert.equal(
    matchWorkbenchShortcut(
      {
        code: 'KeyB',
        key: 'b',
        altKey: false,
        ctrlKey: false,
        metaKey: true,
        shiftKey: false,
        inTerminal: true,
      },
      'workbench',
    ),
    'toggle-sidebar',
  );

  // Ctrl+B outside terminal toggles sidebar
  assert.equal(
    matchWorkbenchShortcut(
      {
        code: 'KeyB',
        key: 'b',
        altKey: false,
        ctrlKey: true,
        metaKey: false,
        shiftKey: false,
        inTerminal: false,
      },
      'workbench',
    ),
    'toggle-sidebar',
  );
});

test('workbench shell keymap remains active regardless of shortcut preferences.enabled', () => {
  // (b) User shortcut preferences disabled suppresses configurable navigation shortcuts...
  const disabledPrefs = { ...defaultShortcutPreferences, enabled: false };
  assert.equal(
    navigationCommand(
      { code: 'KeyI', key: 'i', ctrlKey: false, metaKey: false, altKey: false, shiftKey: false },
      disabledPrefs,
      [{ id: 'composer.focus', available: true }],
    ),
    undefined,
  );

  // ...but workbench shell keymap does not depend on preferences.enabled and keeps handling shell toggles.
  const keymapSource = readFileSync(
    resolve(process.cwd(), 'frontend/src/app/plugins/workbench/use-workbench-keymap.ts'),
    'utf8',
  );
  assert.doesNotMatch(keymapSource, /preferences\.enabled|getRuntimeShortcutPreferences/);

  assert.equal(
    matchWorkbenchShortcut(
      {
        code: 'Backslash',
        key: '\\',
        altKey: true,
        ctrlKey: false,
        metaKey: false,
        shiftKey: false,
      },
      'chat',
    ),
    'toggle-workbench',
  );
  assert.equal(
    matchWorkbenchShortcut(
      {
        code: 'Backquote',
        key: '`',
        altKey: false,
        ctrlKey: true,
        metaKey: false,
        shiftKey: false,
      },
      'workbench',
    ),
    'toggle-bottom-panel',
  );
  assert.equal(
    matchWorkbenchShortcut(
      {
        code: 'KeyB',
        key: 'b',
        altKey: true,
        ctrlKey: true,
        metaKey: false,
        shiftKey: false,
      },
      'workbench',
    ),
    'toggle-agent-sidebar',
  );
});

test('workbench keymap defers entirely when terminal fullscreen is active', () => {
  assert.equal(
    matchWorkbenchShortcut(
      {
        code: 'Backslash',
        key: '\\',
        altKey: true,
        ctrlKey: false,
        metaKey: false,
        shiftKey: false,
        inTerminalFullscreen: true,
      },
      'workbench',
    ),
    null,
  );
  assert.equal(
    matchWorkbenchShortcut(
      {
        code: 'Backquote',
        key: '`',
        altKey: false,
        ctrlKey: true,
        metaKey: false,
        shiftKey: false,
        inTerminalFullscreen: true,
      },
      'workbench',
    ),
    null,
  );
});
