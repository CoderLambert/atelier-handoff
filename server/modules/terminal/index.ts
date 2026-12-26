/**
 * @file terminal 领域模块根出口。
 * @implementation 统一向其他服务端领域模块暴露公共契约、SSH 配置读取、本地终端 profile 探测、快捷命令与脚本库、终端进程提供者类型、Agent 终端观测原语与用例入口。
 * @updated 2026-12-26T07:25:00-06:00
 */
export * from './agent/input-driver.js';
export * from './agent/observer.js';
export * from './agent/osc-tracker.js';
export * from './agent/prompt-detector.js';
export * from './manager.js';
export * from './profiles.js';
export * from './quick-commands.js';
export * from './screen.js';
export * from './ssh-config.js';
export type { TerminalProcessProvider } from './process.js';
export { createTerminalProcessProvider, type TerminalProcess } from './process.js';
export {
  createPluginHostTerminalAdapter,
  MAX_PLUGIN_TERMINALS_PER_PLUGIN,
  MAX_PLUGIN_TERMINALS_TOTAL,
  MAX_PLUGIN_TERMINAL_WRITE_BYTES,
  type CreatePluginHostTerminalAdapterOptions,
  type PluginTerminalProjectLookup,
} from './plugin-host/plugin-terminal-manager.js';
