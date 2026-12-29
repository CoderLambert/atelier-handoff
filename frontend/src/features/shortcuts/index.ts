/**
 * @file 导出工作台快捷操作的公共接口。
 * @implementation 隔离命令展示、配置与运行时，消费者只注入语义动作和上下文身份。
 * @updated 2026-12-29T23:14:00+08:00
 */
export { ShortcutHost, shortcutPlatform, type ShortcutHostProps } from './shortcut-host';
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
  resolveShortcutFocusZone,
  canTriggerSingleKeyLeader,
  shouldAutoCancelLeaderForSystemModifier,
  type LocalShortcutGuardEvent,
  type LocalShortcutGuardTarget,
  type ShortcutFocusZone,
} from './shortcut-interaction';
export {
  resolveRailKeyTips,
  getRailKeyTipById,
  getRailKeyTipByKey,
  RAIL_KEYTIP_FOOTER_KEYS,
  type RailKeyTipEntry,
  type ResolvedRailKeyTip,
  type RailKeyTipMap,
} from './rail-keytips';
export type { LeaderMenuState, WhichKeyItem } from './which-key-bar';
