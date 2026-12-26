/**
 * @file 提供快捷键有效绑定解析、DOM 键盘事件匹配与按键文案格式化。
 * @implementation 合并默认映射与用户覆写，按平台精确匹配物理键与修饰键并屏蔽输入法组合事件。
 * @updated 2026-12-26T02:15:00-06:00
 */
import {
  defaultBindings,
  defaultNavigation,
  EDITOR_SHORTCUT_COMMAND_IDS,
  getDefaultEditorBinding,
} from './defaults.js';
import {
  bindingMask,
  modifierMask,
  ownValue,
  physicalModifier,
  type ShortcutBinding,
  type ShortcutKeyInput,
  type ShortcutPlatform,
} from './types.js';
import type { ShortcutPreferences } from './validation.js';

export function getShortcutBinding(
  preferences: ShortcutPreferences,
  id: string,
): ShortcutBinding | null {
  if (!preferences.enabled) return null;
  const override = ownValue(preferences.bindings, id);
  if (override !== undefined) return override;
  const binding = ownValue(defaultBindings, id);
  return binding ? { code: binding.code, modifiers: [...binding.modifiers] } : null;
}

export function getNavigationKey(preferences: ShortcutPreferences, id: string): string | null {
  if (!preferences.enabled) return null;
  const override = ownValue(preferences.navigation, id);
  return override === undefined ? (ownValue(defaultNavigation, id) ?? null) : override;
}

export function getEditorShortcutBinding(
  preferences: Pick<ShortcutPreferences, 'enabled' | 'editorBindings'>,
  id: string,
  platform: ShortcutPlatform,
): ShortcutBinding | null {
  if (!preferences.enabled) return null;
  const overrides = preferences.editorBindings ?? {};
  const override = ownValue(overrides, id);
  if (override !== undefined) return override;
  return getDefaultEditorBinding(id, platform);
}

export function matchEditorShortcutBinding(
  input: ShortcutKeyInput,
  preferences: Pick<ShortcutPreferences, 'enabled' | 'editorBindings'>,
  id: string,
  platform: ShortcutPlatform,
): boolean {
  const binding = getEditorShortcutBinding(preferences, id, platform);
  if (!binding) return false;
  return matchShortcut(input, binding, platform);
}

export function resolveEditorShortcutBindings(
  preferences: Pick<ShortcutPreferences, 'enabled' | 'editorBindings'>,
  platform: ShortcutPlatform,
): Readonly<Record<string, ShortcutBinding | null>> {
  const result: Record<string, ShortcutBinding | null> = {};
  for (const id of EDITOR_SHORTCUT_COMMAND_IDS) {
    result[id] = getEditorShortcutBinding(preferences, id, platform);
  }
  return result;
}

export function resolveShortcutBindings(preferences: ShortcutPreferences): Array<{
  commandId: string;
  binding: ShortcutBinding;
}> {
  if (!preferences.enabled) return [];
  const ids = new Set([...Object.keys(defaultBindings), ...Object.keys(preferences.bindings)]);
  return [...ids].flatMap((commandId) => {
    const binding = getShortcutBinding(preferences, commandId);
    return binding ? [{ commandId, binding }] : [];
  });
}

export function matchShortcut(
  input: ShortcutKeyInput,
  binding: ShortcutBinding,
  platform: ShortcutPlatform,
): boolean {
  if (
    input.code !== binding.code ||
    input.repeat ||
    input.isComposing ||
    input.defaultPrevented ||
    input.altGraph ||
    input.keyCode === 229 ||
    input.key === 'Dead' ||
    input.key === 'Process'
  )
    return false;
  const mask =
    (input.ctrlKey ? modifierMask.Control : 0) |
    (input.metaKey ? modifierMask.Meta : 0) |
    (input.altKey ? modifierMask.Alt : 0) |
    (input.shiftKey ? modifierMask.Shift : 0);
  return mask === bindingMask(binding.modifiers, platform);
}

const codeLabels: Record<string, string> = {
  Backquote: '`',
  Backslash: '\\',
  BracketLeft: '[',
  BracketRight: ']',
  Comma: ',',
  Equal: '=',
  Minus: '-',
  Period: '.',
  Quote: "'",
  Semicolon: ';',
  Slash: '/',
  ArrowLeft: '←',
  ArrowRight: '→',
  ArrowUp: '↑',
  ArrowDown: '↓',
};
const macLabels = { Control: '⌃', Alt: '⌥', Shift: '⇧', Meta: '⌘' } as const;
const otherLabels = { Control: 'Ctrl', Meta: 'Meta', Alt: 'Alt', Shift: 'Shift' } as const;
const macModifierOrder = ['Control', 'Alt', 'Shift', 'Meta'] as const;
const otherModifierOrder = ['Control', 'Meta', 'Alt', 'Shift'] as const;

export function formatShortcutBinding(
  binding: ShortcutBinding,
  platform: ShortcutPlatform,
): string {
  const labels = platform === 'mac' ? macLabels : otherLabels;
  const order = platform === 'mac' ? macModifierOrder : otherModifierOrder;
  const active = new Set(binding.modifiers.map((modifier) => physicalModifier(modifier, platform)));
  const label = ownValue(codeLabels, binding.code) ?? binding.code.replace(/^(?:Key|Digit)/u, '');
  return [...order.filter((key) => active.has(key)).map((key) => labels[key]), label].join(
    platform === 'mac' ? '' : '+',
  );
}

type KeyboardShortcutEvent = Pick<
  KeyboardEvent,
  | 'code'
  | 'key'
  | 'ctrlKey'
  | 'metaKey'
  | 'altKey'
  | 'shiftKey'
  | 'repeat'
  | 'isComposing'
  | 'keyCode'
  | 'getModifierState'
  | 'defaultPrevented'
>;

export function shortcutInputFromKeyboardEvent(event: KeyboardShortcutEvent): ShortcutKeyInput {
  return {
    code: event.code,
    key: event.key,
    ctrlKey: event.ctrlKey,
    metaKey: event.metaKey,
    altKey: event.altKey,
    shiftKey: event.shiftKey,
    repeat: event.repeat,
    isComposing: event.isComposing,
    keyCode: event.keyCode,
    altGraph: event.getModifierState('AltGraph'),
    defaultPrevented: event.defaultPrevented,
  };
}
