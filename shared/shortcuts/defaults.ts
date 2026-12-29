/**
 * @file 定义工作台全局、导航与编辑器的默认快捷键映射表。
 * @implementation 维护默认绑定、导航单键、编辑器跨平台默认绑定以及 Vim 默认配置解析。
 * @updated 2026-12-29T05:55:00-08:00
 */
import {
  ownValue,
  type EditorVimOptions,
  type ShortcutBinding,
  type ShortcutPlatform,
} from './types.js';

export const defaultBindings: Record<string, ShortcutBinding> = {
  'shortcuts.navigator': { code: 'Semicolon', modifiers: ['Mod', 'Shift'] },
  'rail.quickJump': { code: 'KeyG', modifiers: ['Alt', 'Shift'] },
  'sessions.switch': { code: 'Semicolon', modifiers: ['Mod'] },
  'quickActions.open': { code: 'KeyK', modifiers: ['Mod', 'Shift'] },
  'view.chat': { code: 'Digit1', modifiers: ['Mod', 'Shift'] },
  'view.tickets': { code: 'Digit2', modifiers: ['Mod', 'Shift'] },
  'terminal.fullscreen': { code: 'Backquote', modifiers: ['Mod', 'Shift'] },
  'panel.toggleFullscreen': { code: 'Backslash', modifiers: ['Mod', 'Shift'] },
  'panel.close': { code: 'KeyW', modifiers: ['Alt', 'Shift'] },
};

export const defaultNavigation: Record<string, string> = {
  'shortcuts.settings': ',',
  'quickActions.open': 'Q',
  'view.chat': '1',
  'view.tickets': '2',
  'tickets.create': 'N',
  'tickets.search': 'F',
  'sessions.switch': 'S',
  'sessions.previous': 'K',
  'sessions.next': 'J',
  'layout.toggleLeft': 'H',
  'layout.toggleRight': 'L',
  'composer.focus': 'I',
  'panels.git': 'G',
  'panels.terminal': 'T',
  'panels.browser': 'B',
  'panel.toggleFullscreen': 'Z',
  'panel.close': 'X',
};

export const defaultEditorVimOptions: Readonly<EditorVimOptions> = Object.freeze({
  relativeLineNumbers: true,
  commentOperator: true,
  systemClipboard: true,
  tabNavigation: true,
  escapeClearsSearch: true,
  insertEscapeSequence: 'off',
});

export function resolveEditorVimOptions(
  options?: Partial<EditorVimOptions> | null,
): EditorVimOptions {
  return {
    relativeLineNumbers:
      options?.relativeLineNumbers ?? defaultEditorVimOptions.relativeLineNumbers,
    commentOperator: options?.commentOperator ?? defaultEditorVimOptions.commentOperator,
    systemClipboard: options?.systemClipboard ?? defaultEditorVimOptions.systemClipboard,
    tabNavigation: options?.tabNavigation ?? defaultEditorVimOptions.tabNavigation,
    escapeClearsSearch: options?.escapeClearsSearch ?? defaultEditorVimOptions.escapeClearsSearch,
    insertEscapeSequence:
      options?.insertEscapeSequence ?? defaultEditorVimOptions.insertEscapeSequence,
  };
}

export const EDITOR_SHORTCUT_COMMAND_IDS = [
  'editor.navigateBack',
  'editor.navigateForward',
  'editor.quickOpen',
  'editor.goToLine',
  'editor.goToImplementation',
  'editor.goToTypeDefinition',
  'editor.nextDiagnostic',
  'editor.prevDiagnostic',
  'editor.quickFix',
  'editor.autoFixAll',
  'editor.closeTab',
  'editor.reopenClosedTab',
  'editor.saveAll',
  'editor.focusExplorer',
  'editor.focusSearch',
  'editor.focusReplace',
  'editor.focusProblems',
  'editor.focusExtensions',
  'editor.addToChat',
  'editor.toggleWordWrap',
  'editor.revealInExplorer',
  'editor.copyRelativePath',
] as const;
export type EditorShortcutCommandId = (typeof EDITOR_SHORTCUT_COMMAND_IDS)[number];

export const defaultEditorBindingsMac: Record<EditorShortcutCommandId, ShortcutBinding> = {
  'editor.navigateBack': { code: 'Minus', modifiers: ['Control'] },
  'editor.navigateForward': { code: 'Minus', modifiers: ['Control', 'Shift'] },
  'editor.quickOpen': { code: 'KeyO', modifiers: ['Mod', 'Shift'] },
  'editor.goToLine': { code: 'KeyG', modifiers: ['Control'] },
  'editor.goToImplementation': { code: 'F12', modifiers: ['Mod'] },
  'editor.goToTypeDefinition': { code: 'F12', modifiers: ['Alt', 'Shift'] },
  'editor.nextDiagnostic': { code: 'F8', modifiers: [] },
  'editor.prevDiagnostic': { code: 'F8', modifiers: ['Shift'] },
  'editor.quickFix': { code: 'Period', modifiers: ['Mod'] },
  'editor.autoFixAll': { code: 'Period', modifiers: ['Mod', 'Shift'] },
  'editor.closeTab': { code: 'KeyW', modifiers: ['Mod'] },
  'editor.reopenClosedTab': { code: 'KeyT', modifiers: ['Mod', 'Shift'] },
  'editor.saveAll': { code: 'KeyS', modifiers: ['Mod', 'Alt'] },
  'editor.focusExplorer': { code: 'KeyE', modifiers: ['Mod', 'Shift'] },
  'editor.focusSearch': { code: 'KeyF', modifiers: ['Mod', 'Shift'] },
  'editor.focusReplace': { code: 'KeyH', modifiers: ['Mod', 'Shift'] },
  'editor.focusProblems': { code: 'KeyM', modifiers: ['Mod', 'Shift'] },
  'editor.focusExtensions': { code: 'KeyX', modifiers: ['Mod', 'Shift'] },
  'editor.addToChat': { code: 'KeyL', modifiers: ['Mod'] },
  'editor.toggleWordWrap': { code: 'KeyZ', modifiers: ['Alt'] },
  'editor.revealInExplorer': { code: 'KeyR', modifiers: ['Alt', 'Shift'] },
  'editor.copyRelativePath': { code: 'KeyC', modifiers: ['Mod', 'Alt', 'Shift'] },
};

export const defaultEditorBindingsOther: Record<EditorShortcutCommandId, ShortcutBinding> = {
  ...defaultEditorBindingsMac,
  'editor.navigateBack': { code: 'ArrowLeft', modifiers: ['Alt'] },
  'editor.navigateForward': { code: 'ArrowRight', modifiers: ['Alt'] },
};

export function getDefaultEditorBinding(
  id: string,
  platform: ShortcutPlatform,
): ShortcutBinding | null {
  const table = platform === 'mac' ? defaultEditorBindingsMac : defaultEditorBindingsOther;
  const binding = ownValue(table as Record<string, ShortcutBinding>, id);
  return binding ? { code: binding.code, modifiers: [...binding.modifiers] } : null;
}
