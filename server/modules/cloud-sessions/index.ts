/**
 * @file 导出云端 Web 会话启动与适配器模块的公共接口。
 * @implementation 遵循仓库模块边界规范，显式命名暴露 provider 预设、桌面浏览器驱动桥接、快照解析、会话启动、Gemini 客户端与工作流调度 API。
 * @updated 2027-01-01T23:48:25+08:00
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

export { createGeminiTurns } from './gemini-turns.js';
export { acquireGeminiThread } from './gemini-thread-lock.js';
export { geminiFailureReason, openGeminiPage, resolveGeminiPage } from './gemini-submission.js';
export {
  confirmGeminiSubmission,
  GeminiSubmissionUnconfirmed,
  sendGeminiAndConfirm,
} from './gemini-send-confirm.js';
export type { GeminiSubmissionCheckpoint } from './types.js';
export { GeminiClient, builtinGeminiTransport } from './gemini-client.js';
export { GeminiWorkflowScheduler } from './gemini-workflow.js';
export { mcpGeminiTransport } from './gemini-mcp-transport.js';
