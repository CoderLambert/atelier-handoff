/**
 * @file 验证快捷操作的按键生命周期和导航边界。
 * @implementation 用纯状态机覆盖长按、输入法收尾、失焦复位与导航可用性，避免已消费按键泄漏到输入区。
 * @updated 2026-11-26T22:00:00+08:00
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { defaultShortcutPreferences, type ShortcutKeyInput } from '@shared/shortcuts';
import {
  createShortcutKeyGuard,
  navigationCommand,
  nextAvailableCommand,
  shouldIgnoreLocalShortcut,
} from '../shortcut-interaction';

function input(code: string, key: string, extra: Partial<ShortcutKeyInput> = {}): ShortcutKeyInput {
  return { code, key, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, ...extra };
}

test('consumed navigation keys suppress repeats after focus moves into the composer', () => {
  const guard = createShortcutKeyGuard();
  guard.consume('KeyI');
  assert.equal(guard.suppresses(input('KeyI', 'i', { repeat: true })), true);
  assert.equal(guard.suppresses(input('KeyO', 'o', { repeat: true })), false);
  guard.release('KeyI');
  assert.equal(guard.suppresses(input('KeyI', 'i', { repeat: true })), false);
});

test('a fresh keydown recovers from a keyup delivered to a different native surface', () => {
  const guard = createShortcutKeyGuard();
  guard.consume('Semicolon');
  assert.equal(guard.suppresses(input('Semicolon', ';')), false);
  assert.equal(guard.suppresses(input('Semicolon', ';', { repeat: true })), false);
});

test('composition finish, Process, Dead, AltGraph and repeats never activate commands', () => {
  const guard = createShortcutKeyGuard();
  guard.compositionStart();
  assert.equal(guard.accepts(input('KeyI', 'i'), 100), false);
  guard.compositionEnd(100);
  assert.equal(guard.accepts(input('KeyI', 'i'), 140), false);
  assert.equal(guard.accepts(input('KeyI', 'i'), 181), true);
  for (const extra of [
    { isComposing: true },
    { key: 'Process' },
    { key: 'Dead' },
    { keyCode: 229 },
    { altGraph: true },
    { repeat: true },
    { defaultPrevented: true },
  ])
    assert.equal(guard.accepts(input('KeyI', 'i', extra), 181), false);
});

test('blur reset releases held keys and composition state', () => {
  const guard = createShortcutKeyGuard();
  guard.consume('Escape');
  guard.compositionStart();
  guard.reset();
  assert.equal(guard.suppresses(input('Escape', 'Escape', { repeat: true })), false);
  assert.equal(guard.accepts(input('KeyI', 'i'), 0), true);
});

test('navigator resolves only an available unmodified action', () => {
  const commands = [
    { id: 'composer.focus', available: true },
    { id: 'panels.git', available: false },
  ];
  assert.equal(
    navigationCommand(input('KeyI', 'i'), defaultShortcutPreferences, commands),
    'composer.focus',
  );
  assert.equal(
    navigationCommand(input('KeyG', 'g'), defaultShortcutPreferences, commands),
    undefined,
  );
  assert.equal(
    navigationCommand(input('KeyI', 'i', { ctrlKey: true }), defaultShortcutPreferences, commands),
    undefined,
  );
  assert.equal(
    navigationCommand(
      input('KeyI', 'i', { isComposing: true }),
      defaultShortcutPreferences,
      commands,
    ),
    undefined,
  );
  assert.equal(
    navigationCommand(
      input('KeyI', 'i'),
      { ...defaultShortcutPreferences, enabled: false },
      commands,
    ),
    undefined,
  );
});

test('navigation uses saved overrides and follows only available commands', () => {
  const commands = [
    { id: 'layout.toggleLeft', available: true },
    { id: 'layout.toggleRight', available: false },
    { id: 'composer.focus', available: true },
  ];
  const preferences = { ...defaultShortcutPreferences, navigation: { 'composer.focus': 'U' } };
  assert.equal(navigationCommand(input('KeyI', 'i'), preferences, commands), undefined);
  assert.equal(navigationCommand(input('KeyU', 'u'), preferences, commands), 'composer.focus');
  assert.equal(nextAvailableCommand(commands, 'layout.toggleLeft', 1), 'composer.focus');
  assert.equal(nextAvailableCommand(commands, 'composer.focus', 1), 'layout.toggleLeft');
  assert.equal(nextAvailableCommand(commands, undefined, -1), 'composer.focus');
  assert.equal(nextAvailableCommand([], undefined, 1), undefined);
});

test('shouldIgnoreLocalShortcut ignores composing, defaultPrevented, and editable targets', () => {
  assert.equal(
    shouldIgnoreLocalShortcut({ isComposing: false, defaultPrevented: false, target: null }),
    false,
  );
  assert.equal(
    shouldIgnoreLocalShortcut({
      isComposing: true,
      defaultPrevented: false,
      target: { tagName: 'DIV', isContentEditable: false },
    }),
    true,
  );
  assert.equal(
    shouldIgnoreLocalShortcut({
      isComposing: false,
      defaultPrevented: true,
      target: { tagName: 'DIV', isContentEditable: false },
    }),
    true,
  );
  for (const tagName of ['INPUT', 'TEXTAREA', 'SELECT', 'input', 'textarea', 'select']) {
    assert.equal(
      shouldIgnoreLocalShortcut({
        isComposing: false,
        defaultPrevented: false,
        target: { tagName, isContentEditable: false },
      }),
      true,
    );
  }
  assert.equal(
    shouldIgnoreLocalShortcut({
      isComposing: false,
      defaultPrevented: false,
      target: { tagName: 'DIV', isContentEditable: true },
    }),
    true,
  );
  assert.equal(
    shouldIgnoreLocalShortcut({
      isComposing: false,
      defaultPrevented: false,
      target: { tagName: 'BUTTON', isContentEditable: false },
    }),
    false,
  );
  for (const extra of [{ keyCode: 229 }, { key: 'Process' }, { key: 'Dead' }, { repeat: true }]) {
    assert.equal(
      shouldIgnoreLocalShortcut({
        isComposing: false,
        defaultPrevented: false,
        target: { tagName: 'DIV', isContentEditable: false },
        ...extra,
      }),
      true,
    );
  }
});

test('resolveShortcutFocusZone classifies workspace, interactive-control, input, and editor-or-terminal', async () => {
  const { resolveShortcutFocusZone } = await import('../shortcut-interaction.js');
  assert.equal(resolveShortcutFocusZone(null), 'workspace');
  assert.equal(
    resolveShortcutFocusZone({ tagName: 'DIV', isContentEditable: false, closest: () => null }),
    'workspace',
  );
  assert.equal(
    resolveShortcutFocusZone({
      tagName: 'BUTTON',
      isContentEditable: false,
      closest: (selector) =>
        selector
          .split(',')
          .map((s) => s.trim())
          .includes('button')
          ? {}
          : null,
    }),
    'interactive-control',
  );
  assert.equal(
    resolveShortcutFocusZone({
      tagName: 'INPUT',
      isContentEditable: false,
      closest: (selector) => (selector.includes('input') ? {} : null),
    }),
    'input',
  );
  assert.equal(
    resolveShortcutFocusZone({
      tagName: 'TEXTAREA',
      isContentEditable: false,
      closest: (selector) => (selector.includes('.monaco-editor') ? {} : null),
    }),
    'editor-or-terminal',
  );
  for (const token of ['iframe', 'webview']) {
    assert.equal(
      resolveShortcutFocusZone({
        tagName: token.toUpperCase(),
        isContentEditable: false,
        closest: (selector) => (selector.includes(token) ? {} : null),
      }),
      'editor-or-terminal',
    );
  }
  for (const token of [
    '[role="combobox"]',
    '[role="slider"]',
    '[role="textbox"]',
    '[role="searchbox"]',
    '[role="spinbutton"]',
    '[contenteditable=""]',
    '[contenteditable="plaintext-only"]',
  ]) {
    assert.equal(
      resolveShortcutFocusZone({
        tagName: 'DIV',
        isContentEditable: false,
        closest: (selector) => (selector.includes(token) ? {} : null),
      }),
      'input',
    );
  }
});

test('canTriggerSingleKeyLeader enforces focus zone, modifiers, IME, and preference toggle', async () => {
  const { canTriggerSingleKeyLeader } = await import('../shortcut-interaction.js');
  const workspaceTarget = { tagName: 'BODY', isContentEditable: false, closest: () => null };
  const buttonTarget = {
    tagName: 'BUTTON',
    isContentEditable: false,
    closest: (selector: string) =>
      selector
        .split(',')
        .map((s) => s.trim())
        .includes('button')
        ? {}
        : null,
  };
  const inputTarget = {
    tagName: 'TEXTAREA',
    isContentEditable: false,
    closest: (selector: string) => (selector.includes('textarea') ? {} : null),
  };
  const baseEvent = {
    key: ' ',
    ctrlKey: false,
    metaKey: false,
    altKey: false,
    isComposing: false,
    keyCode: 32,
    altGraph: false,
    repeat: false,
    defaultPrevented: false,
  };

  assert.equal(
    canTriggerSingleKeyLeader(baseEvent, workspaceTarget, {
      enabled: true,
      singleKeyLeaderEnabled: true,
    }),
    ' ',
  );
  assert.equal(
    canTriggerSingleKeyLeader(baseEvent, buttonTarget, {
      enabled: true,
      singleKeyLeaderEnabled: true,
    }),
    undefined,
  );
  assert.equal(
    canTriggerSingleKeyLeader({ ...baseEvent, key: 'g', keyCode: 71 }, buttonTarget, {
      enabled: true,
      singleKeyLeaderEnabled: true,
    }),
    'g',
  );
  assert.equal(
    canTriggerSingleKeyLeader({ ...baseEvent, key: 'i', keyCode: 73 }, buttonTarget, {
      enabled: true,
      singleKeyLeaderEnabled: true,
    }),
    'i',
  );
  assert.equal(
    canTriggerSingleKeyLeader({ ...baseEvent, key: '/', keyCode: 191 }, buttonTarget, {
      enabled: true,
      singleKeyLeaderEnabled: true,
    }),
    '/',
  );
  assert.equal(
    canTriggerSingleKeyLeader({ ...baseEvent, key: 'g', keyCode: 71 }, inputTarget, {
      enabled: true,
      singleKeyLeaderEnabled: true,
    }),
    undefined,
  );
  assert.equal(
    canTriggerSingleKeyLeader(baseEvent, workspaceTarget, {
      enabled: true,
      singleKeyLeaderEnabled: false,
    }),
    undefined,
  );
  assert.equal(
    canTriggerSingleKeyLeader(baseEvent, workspaceTarget, {
      enabled: true,
      singleKeyLeaderEnabled: undefined,
    }),
    ' ',
  );
  assert.equal(
    canTriggerSingleKeyLeader({ ...baseEvent, shiftKey: true }, workspaceTarget, {
      enabled: true,
      singleKeyLeaderEnabled: true,
    }),
    undefined,
  );
  assert.equal(
    canTriggerSingleKeyLeader(
      { ...baseEvent, key: 'G', keyCode: 71, shiftKey: true },
      workspaceTarget,
      { enabled: true, singleKeyLeaderEnabled: true },
    ),
    undefined,
  );
  assert.equal(
    canTriggerSingleKeyLeader(
      { ...baseEvent, key: 'I', keyCode: 73, shiftKey: true },
      workspaceTarget,
      { enabled: true, singleKeyLeaderEnabled: true },
    ),
    undefined,
  );
  assert.equal(
    canTriggerSingleKeyLeader(
      { ...baseEvent, key: '/', keyCode: 191, shiftKey: true },
      workspaceTarget,
      { enabled: true, singleKeyLeaderEnabled: true },
    ),
    '/',
  );
  assert.equal(
    canTriggerSingleKeyLeader({ ...baseEvent, ctrlKey: true }, workspaceTarget, {
      enabled: true,
      singleKeyLeaderEnabled: true,
    }),
    undefined,
  );
  assert.equal(
    canTriggerSingleKeyLeader({ ...baseEvent, isComposing: true }, workspaceTarget, {
      enabled: true,
      singleKeyLeaderEnabled: true,
    }),
    undefined,
  );
});

test('shouldAutoCancelLeaderForSystemModifier detects non-modifier chords with Ctrl/Meta/Alt', async () => {
  const { shouldAutoCancelLeaderForSystemModifier } = await import('../shortcut-interaction.js');
  assert.equal(
    shouldAutoCancelLeaderForSystemModifier({
      ctrlKey: true,
      metaKey: false,
      altKey: false,
      key: 'c',
    }),
    true,
  );
  assert.equal(
    shouldAutoCancelLeaderForSystemModifier({
      ctrlKey: false,
      metaKey: true,
      altKey: false,
      key: 'k',
    }),
    true,
  );
  assert.equal(
    shouldAutoCancelLeaderForSystemModifier({
      ctrlKey: false,
      metaKey: false,
      altKey: true,
      key: 'Alt',
    }),
    false,
  );
  assert.equal(
    shouldAutoCancelLeaderForSystemModifier({
      ctrlKey: false,
      metaKey: false,
      altKey: false,
      key: 'g',
    }),
    false,
  );
});
