/**
 * @file 导出云端 Web 会话启动与适配器模块的公共接口。
 * @implementation 遵循仓库模块边界规范，显式命名暴露 provider 预设、桌面浏览器驱动桥接、快照解析、单会话启动与错峰批量调度 API。
 * @updated 2026-12-26T13:32:00Z
 */
export {
  claudeWebProvider,
  cloudSessionProviders,
  geminiWebProvider,
  isOriginAllowed,
  type CloudSessionProvider,
} from './providers.js';
export {
  createDesktopBrowserSessionDriver,
  resolveCallAllowedOrigins,
  type DesktopBrowserSessionDriverOptions,
} from './desktop-driver.js';
export {
  inspectEditablePrompt,
  inspectEditablePromptState,
  isStalePageRefError,
  parseOpenTabResult,
  parseSnapshotFirstRef,
  parseSnapshotUrl,
} from './snapshot-parser.js';
export { launchCloudSession } from './launch-single.js';
export { launchCloudSessionBatch } from './launch-batch.js';
export type {
  CloudSessionBrowserDriver,
  CloudSessionDriverCall,
  CloudSessionKind,
  CloudSessionLaunchMode,
  CloudSessionLaunchStatus,
  EditablePromptInspection,
  EditablePromptState,
  LaunchCloudSessionBatchOptions,
  LaunchCloudSessionRequest,
  LaunchCloudSessionResult,
} from './types.js';
