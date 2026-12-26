/**
 * @file 人工终端管理器薄门面（向后兼容导出）。
 * @implementation 转发 server/modules/terminal/manager/* 子模块的 TerminalManager 与公开契约类型。
 * @updated 2026-12-26T07:38:00-06:00
 */
export {
  TerminalManager,
  type TerminalActiveSummary,
  type TerminalAttachment,
  type TerminalConnection,
  type TerminalManagerOptions,
  type TerminalScopeFilter,
} from './manager/terminal-manager.js';
