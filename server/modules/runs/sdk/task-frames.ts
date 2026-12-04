/**
 * @file 定义 SDK local_agent 与 local_bash 任务帧的纯 Zod 校验模式。
 * @implementation 从 sdk-task-coordinator.ts 抽离无外部运行时依赖的帧协议，打破 runs 与 infra/agent 间的循环引用。
 * @updated 2026-12-04T08:55:00Z
 */
import { z } from 'zod';

export const sdkTaskIdentifierSchema = z.string().regex(/^[a-zA-Z0-9_-]{1,200}$/);
export const sdkTaskTerminalStatusSchema = z.enum(['completed', 'failed', 'stopped']);
export const sdkTaskRestartReasonSchema = z.literal('worker_restart');
export const sdkTaskBackgroundPatchSchema = z.object({ is_backgrounded: z.literal(true) });

function createSdkTaskFrameSchemas<Id extends z.ZodString>(idSchema: Id) {
  const base = z.object({
    session_id: idSchema,
    task_id: idSchema,
    run_id: idSchema.optional(),
    tool_use_id: idSchema.optional(),
  });
  return {
    base,
    updated: base.extend({ patch: sdkTaskBackgroundPatchSchema }),
    terminal: base.extend({
      status: sdkTaskTerminalStatusSchema,
      reason: sdkTaskRestartReasonSchema.optional(),
      summary: z.string(),
    }),
  };
}

const agentBaseFrames = createSdkTaskFrameSchemas(z.string());
export const agentTaskFrames = {
  ...agentBaseFrames,
  started: agentBaseFrames.base.extend({
    task_type: z.literal('local_agent'),
    parent_task_id: z.undefined().optional(),
    is_backgrounded: z.boolean().optional(),
  }),
};

const bashBaseFrames = createSdkTaskFrameSchemas(sdkTaskIdentifierSchema);
export const bashTaskFrames = {
  ...bashBaseFrames,
  started: bashBaseFrames.base.extend({
    task_type: z.literal('local_bash'),
    is_backgrounded: z.boolean().optional(),
    parent_task_id: sdkTaskIdentifierSchema.optional(),
  }),
  terminal: bashBaseFrames.terminal.extend({
    output_file: z.string().max(4096),
  }),
};
