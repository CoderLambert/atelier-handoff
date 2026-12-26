/**
 * @file channels 领域模块根出口。
 * @implementation 统一向 HTTP 路由及其他服务端领域模块暴露公共契约与用例入口。
 * @updated 2026-12-26T12:20:00-06:00
 */
export {
  createMobileApprovals,
  mobileApprovalCommand,
  mobileApprovalSummary,
} from './mobile-approvals.js';
export { createChannelSessionRouting } from './session-routing.js';
export { createTelegramInbox } from './telegram/inbox.js';
export { createTelegramOutbox } from './telegram/outbox.js';
export {
  resolveGeminiSttConfig,
  transcribeVoiceWithGemini,
  type VoiceTranscribeInput,
  type VoiceTranscribeResult,
} from './voice-transcribe.js';
export { createChannelDeletionParticipant } from './deletion-participant.js';
