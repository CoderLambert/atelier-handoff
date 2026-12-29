/**
 * @file 校验快捷键绑定、系统保留组合及跨平台冲突检测。
 * @implementation 定义全局与编辑器快捷键 Schema、系统/终端/编辑保留键表以及继承后重复项与跨作用域对称冲突检测。
 * @updated 2026-12-29T05:55:00-08:00
 */
import { z } from 'zod';
import {
  defaultBindings,
  defaultEditorBindingsMac,
  defaultEditorBindingsOther,
  defaultNavigation,
} from './defaults.js';
import {
  bindingMask,
  editorKeymapModeSchema,
  editorVimOptionsSchema,
  modifierMask,
  physicalModifier,
  shortcutModifiers,
  shortcutPlatforms,
  type ShortcutBinding,
  type ShortcutPlatform,
} from './types.js';

const characterCode =
  /^(?:Key[A-Z]|Digit[0-9]|Numpad(?:[0-9]|Add|Subtract|Multiply|Divide|Decimal|Equal)|Backquote|Backslash|BracketLeft|BracketRight|Comma|Equal|Minus|Period|Quote|Semicolon|Slash|IntlBackslash|IntlRo|IntlYen)$/u;
const nonCharacterCode =
  /^(?:F(?:[1-9]|1[0-9]|2[0-4])|NumpadEnter|Arrow(?:Left|Right|Up|Down)|Space|Tab|Backspace|Delete|End|Enter|Escape|Home|Insert|PageDown|PageUp)$/u;
// xterm.js sends these unshifted Control combinations as terminal control bytes.
const terminalControlCode = /^(?:Key[A-Z]|BracketLeft|BracketRight|Backslash)$/u;

const primaryReserved = new Set([
  'KeyA',
  'KeyC',
  'KeyD',
  'KeyF',
  'KeyG',
  'KeyH',
  'KeyJ',
  'KeyK',
  'KeyL',
  'KeyN',
  'KeyO',
  'KeyP',
  'KeyR',
  'KeyS',
  'KeyT',
  'KeyU',
  'KeyV',
  'KeyW',
  'KeyX',
  'KeyY',
  'KeyZ',
  'Equal',
  'Minus',
  'Space',
  'Tab',
  'Backspace',
  'Delete',
  'Home',
  'End',
  'PageUp',
  'PageDown',
  'ArrowLeft',
  'ArrowRight',
  'ArrowUp',
  'ArrowDown',
  'NumpadAdd',
  'NumpadSubtract',
  'Numpad0',
  'F4',
  'F5',
]);
const primaryShiftReserved = new Set([
  'KeyA',
  'KeyB',
  'KeyC',
  'KeyD',
  'KeyG',
  'KeyI',
  'KeyJ',
  'KeyN',
  'KeyO',
  'KeyP',
  'KeyR',
  'KeyS',
  'KeyT',
  'KeyV',
  'KeyW',
  'KeyZ',
  'Tab',
  'Backspace',
  'Delete',
  'Home',
  'End',
  'ArrowLeft',
  'ArrowRight',
  'ArrowUp',
  'ArrowDown',
  'PageUp',
  'PageDown',
  'F5',
  'Equal',
]);
const altReserved = new Set([
  'ArrowLeft',
  'ArrowRight',
  'F4',
  'F10',
  'Home',
  'Space',
  'Tab',
  'Delete',
  'KeyD',
  'KeyE',
  'KeyF',
]);
const macMetaReserved = new Set(['Comma', 'KeyM', 'KeyQ']);
const macMetaAltReserved = new Set(['KeyB', 'KeyC', 'KeyI', 'KeyJ', 'KeyU']);
const nonMacMetaReserved = new Set([
  'KeyD',
  'KeyE',
  'KeyG',
  'KeyI',
  'KeyK',
  'KeyL',
  'KeyM',
  'KeyN',
  'KeyP',
  'KeyR',
  'KeyS',
  'KeyU',
  'KeyV',
  'KeyX',
  'KeyZ',
  'Space',
  'Tab',
  'ArrowLeft',
  'ArrowRight',
  'ArrowUp',
  'ArrowDown',
]);

