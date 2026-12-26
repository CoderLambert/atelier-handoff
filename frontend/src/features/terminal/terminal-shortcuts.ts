/**
 * @file 动态判定终端按键是否应绕过 xterm 交由工作台全局快捷键系统处理。
 * @implementation 复用工作台对称快捷键匹配与运行时快捷键配置表，消除硬编码键位漂移，避免向 PTY 误发转义序列。
 * @updated 2026-12-26T02:28:00-06:00
 */
import {
  matchShortcut,
  resolveShortcutBindings,
  shortcutInputFromKeyboardEvent,
  type ShortcutPlatform,
  type ShortcutPreferences,
} from '@shared/shortcuts';
import { getRuntimeShortcutPreferences } from '@features/shortcuts';
import { matchWorkbenchShortcut } from '@/app/plugins/workbench/use-workbench-keymap';

export type TerminalShortcutKeyEvent = Pick<
  KeyboardEvent,
  | 'code'
  | 'key'
  | 'altKey'
  | 'ctrlKey'
  | 'metaKey'
  | 'shiftKey'
  | 'repeat'
  | 'isComposing'
  | 'defaultPrevented'
  | 'keyCode'
  | 'getModifierState'
>;

export function shouldBypassTerminalKeyEvent(
  event: TerminalShortcutKeyEvent,
  platform: ShortcutPlatform,
  preferences: ShortcutPreferences = getRuntimeShortcutPreferences(),
): boolean {
  if (
    matchWorkbenchShortcut(
      {
        code: event.code,
        key: event.key,
        altKey: event.altKey,
        ctrlKey: event.ctrlKey,
        metaKey: event.metaKey,
        shiftKey: event.shiftKey,
        repeat: event.repeat,
        isComposing: event.isComposing,
        defaultPrevented: event.defaultPrevented,
        inTerminal: true,
        inTerminalFullscreen: false,
      },
      'chat',
    ) !== null
  ) {
    return true;
  }
  const input = shortcutInputFromKeyboardEvent(event);
  return resolveShortcutBindings(preferences).some(({ binding }) =>
    matchShortcut(input, binding, platform),
  );
}
