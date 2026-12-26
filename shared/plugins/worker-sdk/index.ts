/**
 * @file 聚合导出 @atelier/plugin-sdk/worker 共享插件 Worker 通信与 SSRF 安全底座。
 * @implementation 对外暴露宿主 IPC 桥接工厂与单源 SSRF 校验原语，供所有官方与社区插件 Worker 复用。
 * @updated 2026-12-26T03:28:00-06:00
 */
export {
  createWorkerHostBridge,
  type CreateWorkerHostBridgeOptions,
  type HostCallResultMessage,
  type WorkerHostBridge,
} from './host-bridge.js';
export {
  isBlockedIpAddress,
  isIpLiteralHost,
  validateRequestUrlSafety,
  validateWebSocketUrlSafety,
  type UrlSafetyResult,
} from './ssrf.js';