function reserved(code: string, mask: number, platform: ShortcutPlatform): boolean {
  const control = Boolean(mask & modifierMask.Control);
  const meta = Boolean(mask & modifierMask.Meta);
  const alt = Boolean(mask & modifierMask.Alt);
  const shift = Boolean(mask & modifierMask.Shift);
  if (!control && !meta && !alt) return true;
  if (control && alt) return true;
  if (code === 'Enter' || code === 'NumpadEnter' || code === 'Escape') return true;
  if (mask === modifierMask.Control && terminalControlCode.test(code)) return true;
  if (mask === modifierMask.Alt && characterCode.test(code)) return true;
  if (alt && altReserved.has(code)) return true;
  if (alt && shift && !meta && (code === 'KeyQ' || code === 'KeyT')) return true;
  if (platform === 'other' && meta && nonMacMetaReserved.has(code)) return true;
  if (platform === 'mac' && mask === modifierMask.Meta && /^Bracket(?:Left|Right)$/u.test(code))
    return true;
  if (
    platform === 'mac' &&
    meta &&
    (macMetaReserved.has(code) || (alt && macMetaAltReserved.has(code)))
  )
    return true;
  if (control || meta) {
    if (shift) return primaryShiftReserved.has(code);
    return primaryReserved.has(code) || /^Digit[0-9]$/u.test(code);
  }
  return false;
}

export const shortcutBindingSchema = z
  .strictObject({
    code: z
      .string()
      .max(20)
      .refine((code) => characterCode.test(code) || nonCharacterCode.test(code)),
    modifiers: z.array(z.enum(shortcutModifiers)).min(1).max(shortcutModifiers.length),
  })
  .superRefine((binding, context) => {
    if (
      shortcutPlatforms.some((platform) => {
        const physical = new Set(
          binding.modifiers.map((modifier) => physicalModifier(modifier, platform)),
        );
        return physical.size !== binding.modifiers.length;
      })
    ) {
      context.addIssue({ code: 'custom', path: ['modifiers'], message: 'DUPLICATE_MODIFIER' });
    } else if (
      shortcutPlatforms.some((platform) =>
        reserved(binding.code, bindingMask(binding.modifiers, platform), platform),
      )
    ) {
      context.addIssue({ code: 'custom', path: ['code'], message: 'RESERVED_BINDING' });
    }
  });

const functionKeyCode = /^F(?:[1-9]|1[0-9]|2[0-4])$/u;
const coreTextEditingPrimaryCodes = new Set(['KeyA', 'KeyC', 'KeyV', 'KeyX', 'KeyZ']);

function isEditorReservedBinding(code: string, mask: number, platform: ShortcutPlatform): boolean {
  const control = Boolean(mask & modifierMask.Control);
  const meta = Boolean(mask & modifierMask.Meta);
  const alt = Boolean(mask & modifierMask.Alt);
  const shift = Boolean(mask & modifierMask.Shift);
  const hasPrimary = platform === 'mac' ? meta : control;

  // Bare keys are only allowed for F1..F24
  if (!control && !meta && !alt) {
    if (functionKeyCode.test(code)) return false;
    return true;
  }
  if (control && alt && !shift && !meta) return true;
  if (code === 'Enter' || code === 'NumpadEnter' || code === 'Escape') return true;
  // Never override core clipboard / select-all / undo shortcuts (Mod+A/C/V/X/Z)
  if (hasPrimary && !alt && !shift && !(platform === 'mac' ? control : meta)) {
    if (coreTextEditingPrimaryCodes.has(code)) return true;
  }
  return false;
}

export const editorShortcutBindingSchema = z
  .strictObject({
    code: z
      .string()
      .max(20)
      .refine((code) => characterCode.test(code) || nonCharacterCode.test(code)),
    modifiers: z.array(z.enum(shortcutModifiers)).max(shortcutModifiers.length),
  })
  .superRefine((binding, context) => {
    if (
      shortcutPlatforms.some((platform) => {
        const physical = new Set(
          binding.modifiers.map((modifier) => physicalModifier(modifier, platform)),
        );
        return physical.size !== binding.modifiers.length;
      })
    ) {
      context.addIssue({ code: 'custom', path: ['modifiers'], message: 'DUPLICATE_MODIFIER' });
    } else if (
      shortcutPlatforms.some((platform) =>
        isEditorReservedBinding(binding.code, bindingMask(binding.modifiers, platform), platform),
      )
    ) {
      context.addIssue({ code: 'custom', path: ['code'], message: 'RESERVED_BINDING' });
    }
  });

export const shortcutCommandIdSchema = z
  .string()
  .max(80)
  .regex(/^[A-Za-z][A-Za-z0-9]*(?:[.-][A-Za-z][A-Za-z0-9]*)*$/u)
  .refine((id) => !Object.hasOwn(Object.prototype, id));

const navigationKey = z
  .string()
  .regex(/^[A-Za-z0-9,]$/u, { message: 'INVALID_NAVIGATION' })
  .transform((key) => key.toUpperCase());

const maxOverrides = 128;

