/**
 * @file 测试终端快捷键动态绕过表与静态暗色主题无空转 MutationObserver 契约。
 * @implementation 验证 shouldBypassTerminalKeyEvent 动态跟随运行时快捷键配置与禁用开关，并断言 terminal-client.ts 不再创建空转 MutationObserver。
 * @updated 2026-12-26T02:26:00-06:00
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';
import { defaultShortcutPreferences, type ShortcutPreferences } from '@shared/shortcuts';
import { shouldBypassTerminalKeyEvent } from '../terminal-shortcuts';
import { TERMINAL_THEME_IS_DYNAMIC } from '../terminal-theme';

function makeKeyEvent(
  overrides: Partial<{
    code: string;
    key: string;
    ctrlKey: boolean;
    metaKey: boolean;
    altKey: boolean;
    shiftKey: boolean;
  }>,
) {
  return {
    code: overrides.code ?? 'KeyA',
    key: overrides.key ?? 'a',
    ctrlKey: overrides.ctrlKey ?? false,
    metaKey: overrides.metaKey ?? false,
    altKey: overrides.altKey ?? false,
    shiftKey: overrides.shiftKey ?? false,
    repeat: false,
    isComposing: false,
    defaultPrevented: false,
    keyCode: 0,
    getModifierState: () => false,
  };
}

test('shouldBypassTerminalKeyEvent dynamically honors rebound runtime shortcuts and enabled flag', () => {
  const customPrefs: ShortcutPreferences = {
    ...defaultShortcutPreferences,
    enabled: true,
    bindings: {
      ...defaultShortcutPreferences.bindings,
      'terminal.fullscreen': { code: 'KeyM', modifiers: ['Mod', 'Shift'] },
      'quickActions.open': { code: 'KeyP', modifiers: ['Mod', 'Shift'] },
    },
  };

  // Rebound terminal.fullscreen (Cmd+Shift+M on mac) bypasses xterm
  assert.equal(
    shouldBypassTerminalKeyEvent(
      makeKeyEvent({ code: 'KeyM', key: 'M', metaKey: true, shiftKey: true }),
      'mac',
      customPrefs,
    ),
    true,
  );
  // Rebound quickActions.open (Ctrl+Shift+P on non-mac) bypasses xterm
  assert.equal(
    shouldBypassTerminalKeyEvent(
      makeKeyEvent({ code: 'KeyP', key: 'P', ctrlKey: true, shiftKey: true }),
      'other',
      customPrefs,
    ),
    true,
  );
  // Old default terminal.fullscreen (Cmd+Shift+`) no longer matches once rebound
  assert.equal(
    shouldBypassTerminalKeyEvent(
      makeKeyEvent({ code: 'Backquote', key: '`', metaKey: true, shiftKey: true }),
      'mac',
      customPrefs,
    ),
    false,
  );
  // Disabled runtime shortcuts do not bypass xterm
  assert.equal(
    shouldBypassTerminalKeyEvent(
      makeKeyEvent({ code: 'KeyM', key: 'M', metaKey: true, shiftKey: true }),
      'mac',
      { ...customPrefs, enabled: false },
    ),
    false,
  );
  // Symmetric workbench toggles (Ctrl+` and Alt+\) still bypass xterm
  assert.equal(
    shouldBypassTerminalKeyEvent(
      makeKeyEvent({ code: 'Backquote', key: '`', ctrlKey: true }),
      'other',
      customPrefs,
    ),
    true,
  );
  assert.equal(
    shouldBypassTerminalKeyEvent(
      makeKeyEvent({ code: 'Backslash', key: '\\', altKey: true }),
      'other',
      customPrefs,
    ),
    true,
  );
});

test('terminal-client eliminates idle MutationObserver for static TokyoNight theme', () => {
  assert.equal(TERMINAL_THEME_IS_DYNAMIC, false);
  const src = readFileSync(
    resolve(process.cwd(), 'frontend/src/features/terminal/terminal-client.ts'),
    'utf8',
  );
  assert.doesNotMatch(src, /new MutationObserver\s*\(/);
});
