/**
 * @file 定义快捷键平台、修饰键掩码与编辑器 Vim 配置的基础契约。
 * @implementation 提供平台物理修饰键解析、掩码计算、按键输入结构及编辑器键位模式/Vim 选项 Schema。
 * @updated 2026-12-26T02:15:00-06:00
 */
import { z } from 'zod';

export type ShortcutPlatform = 'mac' | 'other';
export const shortcutPlatforms = ['mac', 'other'] as const;

export const shortcutModifiers = ['Mod', 'Control', 'Meta', 'Alt', 'Shift'] as const;
export type ShortcutModifier = (typeof shortcutModifiers)[number];

export interface ShortcutBinding {
  code: string;
  modifiers: ShortcutModifier[];
}

export interface ShortcutKeyInput {
  code: string;
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
  repeat?: boolean;
  isComposing?: boolean;
  keyCode?: number;
  altGraph?: boolean;
  defaultPrevented?: boolean;
}

export type EditorKeymapMode = 'default' | 'vim';
export const editorKeymapModeSchema = z.enum(['default', 'vim']);

export const editorVimInsertEscapeSchema = z.enum(['off', 'jk', 'jj']);
export type EditorVimInsertEscapeSequence = z.infer<typeof editorVimInsertEscapeSchema>;

export const editorVimOptionsSchema = z.strictObject({
  relativeLineNumbers: z.boolean().optional().default(true),
  commentOperator: z.boolean().optional().default(true),
  systemClipboard: z.boolean().optional().default(true),
  tabNavigation: z.boolean().optional().default(true),
  escapeClearsSearch: z.boolean().optional().default(true),
  insertEscapeSequence: editorVimInsertEscapeSchema.optional().default('off'),
});
export type EditorVimOptions = z.infer<typeof editorVimOptionsSchema>;

export const modifierMask = { Control: 1, Meta: 2, Alt: 4, Shift: 8 } as const;
export type PhysicalModifier = keyof typeof modifierMask;

export function physicalModifier(
  modifier: ShortcutModifier,
  platform: ShortcutPlatform,
): PhysicalModifier {
  if (modifier !== 'Mod') return modifier;
  return platform === 'mac' ? 'Meta' : 'Control';
}

export function bindingMask(
  modifiers: readonly ShortcutModifier[],
  platform: ShortcutPlatform,
): number {
  return modifiers.reduce(
    (mask, modifier) => mask | modifierMask[physicalModifier(modifier, platform)],
    0,
  );
}

export function ownValue<T>(record: Record<string, T>, id: string): T | undefined {
  return Object.hasOwn(record, id) ? record[id] : undefined;
}
