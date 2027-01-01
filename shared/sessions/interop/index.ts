/**
 * @file 公开会话引擎与委派的共享协议。
 * @implementation 显式导出输入、绑定、事件和消息校验器，无驱动依赖。
 * @updated 2027-01-01T01:51:12+08:00
 */
export { engineBindingSchema, engineCapabilitiesSchema, resolveSessionEngine } from './binding.js';
export {
  engineEventSchema,
  engineApprovalReplySchema,
  engineTurnSchema,
  engineInputSchema,
} from './events.js';
export { delegationEnvelopeSchema } from './delegation.js';
export type { EngineEvent, EngineTurn } from './types.js';
