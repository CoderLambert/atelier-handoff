/**
 * @file channels 领域模块根出口。
 * @implementation 统一向 HTTP 路由及其他服务端领域模块暴露公共契约与用例入口。
 * @updated 2026-12-26T01:26:00-06:00
 */
export * from './mobile-approvals.js';
export * from './session-routing.js';
export * from './telegram/inbox.js';
export * from './telegram/outbox.js';
export * from './voice-transcribe.js';
export * from './deletion-participant.js';
