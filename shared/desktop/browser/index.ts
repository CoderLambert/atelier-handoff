/**
 * @file 显式命名聚合导出桌面浏览器状态、IPC、工具调用、云会话导航与扩展契约。
 * @implementation 汇总 state、ipc、tools-protocol、cloud-navigation 与 extension 五个子模块，零 export *。
 * @updated 2027-01-01T20:00:00+08:00
 */
export {
  browserDownloadPreviewMaxBytes,
  browserDownloadPreviewMime,
  desktopBrowserAccessStateSchema,
  desktopBrowserAccessUpdateSchema,
  desktopBrowserBoundsSchema,
  desktopBrowserDefaultUrl,
  desktopBrowserDownloadPreviewSchema,
  desktopBrowserDownloadSchema,
  desktopBrowserLayoutSchema,
  desktopBrowserProjectIdSchema,
  desktopBrowserProtocolVersion,
  desktopBrowserReadDownloadSchema,
  desktopBrowserRequestIdSchema,
  desktopBrowserSlotSchema,
  desktopBrowserStateSchema,
  desktopBrowserUrlSchema,
  MAX_DESKTOP_BROWSER_LIVE_SLOTS,
  resolveDesktopBrowserInput,
  type DesktopBrowserAccessState,
  type DesktopBrowserAccessUpdate,
  type DesktopBrowserDownload,
  type DesktopBrowserDownloadPreview,
  type DesktopBrowserLayout,
  type DesktopBrowserSlot,
  type DesktopBrowserState,
} from './state.js';

export {
  desktopBrowserChannels,
  desktopBrowserCommandSchema,
  type DesktopBrowserAction,
  type DesktopBrowserBridge,
  type DesktopBrowserCommand,
} from './ipc.js';

export {
  desktopBrowserAccessibilitySnapshotSchema,
  desktopBrowserArgs,
  desktopBrowserCallSchema,
  desktopBrowserCancelSchema,
  desktopBrowserDisposeSchema,
  desktopBrowserErrorCodeSchema,
  desktopBrowserIpcGraceMs,
  desktopBrowserPluginPolicySchema,
  desktopBrowserResultIdentitySchema,
  desktopBrowserResultSchema,
  desktopBrowserTimeoutMs,
  isDesktopBrowserInputTool,
  isDesktopBrowserReadOnlyTool,
  type DesktopBrowserCall,
  type DesktopBrowserDispose,
  type DesktopBrowserPluginPolicy,
  type DesktopBrowserResult,
  type DesktopBrowserSnapshotFind,
  type DesktopBrowserToolName,
} from './tools-protocol.js';

export {
  extractCloudSessionShortId,
  extractConcreteCloudSessionUrl,
  isIdleDefaultBrowserUrl,
  resolveCloudSessionNavigationTarget,
  selectIdleDefaultTabIds,
  selectLiveGridTabs,
  slotsEqual,
  type CloudSessionNavigationTarget,
} from './cloud-navigation.js';

export {
  desktopBrowserExtensionChannel,
  desktopBrowserExtensionModeSchema,
  desktopBrowserExtensionRequestSchema,
  desktopBrowserExtensionStateSchema,
  type DesktopBrowserExtensionRequest,
  type DesktopBrowserExtensionState,
} from './extension.js';
