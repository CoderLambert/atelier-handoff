/**
 * @file 覆盖终端剪贴板快捷键判定与括号粘贴载荷格式化的单元测试。
 * @implementation 锁定 Linux/Windows/macOS 复制粘贴热键边界（含 Ctrl+C 有选区复制/无选区透传 SIGINT）以及单行/多行/备用屏下的 ?2004h 包装与污染序列清洗。
 * @updated 2026-12-25T18:10:00+08:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  formatTerminalPastePayload,
  resolveTerminalClipboardAction,
  type TerminalClipboardKeyEvent,
} from '../terminal-clipboard';

function makeKeyEvent(
  overrides: Partial<TerminalClipboardKeyEvent> & Pick<TerminalClipboardKeyEvent, 'key'>,
): TerminalClipboardKeyEvent {
  return {
    type: 'keydown',
    defaultPrevented: false,
    isComposing: false,
    ctrlKey: false,
    shiftKey: false,
    altKey: false,
    metaKey: false,
    ...overrides,
  };
}

test('resolveTerminalClipboardAction handles Linux/Windows copy and paste shortcuts safely', () => {
  const linuxNoSel = { isMac: false, hasSelection: false };
  const linuxWithSel = { isMac: false, hasSelection: true };

  assert.equal(
    resolveTerminalClipboardAction(
      makeKeyEvent({ key: 'C', ctrlKey: true, shiftKey: true }),
      linuxNoSel,
    ),
    'copy',
  );
  assert.equal(
    resolveTerminalClipboardAction(
      makeKeyEvent({ key: 'v', ctrlKey: true, shiftKey: true }),
      linuxNoSel,
    ),
    'paste',
  );
  assert.equal(
    resolveTerminalClipboardAction(makeKeyEvent({ key: 'Insert', ctrlKey: true }), linuxNoSel),
    'copy',
  );
  assert.equal(
    resolveTerminalClipboardAction(makeKeyEvent({ key: 'Insert', shiftKey: true }), linuxNoSel),
    'paste',
  );
  // Ctrl+C copies only when text is selected; otherwise passes through as SIGINT (^C).
  assert.equal(
    resolveTerminalClipboardAction(makeKeyEvent({ key: 'c', ctrlKey: true }), linuxWithSel),
    'copy',
  );
  assert.equal(
    resolveTerminalClipboardAction(makeKeyEvent({ key: 'c', ctrlKey: true }), linuxNoSel),
    null,
  );
  // Plain Ctrl+V pastes in normal shell buffer, while passing through in alternate TUI buffer (e.g. Vim <C-v>).
  assert.equal(
    resolveTerminalClipboardAction(makeKeyEvent({ key: 'v', ctrlKey: true }), {
      ...linuxNoSel,
      bufferType: 'normal',
    }),
    'paste',
  );
  assert.equal(
    resolveTerminalClipboardAction(makeKeyEvent({ key: 'v', ctrlKey: true }), {
      ...linuxNoSel,
      bufferType: 'alternate',
    }),
    null,
  );
  assert.equal(
    resolveTerminalClipboardAction(makeKeyEvent({ key: 'v', ctrlKey: true }), linuxNoSel),
    null,
  );
  assert.equal(
    resolveTerminalClipboardAction(
      makeKeyEvent({ key: 'c', ctrlKey: true, shiftKey: true, type: 'keyup' }),
      linuxWithSel,
    ),
    null,
  );
  assert.equal(
    resolveTerminalClipboardAction(
      makeKeyEvent({ key: 'v', ctrlKey: true, shiftKey: true, isComposing: true }),
      linuxNoSel,
    ),
    null,
  );
});

test('resolveTerminalClipboardAction handles macOS Cmd+C / Cmd+V shortcuts', () => {
  const macNoSel = { isMac: true, hasSelection: false };
  const macWithSel = { isMac: true, hasSelection: true };

  assert.equal(
    resolveTerminalClipboardAction(makeKeyEvent({ key: 'c', metaKey: true }), macWithSel),
    'copy',
  );
  assert.equal(
    resolveTerminalClipboardAction(makeKeyEvent({ key: 'c', metaKey: true }), macNoSel),
    null,
  );
  assert.equal(
    resolveTerminalClipboardAction(makeKeyEvent({ key: 'v', metaKey: true }), macNoSel),
    'paste',
  );
  // Ctrl+C on macOS should always pass through as SIGINT.
  assert.equal(
    resolveTerminalClipboardAction(makeKeyEvent({ key: 'c', ctrlKey: true }), macWithSel),
    null,
  );
});

test('formatTerminalPastePayload prevents ^[[200~ leaks on single-line shell paste while keeping multiline/TUI safety', () => {
  // Single-line printable command in normal buffer must NOT emit ^[[200~ even if ?2004h is active.
  assert.equal(
    formatTerminalPastePayload('rg "monokai-pro" ~/.config/nvim', {
      bracketedPasteMode: true,
      bufferType: 'normal',
    }),
    'rg "monokai-pro" ~/.config/nvim',
  );

  // Multiline paste in normal buffer with bracketedPasteMode keeps brackets and normalizes newlines.
  assert.equal(
    formatTerminalPastePayload('echo one\r\necho two\n', {
      bracketedPasteMode: true,
      bufferType: 'normal',
    }),
    '\x1b[200~echo one\recho two\r\x1b[201~',
  );

  // Single-line paste containing control characters (e.g. tab) keeps brackets when enabled.
  assert.equal(
    formatTerminalPastePayload('foo\tbar', {
      bracketedPasteMode: true,
      bufferType: 'normal',
    }),
    '\x1b[200~foo\tbar\x1b[201~',
  );

  // Alternate screen (Neovim/TUI) keeps brackets even for single-line pastes when ?2004h is enabled.
  assert.equal(
    formatTerminalPastePayload('rg "monokai-pro" ~/.config/nvim', {
      bracketedPasteMode: true,
      bufferType: 'alternate',
    }),
    '\x1b[200~rg "monokai-pro" ~/.config/nvim\x1b[201~',
  );

  // When bracketedPasteMode is off, never wrap even for multiline or alternate buffer.
  assert.equal(
    formatTerminalPastePayload('line1\nline2', {
      bracketedPasteMode: false,
      bufferType: 'alternate',
    }),
    'line1\rline2',
  );

  // Strip embedded bracketed-paste markers to prevent nested/poisoned framing.
  assert.equal(
    formatTerminalPastePayload('\x1b[200~rg "monokai-pro" ~/.config/nvim\x1b[201~', {
      bracketedPasteMode: true,
      bufferType: 'normal',
    }),
    'rg "monokai-pro" ~/.config/nvim',
  );
  assert.equal(
    formatTerminalPastePayload('\x1b[200~\x1b[201~', {
      bracketedPasteMode: true,
      bufferType: 'normal',
    }),
    '',
  );
});
