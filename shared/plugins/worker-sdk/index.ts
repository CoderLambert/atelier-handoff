/**
 * @file 聚合导出共享插件 Worker 纯类型契约与 SSRF 安全校验底座。
 * @implementation 保持 shared 层零 Node/process 运行时依赖，仅暴露 bridge 纯类型与单源 SSRF 校验原语。
 * @updated 2026-12-26T06:08:00-06:00
 */
export type {
  CreateWorkerHostBridgeOptions,
  HostBridgeError,
  HostCallResultMessage,
  WorkerHostBridge,
} from './bridge-types.js';
export {
  isBlockedIpAddress,
  isIpLiteralHost,
  validateRequestUrlSafety,
  validateWebSocketUrlSafety,
  type UrlSafetyResult,
} from './ssrf.js';
