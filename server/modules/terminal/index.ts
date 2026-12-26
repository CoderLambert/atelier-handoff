/**
 * @file terminal 领域模块根出口（显式命名导出，零 export *）。
 * @implementation 统一向其他服务端领域模块暴露人工终端管理器、插件终端适配器、SSH 配置读取、本地终端 profile 探测、快捷命令与脚本库、终端进程提供者及 Agent 终端观测原语。
 * @updated 2026-12-26T07:52:00-06:00
 */
export {
  DEFAULT_TERMINAL_INPUT_SETTLE_MS,
  encodePastePayload,
  encodeTerminalKey,
  isEscapeInterruptAction,
  MAX_BATCH_TOTAL_KEYSTROKES,
  MAX_KEY_REPEAT,
  MAX_TERMINAL_INPUT_ACTIONS,
  MAX_TERMINAL_INPUT_BYTES,
  MAX_TERMINAL_WAIT_ACTION_MS,
  MAX_TEXT_CHAR_DELAY_MS,
  MAX_TEXT_TOTAL_TYPING_DELAY_MS,
  MIN_TERMINAL_WAIT_ACTION_MS,
  sendTerminalInput,
  validateTerminalInputActions,
} from './agent/input-driver.js';
export {
  buildPatternsMatcher,
  captureTerminalSnapshot,
  computeScreenHash,
  listAgentTerminals,
  type InternalCaptureOptions,
} from './agent/observer.js';
export { TerminalOscTracker, type TerminalOscTrackerOptions } from './agent/osc-tracker.js';
export {
  isInteractiveInputPrompt,
  isSensitivePasswordPrompt,
  type SensitivePromptInput,
} from './agent/prompt-detector.js';
export {
  TerminalManager,
  type TerminalActiveSummary,
  type TerminalAttachment,
  type TerminalConnection,
  type TerminalManagerOptions,
  type TerminalScopeFilter,
} from './manager.js';
export {
  createPluginHostTerminalAdapter,
  MAX_PLUGIN_TERMINALS_PER_PLUGIN,
  MAX_PLUGIN_TERMINALS_TOTAL,
  MAX_PLUGIN_TERMINAL_WRITE_BYTES,
  type CreatePluginHostTerminalAdapterOptions,
  type PluginTerminalProjectLookup,
} from './plugin-host/plugin-terminal-manager.js';
export {
  createTerminalProcessProvider,
  type TerminalProcess,
  type TerminalProcessProvider,
} from './process.js';
export {
  detectTerminalProfiles,
  resolveProfileSpawnArgs,
  resolveTerminalProfile,
  toPublicTerminalProfile,
  type DetectedTerminalProfile,
} from './profiles.js';
export {
  defaultQuickCommandsStore,
  projectCommandsDirFor,
  QuickCommandsStore,
  type LegacyImportItem,
  type QuickCommandsStoreOptions,
  type UpsertQuickCommandInput,
} from './quick-commands.js';
export {
  TerminalScreen,
  type TerminalReadScreenOptions,
  type TerminalScreenSnapshotData,
} from './screen.js';
export { loadSshConfigHosts, parseSshConfigText } from './ssh-config.js';
