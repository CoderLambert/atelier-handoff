/**
 * @file 导出前端工作台插件宿主公共接口。
 * @implementation 统一复导出类型、图标解析、生命周期控制器、注册表派生纯函数、Hook、视图宿主组件以及 Tier 2 受信宿主槽位与同步接口。
 * @updated 2026-12-20T19:30:00-08:00
 */
export * from './types';
export * from './icons';
export * from './lifecycle';
export * from './registry';
export * from './use-plugins';
export * from './plugin-view-host';
export * from './host-sdk/runtime-bridge';
export * from './host-sdk/slot-registry';
export * from './host-sdk/trusted-loader';
export * from './host-sdk/use-trusted-plugin-sync';
export * from './slots/lazy-plugin-slot-host';
export { LazyPluginSurfaceHost } from './surfaces/lazy-plugin-surface-host';
export {
  buildSurfaceTabKey,
  PluginSurfaceRegistry,
  pluginSurfaceRegistry,
  type PluginSurfaceSnapshot,
  type PluginSurfaceTab,
} from './surfaces/surface-store';
export { WorkspacePluginChrome } from './slots/workspace-plugin-chrome';
export { workbenchPluginBridge } from './host-sdk/workbench-bridge';
export { trustedPluginLoader } from './host-sdk/trusted-loader';
export * from './host-sdk/cross-plugin-bus';
export * from './workbench/workbench-navigation-store';
export * from './workbench/use-workbench-keymap';
export * from './workbench/use-workbench-shell-controller';
export { SessionTopbarEntry } from './workbench/session-topbar-entry';
export { WorkbenchShell } from './workbench/workbench-shell';
export { workbenchNavigationStore } from './workbench/workbench-navigation-store';
export {
  WorkbenchHostFrame,
  useIsWorkbenchAgentDocked,
  useOpenWorkbenchAction,
} from './workbench/workbench-host-frame';