function conflictingIds<T>(
  defaults: Record<string, T>,
  overrides: Record<string, T | null>,
  signature: (value: T) => string,
): Set<string> {
  const conflicts = new Set<string>();
  const bySignature = new Map<string, string>();
  for (const [id, value] of Object.entries({ ...defaults, ...overrides })) {
    if (value === null) continue;
    const key = signature(value);
    const prior = bySignature.get(key);
    if (prior === undefined) bySignature.set(key, id);
    else {
      if (Object.hasOwn(overrides, prior)) conflicts.add(prior);
      if (Object.hasOwn(overrides, id)) conflicts.add(id);
    }
  }
  return conflicts;
}

export const shortcutPreferencesSchema = z
  .strictObject({
    version: z.literal(1),
    enabled: z.boolean(),
    singleKeyLeaderEnabled: z.boolean().optional().default(true),
    bindings: z.record(shortcutCommandIdSchema, shortcutBindingSchema.nullable()),
    navigation: z.record(shortcutCommandIdSchema, navigationKey.nullable()),
    editorBindings: z
      .record(shortcutCommandIdSchema, editorShortcutBindingSchema.nullable())
      .optional()
      .default({}),
    editorKeymapMode: editorKeymapModeSchema.optional().default('default'),
    editorVimOptions: editorVimOptionsSchema.optional(),
  })
  .superRefine(({ bindings, navigation, editorBindings }, context) => {
    for (const [field, overrides] of [
      ['bindings', bindings],
      ['navigation', navigation],
      ['editorBindings', editorBindings],
    ] as const) {
      if (Object.keys(overrides).length > maxOverrides)
        context.addIssue({ code: 'custom', path: [field], message: 'TOO_MANY_OVERRIDES' });
    }
    const duplicates = new Set(
      shortcutPlatforms.flatMap((platform) => [
        ...conflictingIds(
          defaultBindings,
          bindings,
          (binding) => `${binding.code}:${bindingMask(binding.modifiers, platform)}`,
        ),
      ]),
    );
    for (const id of duplicates)
      context.addIssue({ code: 'custom', path: ['bindings', id], message: 'DUPLICATE_BINDING' });
    for (const id of conflictingIds(defaultNavigation, navigation, (key) => key))
      context.addIssue({
        code: 'custom',
        path: ['navigation', id],
        message: 'DUPLICATE_NAVIGATION',
      });

    // Check duplicates within editorBindings and symmetric conflicts against active global bindings
    const editorDuplicates = new Set<string>();
    const crossGlobalDuplicates = new Set<string>();
    for (const platform of shortcutPlatforms) {
      const editorDefaults =
        platform === 'mac' ? defaultEditorBindingsMac : defaultEditorBindingsOther;
      const sig = (binding: ShortcutBinding) =>
        `${binding.code}:${bindingMask(binding.modifiers, platform)}`;
      for (const id of conflictingIds(editorDefaults, editorBindings, sig)) {
        editorDuplicates.add(id);
      }
      const activeGlobalSigs = new Set<string>();
      for (const [, value] of Object.entries({ ...defaultBindings, ...bindings })) {
        if (value !== null) activeGlobalSigs.add(sig(value));
      }
      const activeEditorSigs = new Set<string>();
      for (const [, value] of Object.entries({ ...editorDefaults, ...editorBindings })) {
        if (value !== null) activeEditorSigs.add(sig(value));
      }
      for (const [id, value] of Object.entries(editorBindings)) {
        if (value !== null && activeGlobalSigs.has(sig(value))) {
          editorDuplicates.add(id);
        }
      }
      for (const [id, value] of Object.entries(bindings)) {
        if (value !== null && activeEditorSigs.has(sig(value)) && !duplicates.has(id)) {
          crossGlobalDuplicates.add(id);
        }
      }
    }
    for (const id of crossGlobalDuplicates) {
      context.addIssue({
        code: 'custom',
        path: ['bindings', id],
        message: 'DUPLICATE_BINDING',
      });
    }
    for (const id of editorDuplicates) {
      context.addIssue({
        code: 'custom',
        path: ['editorBindings', id],
        message: 'DUPLICATE_BINDING',
      });
    }
  });
export type ShortcutPreferences = z.infer<typeof shortcutPreferencesSchema>;

export const defaultShortcutPreferences: ShortcutPreferences = Object.freeze({
  version: 1,
  enabled: true,
  singleKeyLeaderEnabled: true,
  bindings: Object.freeze({}),
  navigation: Object.freeze({}),
  editorBindings: Object.freeze({}),
  editorKeymapMode: 'default',
});
