/**
 * @file 导出工作台快捷操作的公共接口。
 * @implementation 隔离命令展示、配置与运行时，消费者只注入语义动作和上下文身份。
 * @updated 2026-12-27T03:25:00-06:00
 */
export { ShortcutHost, shortcutPlatform } from './shortcut-host';
export { ShortcutSettings } from './shortcut-settings';
export { useShortcutCommandLabels, type ShortcutCommand } from './commands';
export {
  SHORTCUT_RECORDING_DATASET_KEY,
  isShortcutRecordingActive,
  setShortcutRecordingActive,
} from './recording-state';
export {
  getRuntimeShortcutPreferences,
  setRuntimeShortcutPreferences,
  subscribeRuntimeShortcutPreferences,
} from './shortcut-preferences-runtime';
export {
  isImeComposingKeyEvent,
  shouldIgnoreLocalShortcut,
  type LocalShortcutGuardEvent,
  type LocalShortcutGuardTarget,
} from './shortcut-interaction';
