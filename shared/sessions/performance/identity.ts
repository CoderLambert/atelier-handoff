/**
 * @file 定义长会话查询的授权选择、实例身份和游标原语。
 * @implementation 将运行时实例和当前会话投影代次与全局 SSE 事件独立编码。
 * @updated 2027-01-01T03:07:24+08:00
 */
import { z } from 'zod';
import { transcriptLimits } from './bounds.js';

export const transcriptIdSchema = z.string().min(1).max(1024);
export const transcriptRevisionSchema = z.int().nonnegative();
export const transcriptCursorSchema = z.string().min(1).max(transcriptLimits.cursorCharacters);

export const transcriptNumberQuerySchema = z
  .string()
  .regex(/^(0|[1-9][0-9]{0,15})$/)
  .transform(Number)
  .pipe(transcriptRevisionSchema);

const generationTokenSchema = z
  .string()
  .min(1)
  .max(128)
  .regex(/^[a-zA-Z0-9._~-]+$/);

export const transcriptGenerationFields = {
  instanceId: generationTokenSchema,
  generation: generationTokenSchema,
};

const transcriptScopeSchema = z.looseObject({
  sessionId: transcriptIdSchema,
  projectId: transcriptIdSchema.nullable(),
  ...transcriptGenerationFields,
});
export type TranscriptScope = z.infer<typeof transcriptScopeSchema>;

export const transcriptReadRequestFields = { projectId: transcriptIdSchema.optional() };
export const transcriptResponseFields = {
  version: z.literal(1),
  scope: transcriptScopeSchema,
};

export function isSameTranscriptScope(left: TranscriptScope, right: TranscriptScope): boolean {
  return (
    left.sessionId === right.sessionId &&
    left.projectId === right.projectId &&
    left.instanceId === right.instanceId &&
    left.generation === right.generation
  );
}
