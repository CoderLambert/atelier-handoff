/**
 * @file message-queue 领域模块根出口。
 * @implementation 统一向 HTTP 路由及其他服务端领域模块暴露公共契约与用例入口，含编辑器诊断投递。
 * @updated 2027-01-01T03:19:00+08:00
 */
export { createDiagnosticHandoff } from './interop/diagnostic-handoff.js';
export { createQueueActions, type QueueActions } from './actions.js';
export { createLiveInsertion, type LiveInsertion } from './live-insertion.js';
export { createQueueScheduler } from './scheduler.js';
