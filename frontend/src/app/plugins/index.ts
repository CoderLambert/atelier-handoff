/**
 * @file 导出前端工作台插件宿主公共接口（显式命名导出，零通配符透传）。
 * @implementation 统一复导出类型、图标解析、生命周期控制器、注册表派生纯函数、Hook、视图宿主组件以及 Tier 2 受信宿主槽位与同步接口。
 * @updated 2026-12-26T07:02:00-08:00
 */
export type {
  ActivityRailPluginEntry,
  ActivityRailPluginGroups,
  BuiltinPluginAdapter,
  BuiltinPluginSlotBridgeContext,
  PluginCustomViewProps,
  ResolvedWorkbenchPlugin,
} from './types';
export { resolvePluginIcon } from './icons';
export {
  defaultPluginLifecycleController,
  PluginDisposableStore,
  PluginLifecycleController,
  type PluginDisposable,
} from './lifecycle';
export {
  builtinPluginAdapters,
  deriveRailPluginGroups,
  detectPluginEnvironment,
  resolveWorkbenchPlugins,
  syncBuiltinPluginSlots,
} from './registry';
export { useWorkbenchPlugins } from './use-plugins';
export { PluginViewHost, type PluginViewHostProps } from './plugin-view-host';
export { installAtelierPluginReactRuntime } from './host-sdk/runtime-bridge';
export {
  TrustedPluginContributionRegistry,
  trustedPluginRegistry,
  type RegisteredPluginCommandItem,
  type RegisteredPluginSlotItem,
} from './host-sdk/slot-registry';
export {
  buildTrustedAssetUrl,
  TrustedHostPluginLoader,
  trustedPluginLoader,
  type TrustedModuleImporter,
  type TrustedPluginSyncInput,
  type TrustedPluginSyncTarget,
} from './host-sdk/trusted-loader';
export {
  computeTrustedPluginSyncTargets,
  useTrustedHostPluginSync,
  type UseTrustedHostPluginSyncOptions,
} from './host-sdk/use-trusted-plugin-sync';
export { LazyPluginSlotHost, type LazyPluginSlotHostProps } from './slots/lazy-plugin-slot-host';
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
export {
  collectDeferredCommandSummaries,
  CrossPluginBus,
  crossPluginBus,
  getDeferredCommandsForPlugin,
  parseQualifiedPluginId,
  PluginCommandUnavailableError,
  resolveDeferredCommandActivationEvent,
  type CrossPluginCommandExecutionOptions,
  type CrossPluginEmitEventOptions,
  type CrossPluginEventListener,
  type CrossPluginOnEventOptions,
  type CrossPluginVisibility,
  type ParsedQualifiedId,
} from './host-sdk/cross-plugin-bus';
export {
  buildSlotItemKey,
  clampWorkbenchAgentWidth,
  clampWorkbenchBottomHeight,
  clampWorkbenchBottomSplitRatio,
  clampWorkbenchSidebarWidth,
  DEFAULT_WORKBENCH_AGENT_WIDTH,
  DEFAULT_WORKBENCH_BOTTOM_HEIGHT,
  DEFAULT_WORKBENCH_BOTTOM_SPLIT_RATIO,
  DEFAULT_WORKBENCH_SIDEBAR_WIDTH,
  MAX_WORKBENCH_AGENT_WIDTH,
  MAX_WORKBENCH_BOTTOM_HEIGHT,
  MAX_WORKBENCH_BOTTOM_SPLIT_RATIO,
  MAX_WORKBENCH_SIDEBAR_WIDTH,
  MIN_WORKBENCH_AGENT_WIDTH,
  MIN_WORKBENCH_BOTTOM_HEIGHT,
  MIN_WORKBENCH_BOTTOM_SPLIT_RATIO,
  MIN_WORKBENCH_SIDEBAR_WIDTH,
  resolveActiveSlotKey,
  resolveSecondaryBottomSlotKey,
  WorkbenchNavigationStore,
  workbenchNavigationStore,
  type WorkbenchBackgroundAiState,
  type WorkbenchNavigationSnapshot,
  type WorkbenchOriginContext,
  type WorkbenchViewMode,
} from './workbench/workbench-navigation-store';
export {
  isTerminalFullscreenActive,
  isTerminalKeyEventTarget,
  matchWorkbenchShortcut,
  useWorkbenchKeymap,
  type UseWorkbenchKeymapOptions,
  type WorkbenchKeyEventLike,
  type WorkbenchShortcutAction,
} from './workbench/use-workbench-keymap';
export {
  useWorkbenchShellController,
  type UseWorkbenchShellControllerInput,
  type WorkbenchShellControllerState,
} from './workbench/use-workbench-shell-controller';
export { SessionTopbarEntry } from './workbench/session-topbar-entry';
export { WorkbenchShell } from './workbench/workbench-shell';
export {
  WorkbenchHostFrame,
  useIsWorkbenchAgentDocked,
  useOpenWorkbenchAction,
} from './workbench/workbench-host-frame';
