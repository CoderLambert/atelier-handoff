/**
 * @file 聚合导出工作台快捷操作的绑定、默认值、冲突校验和事件匹配契约。
 * @implementation 保持原入口 100% 兼容，将类型、默认映射、保留键与冲突校验以及 DOM 匹配委托给 shared/shortcuts/* 子模块。
 * @updated 2026-12-26T02:15:00-06:00
 */
export {
  editorKeymapModeSchema,
  editorVimInsertEscapeSchema,
  editorVimOptionsSchema,
  type EditorKeymapMode,
  type EditorVimInsertEscapeSequence,
  type EditorVimOptions,
  type ShortcutBinding,
  type ShortcutKeyInput,
  type ShortcutModifier,
  type ShortcutPlatform,
} from './shortcuts/types.js';
export {
  defaultEditorVimOptions,
  EDITOR_SHORTCUT_COMMAND_IDS,
  getDefaultEditorBinding,
  resolveEditorVimOptions,
  type EditorShortcutCommandId,
} from './shortcuts/defaults.js';
export {
  defaultShortcutPreferences,
  editorShortcutBindingSchema,
  shortcutBindingSchema,
  shortcutCommandIdSchema,
  shortcutPreferencesSchema,
  type ShortcutPreferences,
} from './shortcuts/validation.js';
export {
  formatShortcutBinding,
  getEditorShortcutBinding,
  getNavigationKey,
  getShortcutBinding,
  matchEditorShortcutBinding,
  matchShortcut,
  resolveEditorShortcutBindings,
  resolveShortcutBindings,
  shortcutInputFromKeyboardEvent,
} from './shortcuts/matching.js';
