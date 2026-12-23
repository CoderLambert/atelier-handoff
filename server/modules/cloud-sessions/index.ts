/**
 * @file 导出云端 Web 会话启动与适配器模块的公共接口。
 * @implementation 遵循仓库模块边界规范，统一暴露 provider 预设、桌面浏览器驱动桥接、单会话启动与错峰批量调度 API。
 * @updated 2026-12-22T20:49:00-08:00
 */
export {
  cloudSessionProviders,
  geminiWebProvider,
  type CloudSessionProvider,
} from './providers.js';
export {
  createDesktopBrowserSessionDriver,
  type DesktopBrowserSessionDriverOptions,
} from './desktop-driver.js';
export {
  launchCloudSession,
  launchCloudSessionBatch,
  parseOpenTabResult,
  parseSnapshotFirstRef,
  parseSnapshotUrl,
  type CloudSessionBrowserDriver,
  type CloudSessionDriverCall,
  type CloudSessionKind,
  type CloudSessionLaunchMode,
  type CloudSessionLaunchStatus,
  type LaunchCloudSessionBatchOptions,
  type LaunchCloudSessionRequest,
  type LaunchCloudSessionResult,
} from './launcher.js';
