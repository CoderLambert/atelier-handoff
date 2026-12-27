/**
 * @file 兼容出口：向 runs/sdk 重导出 SDK 任务帧 Zod 校验模式。
 * @implementation 实际实现已下沉至 server/infra/agent/task-frames.ts，避免 infra 反向依赖 modules。
 * @updated 2026-12-27T02:00:00-06:00
 */
export {
  agentTaskFrames,
  bashTaskFrames,
  sdkTaskBackgroundPatchSchema,
  sdkTaskIdentifierSchema,
  sdkTaskRestartReasonSchema,
  sdkTaskTerminalStatusSchema,
} from '#server/infra/agent/task-frames.js';
