/**
 * @file channels 领域模块根出口。
 * @implementation 统一向 HTTP 路由及其他服务端领域模块暴露公共契约与用例入口。
 * @updated 2026-12-04T09:20:00Z
 */
export * from './mobile-approvals.js';
export * from './session-routing.js';
export * from './telegram/inbox.js';
export * from './telegram/outbox.js';
export * from './voice-transcribe.js';
