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
export {
  matchKeyEvent,
  registerKeyScope,
  registerKeyScopeWithHandle,
  updateKeyScope,
  getActiveKeyScopes,
  dispatchKeyScopes,
  clearKeyScopes,
  type KeyScopeEventLike,
  type KeyScopeHandler,
  type KeyScopeDefinition,
  type KeyScopeMatch,
} from './key-scope';
export {
  KeyContext,
  KeyScope,
  useKeyContext,
  useKeyScope,
  type KeyScopeContextValue,
  type KeyScopeProps,
} from './use-key-scope';
export {
  SINGLE_KEY_PRIORITY,
  TREE_PREFIX_KEYS,
  HOME_KEYS,
  HINT_TARGET_SELECTOR,
  HINT_EXCLUDE_CONTAINER_SELECTOR,
  HINT_BLACKBOX_SELECTOR,
  scoreHintCandidate,
  assignHintLabels,
  filterHintsByPrefix,
  isBlackboxFocusTarget,
  intersectHintRects,
  clipRectToBounds,
  isContainingBlockForFixed,
  isHintTargetOccluded,
  scanHintTargets,
  executeHintTarget,
  type HintZone,
  type HintRect,
  type HintElementLike,
  type HintCandidate,
  type HintResolvedTarget,
  type HintScoreInput,
  type HintPrefixFilterResult,
} from './hint-scanner';
export { HintLayer, type HintLayerProps } from './hint-layer';
export { useHintMode, type UseHintModeOptions, type UseHintModeResult } from './use-hint-mode';
export {
  getLastPluginShellPreferences,
  registerActivePluginShellTarget,
  dispatchPluginShellShortcut,
  subscribePluginShellShortcut,
  tryOpenVisiblePluginHint,
  closeAllPluginHints,
  syncPluginShellPreferences,
  resetPluginShellBridgeForTests,
  type PluginShellTarget,
  type PluginShellShortcutEvent,
  type PluginShellShortcutListener,
} from './plugin-shell-bridge';
