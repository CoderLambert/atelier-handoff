/**
 * @file 定义委派持久记录和允许写入的终态。
 * @implementation 从引擎契约继承身份与代次字段，严格区分结果引用、取消原因和待核对状态。
 * @updated 2027-01-01T02:32:42+08:00
 */
import { z } from 'zod';
import { engineBindingSchema, delegationEnvelopeSchema } from '#shared/sessions/interop/index.js';

const { sessionId: id, generation } = engineBindingSchema.shape;
export const ownerSchema = z.strictObject({
  projectId: id,
  taskId: id,
  parentRunId: id,
  sourceSessionId: id,
  targetSessionId: id,
  sourceGeneration: generation,
  targetGeneration: generation,
});
export type Owner = z.infer<typeof ownerSchema>;
export type Envelope = z.infer<typeof delegationEnvelopeSchema>;

export const outcomeSchema = z.discriminatedUnion('status', [
  z.strictObject({ status: z.literal('completed'), resultRef: id.optional() }),
  z.strictObject({ status: z.literal('failed') }),
  z.strictObject({
    status: z.literal('cancelled'),
    cancelReason: z.string().trim().min(1).max(512),
  }),
  z.strictObject({ status: z.literal('uncertain') }),
]);

export const taskSchema = ownerSchema
  .extend({
    status: z.enum([
      'queued',
      'accepted',
      'running',
      'completed',
      'failed',
      'cancelled',
      'uncertain',
    ]),
    deadline: delegationEnvelopeSchema.shape.deadline,
    resultRef: id.nullable(),
    cancelReason: z.string().min(1).max(512).nullable(),
    updatedAt: z.iso.datetime(),
  })
  .refine(
    (task) =>
      task.sourceSessionId !== task.targetSessionId &&
      (task.status === 'completed' || task.resultRef === null) &&
      (task.status === 'cancelled') === (task.cancelReason !== null),
  );
export type Task = z.infer<typeof taskSchema>;

const { projectId, sourceSessionId, parentRunId, targetSessionId, status } = taskSchema.shape;
export const filterSchema = z.union([
  z.strictObject({ projectId, sourceSessionId, parentRunId, status }),
  z.strictObject({ projectId, targetSessionId, status }),
]);
export type TaskFilter = z.infer<typeof filterSchema>;
export type Engines = { source: Envelope['from']['engine']; target: Envelope['to']['engine'] };
